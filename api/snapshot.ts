import {
  computeSkillWeights,
  filterValidRepos,
  selectEntryLevelTopics,
  validateGithubUsername,
  type ComputedSkillWeight,
  type GitHubRepoSummary,
  type RoadmapApiEntry,
} from '../src/lib/skillSnapshot.js';

const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_REPOS_TO_INSPECT = 15;
const GITHUB_FETCH_BATCH_SIZE = 5;

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

interface CachedGitHubScan {
  repo_count: number;
  analyzed_repo_count: number;
  skills: ComputedSkillWeight[];
  expiresAt: number;
}

interface CachedRoadmaps {
  data: RoadmapApiEntry[];
  expiresAt: number;
}

const ipRateLimits = new Map<string, RateLimitBucket>();
const usernameCache = new Map<string, CachedGitHubScan>();
let roadmapsCache: CachedRoadmaps | null = null;

function jsonResponse(body: unknown, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkPerIpRateLimit(ip: string, now: number): { allowed: boolean; retryAfterSeconds: number } {
  for (const [key, bucket] of ipRateLimits.entries()) {
    if (bucket.resetAt <= now) ipRateLimits.delete(key);
  }

  const current = ipRateLimits.get(ip);
  if (!current || current.resetAt <= now) {
    ipRateLimits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (current.count >= RATE_LIMIT_MAX) {
    const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  current.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

function buildGithubHeaders(): Record<string, string> {
  const token = process.env.GITHUB_TOKEN?.trim();
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'LearnPathAI-SkillSnapshot',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function isGithubRateLimited(resp: Response): boolean {
  if (resp.status === 429) return true;
  if (resp.status === 403 && resp.headers.get('x-ratelimit-remaining') === '0') return true;
  return false;
}

class SnapshotHttpError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function fetchPublicRoadmaps(now: number): Promise<RoadmapApiEntry[]> {
  if (roadmapsCache && roadmapsCache.expiresAt > now) {
    return roadmapsCache.data;
  }

  const backendUrl = (process.env.VITE_BACKEND_URL || process.env.BACKEND_URL || '')
    .trim()
    .replace(/\/+$/, '');

  if (!backendUrl) {
    return [];
  }

  try {
    const res = await fetch(`${backendUrl}/roadmaps`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const payload = await res.json();
    if (!Array.isArray(payload)) return [];

    const normalized = payload.filter(
      (item): item is RoadmapApiEntry => Boolean(item && typeof item.id === 'string')
    );
    roadmapsCache = { data: normalized, expiresAt: now + CACHE_TTL_MS };
    return normalized;
  } catch {
    return [];
  }
}

async function scanGithubUser(username: string): Promise<{
  repo_count: number;
  analyzed_repo_count: number;
  skills: ComputedSkillWeight[];
}> {
  const headers = buildGithubHeaders();
  const reposUrl = `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed`;

  let reposResp: Response;
  try {
    reposResp = await fetch(reposUrl, { headers, signal: AbortSignal.timeout(8000) });
  } catch {
    throw new SnapshotHttpError(502, 'upstream_error', 'Unable to reach GitHub right now.');
  }

  if (reposResp.status === 404) {
    throw new SnapshotHttpError(404, 'not_found', 'GitHub user not found.');
  }
  if (isGithubRateLimited(reposResp)) {
    throw new SnapshotHttpError(429, 'rate_limited', 'GitHub API rate limit reached. Please try again later.');
  }
  if (!reposResp.ok) {
    throw new SnapshotHttpError(502, 'upstream_error', 'GitHub returned an unexpected error.');
  }

  const rawRepos = (await reposResp.json()) as unknown;
  if (!Array.isArray(rawRepos)) {
    throw new SnapshotHttpError(502, 'upstream_error', 'Unexpected response format from GitHub.');
  }

  const validRepos = filterValidRepos(rawRepos as GitHubRepoSummary[]);
  if (validRepos.length === 0) {
    throw new SnapshotHttpError(
      422,
      'no_repos',
      'No public non-fork, non-archived repositories found for this user.'
    );
  }

  const reposToInspect = validRepos.slice(0, MAX_REPOS_TO_INSPECT);
  const languageBytes: Record<string, number> = {};
  const languageCommits: Record<string, number> = {};

  for (let i = 0; i < reposToInspect.length; i += GITHUB_FETCH_BATCH_SIZE) {
    const batch = reposToInspect.slice(i, i + GITHUB_FETCH_BATCH_SIZE);
    await Promise.all(
      batch.map(async (repo) => {
        const [langResult, commitsResult] = await Promise.all([
          fetch(`https://api.github.com/repos/${repo.full_name}/languages`, {
            headers,
            signal: AbortSignal.timeout(6000),
          }).catch(() => null),
          fetch(
            `https://api.github.com/repos/${repo.full_name}/commits?author=${encodeURIComponent(username)}&per_page=30`,
            { headers, signal: AbortSignal.timeout(6000) }
          ).catch(() => null),
        ]);

        if (langResult && isGithubRateLimited(langResult)) {
          throw new SnapshotHttpError(429, 'rate_limited', 'GitHub API rate limit reached. Please try again later.');
        }
        if (commitsResult && isGithubRateLimited(commitsResult)) {
          throw new SnapshotHttpError(429, 'rate_limited', 'GitHub API rate limit reached. Please try again later.');
        }

        if (langResult?.ok) {
          const langJson = (await langResult.json()) as Record<string, number>;
          for (const [lang, bytesCount] of Object.entries(langJson)) {
            if (typeof bytesCount === 'number' && bytesCount > 0) {
              languageBytes[lang] = (languageBytes[lang] ?? 0) + bytesCount;
            }
          }
        }

        if (commitsResult?.ok) {
          const commitsJson = (await commitsResult.json()) as unknown;
          const commitCount = Array.isArray(commitsJson) ? commitsJson.length : 0;
          if (repo.language && commitCount > 0) {
            languageCommits[repo.language] = (languageCommits[repo.language] ?? 0) + commitCount;
          }
        }
      })
    );
  }

  return {
    repo_count: validRepos.length,
    analyzed_repo_count: reposToInspect.length,
    skills: computeSkillWeights(languageBytes, languageCommits),
  };
}

async function handleSnapshot(usernameRaw: string, roadmapRaw: string, request: Request): Promise<Response> {
  try {
    const now = Date.now();
    const ip = getClientIp(request);
    const rateCheck = checkPerIpRateLimit(ip, now);
    if (!rateCheck.allowed) {
      return jsonResponse(
        { error: 'rate_limited', message: 'Too many snapshot requests. Please try again later.' },
        429,
        { 'Retry-After': String(rateCheck.retryAfterSeconds) }
      );
    }

    const validation = validateGithubUsername(usernameRaw);
    if (!validation.valid) {
      return jsonResponse(
        { error: 'invalid_username', message: validation.error || 'Invalid GitHub username.' },
        400
      );
    }

    const username = validation.normalized;
    const roadmapId = (roadmapRaw || 'backend').trim() || 'backend';
    const cacheKey = username.toLowerCase();

    let scanResult: {
      repo_count: number;
      analyzed_repo_count: number;
      skills: ComputedSkillWeight[];
    };
    let cached = false;

    const cachedEntry = usernameCache.get(cacheKey);
    if (cachedEntry && cachedEntry.expiresAt > now) {
      scanResult = {
        repo_count: cachedEntry.repo_count,
        analyzed_repo_count: cachedEntry.analyzed_repo_count,
        skills: cachedEntry.skills,
      };
      cached = true;
    } else {
      try {
        scanResult = await scanGithubUser(username);
        usernameCache.set(cacheKey, {
          ...scanResult,
          expiresAt: now + CACHE_TTL_MS,
        });
      } catch (err) {
        if (err instanceof SnapshotHttpError) {
          return jsonResponse({ error: err.code, message: err.message }, err.status);
        }
        return jsonResponse({ error: 'upstream_error', message: 'Unable to analyze GitHub profile right now.' }, 502);
      }
    }

    const roadmaps = await fetchPublicRoadmaps(now);
    const entrySelection = selectEntryLevelTopics(roadmaps, roadmapId, 3);

    return jsonResponse(
      {
        roadmap_id: entrySelection.roadmap_id,
        topic_count: entrySelection.topic_count,
        entry_topics: entrySelection.entry_topics,
        entry_topics_source: entrySelection.source,
        repo_count: scanResult.repo_count,
        analyzed_repo_count: scanResult.analyzed_repo_count,
        skills: scanResult.skills,
        cached,
      },
      200
    );
  } catch (err) {
    console.error('[api/snapshot] Unexpected handler error:', err);
    return jsonResponse(
      { error: 'internal_error', message: 'Unexpected error while generating snapshot.' },
      500
    );
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url, 'http://localhost');
    const username = url.searchParams.get('username') ?? '';
    const roadmap = url.searchParams.get('roadmap') ?? 'backend';
    return await handleSnapshot(username, roadmap, request);
  } catch (err) {
    console.error('[api/snapshot] GET error:', err);
    return jsonResponse(
      { error: 'internal_error', message: 'Unexpected error while generating snapshot.' },
      500
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    let body: { username?: string; roadmap?: string } = {};
    try {
      body = (await request.json()) as { username?: string; roadmap?: string };
    } catch {
      return jsonResponse({ error: 'invalid_request', message: 'Expected JSON body.' }, 400);
    }
    return await handleSnapshot(body.username ?? '', body.roadmap ?? 'backend', request);
  } catch (err) {
    console.error('[api/snapshot] POST error:', err);
    return jsonResponse(
      { error: 'internal_error', message: 'Unexpected error while generating snapshot.' },
      500
    );
  }
}
