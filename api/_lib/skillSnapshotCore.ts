export const SKILL_LANGUAGE_MAP: Record<string, string> = {
  Python: 'python-developer',
  JavaScript: 'javascript',
  TypeScript: 'typescript',
  Go: 'golang',
  Rust: 'rust',
  Java: 'java',
  'C++': 'cpp',
  CSS: 'css',
  HTML: 'html-css',
};

export interface GitHubRepoSummary {
  name?: string;
  full_name: string;
  fork?: boolean;
  archived?: boolean;
  language?: string | null;
}

export interface ComputedSkillWeight {
  roadmap_skill: string;
  language: string;
  combined_weight: number;
  confidence: number;
}

export interface RoadmapTopicItem {
  id?: string;
  title: string;
  prerequisites?: unknown[] | null;
  prerequisite_count?: number | null;
  has_prerequisites?: boolean | null;
}

export interface RoadmapApiEntry {
  id: string;
  topic_count?: number;
  topics?: RoadmapTopicItem[];
  courses?: RoadmapTopicItem[];
  nodes?: RoadmapTopicItem[];
}

export interface EntryLevelSelection {
  roadmap_id: string;
  topic_count: number | null;
  entry_topics: string[];
  source: 'roadmaps_api' | 'catalog_fallback';
}

export interface UsernameValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

const GITHUB_USERNAME_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;

/**
 * Fallback entry-level (zero-prerequisite) topic titles used when GET /roadmaps
 * returns only { id, topic_count } without embedded topic lists.
 */
const FALLBACK_ENTRY_TOPICS: Record<string, string[]> = {
  backend: ['Internet', 'Git and Terminal Usage', 'Version Control Systems'],
  frontend: ['Internet', 'HTML', 'JavaScript'],
  'frontend-beginner': ['HTML', 'JavaScript', 'Git'],
  'full-stack': ['HTML', 'JavaScript', 'Git and GitHub'],
  'ai-engineer': ['Python', 'Basic Machine Learning', 'What is Machine Learning?'],
  devops: ['Linux Basics', 'Networking Fundamentals', 'Git'],
  'computer-science': ['Programming Fundamentals', 'Basic Data Structures', 'Data Structures and Algorithms'],
  python: ['Learn the Basics', 'All about Variables', 'Control Flow'],
  'python-developer': ['Learn the Basics', 'Python', 'Functions'],
  javascript: ['Introduction to JavaScript', 'All about Variables', 'Control Flow'],
  typescript: ['Introduction to TypeScript', 'Type Compatibility'],
  golang: ['Learn the Basics', 'Functions'],
  rust: ['Introduction to Language', 'Learn the Basics'],
  java: ['Learn the Basics', 'OOP Fundamentals'],
  cpp: ['Introduction to Language', 'Learn the Basics', 'Standard Library + STL'],
};

/**
 * Validate a GitHub username against GitHub's rules (1-39 chars, alphanumeric or
 * single non-leading/non-trailing hyphens).
 */
export function validateGithubUsername(raw: string): UsernameValidationResult {
  const normalized = (raw ?? '').trim();
  if (!normalized) {
    return { valid: false, normalized, error: 'Enter a GitHub username.' };
  }
  if (normalized.length > 39) {
    return { valid: false, normalized, error: 'GitHub usernames are at most 39 characters.' };
  }
  if (!GITHUB_USERNAME_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Use letters, numbers, or single hyphens (no leading/trailing hyphens).',
    };
  }
  return { valid: true, normalized };
}

/**
 * Filter repositories matching backend/services/github_skill_extractor.py:
 * exclude forks and archived repositories.
 */
export function filterValidRepos<T extends GitHubRepoSummary>(repos: T[]): T[] {
  return repos.filter((repo) => !repo.fork && !repo.archived);
}

function roundTo6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Exact TypeScript port of compute_skill_weights from
 * backend/services/github_skill_extractor.py.
 */
export function computeSkillWeights(
  languageBytes: Record<string, number>,
  languageCommits: Record<string, number>
): ComputedSkillWeight[] {
  const totalBytes = Object.values(languageBytes).reduce((acc, v) => acc + v, 0) || 1;
  const totalCommits = Object.values(languageCommits).reduce((acc, v) => acc + v, 0) || 1;

  const results: ComputedSkillWeight[] = [];

  for (const [language, roadmapSkill] of Object.entries(SKILL_LANGUAGE_MAP)) {
    const bCount = languageBytes[language] ?? 0;
    const cCount = languageCommits[language] ?? 0;

    const byteWeight = bCount / totalBytes;
    const commitWeight = cCount / totalCommits;
    const combinedWeight = byteWeight * 0.6 + commitWeight * 0.4;

    if (combinedWeight > 0) {
      const confidence = Math.min(1.0, combinedWeight * 2);
      results.push({
        roadmap_skill: roadmapSkill,
        language,
        combined_weight: roundTo6(combinedWeight),
        confidence: roundTo6(confidence),
      });
    }
  }

  return results.sort((a, b) => b.combined_weight - a.combined_weight);
}

function hasNoPrerequisites(topic: RoadmapTopicItem): boolean {
  if (topic.has_prerequisites === true) return false;
  if (typeof topic.prerequisite_count === 'number' && topic.prerequisite_count > 0) return false;
  if (Array.isArray(topic.prerequisites) && topic.prerequisites.length > 0) return false;
  return true;
}

/**
 * Select entry-level topics (no prerequisites) for the requested roadmap from
 * the public GET /roadmaps payload, falling back to curated starter topics
 * when GET /roadmaps returns only { id, topic_count }.
 */
export function selectEntryLevelTopics(
  roadmaps: RoadmapApiEntry[],
  requestedRoadmapId: string,
  limit = 3
): EntryLevelSelection {
  const normalizedTarget = requestedRoadmapId.trim().toLowerCase();
  const matched = roadmaps.find((r) => r.id.toLowerCase() === normalizedTarget);
  const resolvedId = matched?.id ?? normalizedTarget;
  const topicCount = typeof matched?.topic_count === 'number' ? matched.topic_count : null;

  const embeddedTopics = matched?.topics ?? matched?.courses ?? matched?.nodes;
  if (Array.isArray(embeddedTopics) && embeddedTopics.length > 0) {
    const entryTopics = embeddedTopics
      .filter((t) => Boolean(t?.title) && hasNoPrerequisites(t))
      .slice(0, limit)
      .map((t) => t.title);

    return {
      roadmap_id: resolvedId,
      topic_count: topicCount,
      entry_topics: entryTopics,
      source: 'roadmaps_api',
    };
  }

  const fallback = FALLBACK_ENTRY_TOPICS[resolvedId.toLowerCase()] ?? [];
  return {
    roadmap_id: resolvedId,
    topic_count: topicCount,
    entry_topics: fallback.slice(0, limit),
    source: 'catalog_fallback',
  };
}
