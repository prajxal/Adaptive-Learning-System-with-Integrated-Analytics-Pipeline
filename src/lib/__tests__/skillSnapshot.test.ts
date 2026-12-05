import { describe, it, expect } from 'vitest';
import {
  SKILL_LANGUAGE_MAP,
  validateGithubUsername,
  filterValidRepos,
  computeSkillWeights,
  selectEntryLevelTopics,
} from '../skillSnapshot';

describe('validateGithubUsername', () => {
  it('accepts valid usernames up to 39 characters', () => {
    expect(validateGithubUsername('octocat')).toEqual({ valid: true, normalized: 'octocat' });
    expect(validateGithubUsername('  torvalds  ')).toEqual({ valid: true, normalized: 'torvalds' });
    expect(validateGithubUsername('a-b-c-123')).toEqual({ valid: true, normalized: 'a-b-c-123' });
    expect(validateGithubUsername('a'.repeat(39)).valid).toBe(true);
  });

  it('rejects empty, overlong, or malformed usernames', () => {
    expect(validateGithubUsername('').valid).toBe(false);
    expect(validateGithubUsername('   ').valid).toBe(false);
    expect(validateGithubUsername('a'.repeat(40)).valid).toBe(false);
    expect(validateGithubUsername('-leading').valid).toBe(false);
    expect(validateGithubUsername('trailing-').valid).toBe(false);
    expect(validateGithubUsername('double--hyphen').valid).toBe(false);
    expect(validateGithubUsername('bad_underscore').valid).toBe(false);
    expect(validateGithubUsername('user/repo').valid).toBe(false);
  });
});

describe('filterValidRepos', () => {
  it('excludes forked and archived repositories', () => {
    const repos = [
      { full_name: 'u/active', fork: false, archived: false },
      { full_name: 'u/forked', fork: true, archived: false },
      { full_name: 'u/archived', fork: false, archived: true },
      { full_name: 'u/both', fork: true, archived: true },
      { full_name: 'u/clean' },
    ];
    expect(filterValidRepos(repos).map((r) => r.full_name)).toEqual(['u/active', 'u/clean']);
  });
});

describe('computeSkillWeights', () => {
  it('mirrors Python weighting (0.6 bytes + 0.4 commits), confidence cap, and sorting', () => {
    const results = computeSkillWeights(
      { Python: 600, TypeScript: 400, UnknownLang: 1000 },
      { Python: 3, TypeScript: 7 }
    );

    // Total bytes = 2000 (includes UnknownLang), total commits = 10
    // Python: (600/2000)*0.6 + (3/10)*0.4 = 0.18 + 0.12 = 0.30 -> confidence 0.60
    // TypeScript: (400/2000)*0.6 + (7/10)*0.4 = 0.12 + 0.28 = 0.40 -> confidence 0.80
    expect(results).toEqual([
      {
        roadmap_skill: SKILL_LANGUAGE_MAP.TypeScript,
        language: 'TypeScript',
        combined_weight: 0.4,
        confidence: 0.8,
      },
      {
        roadmap_skill: SKILL_LANGUAGE_MAP.Python,
        language: 'Python',
        combined_weight: 0.3,
        confidence: 0.6,
      },
    ]);
  });

  it('caps confidence at 1.0 and handles empty maps safely', () => {
    const single = computeSkillWeights({ Rust: 1000 }, { Rust: 10 });
    expect(single).toEqual([
      {
        roadmap_skill: 'rust',
        language: 'Rust',
        combined_weight: 1,
        confidence: 1,
      },
    ]);
    expect(computeSkillWeights({}, {})).toEqual([]);
  });
});

describe('selectEntryLevelTopics', () => {
  it('picks topics with no prerequisites when GET /roadmaps includes topic metadata', () => {
    const selection = selectEntryLevelTopics(
      [
        {
          id: 'backend',
          topic_count: 4,
          topics: [
            { title: 'Internet & HTTP', prerequisites: [] },
            { title: 'REST APIs', prerequisites: ['backend:http'] },
            { title: 'Git Basics', prerequisite_count: 0 },
            { title: 'Databases', has_prerequisites: true },
          ],
        },
      ],
      'backend'
    );

    expect(selection).toEqual({
      roadmap_id: 'backend',
      topic_count: 4,
      entry_topics: ['Internet & HTTP', 'Git Basics'],
      source: 'roadmaps_api',
    });
  });

  it('falls back to curated entry-level topics when GET /roadmaps returns only { id, topic_count }', () => {
    const selection = selectEntryLevelTopics([{ id: 'backend', topic_count: 68 }], 'backend', 2);
    expect(selection.roadmap_id).toBe('backend');
    expect(selection.topic_count).toBe(68);
    expect(selection.entry_topics).toEqual(['Internet & HTTP', 'Basic Terminal Usage']);
    expect(selection.source).toBe('catalog_fallback');
  });
});
