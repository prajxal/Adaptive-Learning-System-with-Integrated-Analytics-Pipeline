import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePostHog } from '@posthog/react';
import { AlertCircle, ArrowRight, CheckCircle2, Github, Layers, Loader2 } from 'lucide-react';
import { validateGithubUsername, type ComputedSkillWeight } from '../../lib/skillSnapshot';

const ROADMAP_OPTIONS = [
  { id: 'backend', label: 'Backend' },
  { id: 'frontend', label: 'Frontend' },
  { id: 'full-stack', label: 'Full Stack' },
  { id: 'ai-engineer', label: 'AI Engineering' },
  { id: 'devops', label: 'DevOps' },
  { id: 'computer-science', label: 'Computer Science' },
] as const;

interface SnapshotResponse {
  roadmap_id: string;
  topic_count: number | null;
  entry_topics: string[];
  repo_count: number;
  analyzed_repo_count: number;
  skills: ComputedSkillWeight[];
  cached?: boolean;
}

const ERROR_MESSAGES: Record<string, string> = {
  invalid_username: 'Please enter a valid GitHub username (up to 39 letters, numbers, or hyphens).',
  not_found: 'No GitHub account matched that username. Double-check the spelling and try again.',
  no_repos: 'This GitHub account has no public non-fork, non-archived repositories to analyze.',
  rate_limited: 'Snapshot limit reached right now. Wait a bit or sign up to connect GitHub directly.',
  upstream_error: 'Could not reach GitHub right now. Please try again in a moment.',
  network_error: 'Network error while generating snapshot. Please try again.',
};

export function SkillSnapshot() {
  const posthog = usePostHog();
  const [username, setUsername] = useState('');
  const [roadmapId, setRoadmapId] = useState<string>(ROADMAP_OPTIONS[0].id);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SnapshotResponse | null>(null);

  const monoStyle = { fontFamily: '"IBM Plex Mono", monospace' };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const validation = validateGithubUsername(username);
    if (!validation.valid) {
      setResult(null);
      setErrorMsg(validation.error || ERROR_MESSAGES.invalid_username);
      posthog?.capture('snapshot_error', {
        roadmap_id: roadmapId,
        reason: 'invalid_username',
      });
      return;
    }

    setLoading(true);
    posthog?.capture('snapshot_started', { roadmap_id: roadmapId });

    try {
      const params = new URLSearchParams({
        username: validation.normalized,
        roadmap: roadmapId,
      });
      const resp = await fetch(`/api/snapshot?${params.toString()}`);
      const data = await resp.json().catch(() => null);

      if (!resp.ok || !data || data.error) {
        const reason = typeof data?.error === 'string' ? data.error : 'upstream_error';
        setResult(null);
        setErrorMsg(data?.message || ERROR_MESSAGES[reason] || ERROR_MESSAGES.upstream_error);
        posthog?.capture('snapshot_error', {
          roadmap_id: roadmapId,
          reason,
        });
        return;
      }

      const snapshot = data as SnapshotResponse;
      setResult(snapshot);
      posthog?.capture('snapshot_completed', {
        roadmap_id: snapshot.roadmap_id,
        repo_count: snapshot.repo_count,
        skill_count: snapshot.skills.length,
      });
    } catch {
      setResult(null);
      setErrorMsg(ERROR_MESSAGES.network_error);
      posthog?.capture('snapshot_error', {
        roadmap_id: roadmapId,
        reason: 'network_error',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <section id="skill-snapshot" className="py-16 bg-[#0A0A0F] border-t border-white/5 relative z-10">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-[#111118] border border-[rgba(0,255,178,0.2)] rounded-2xl p-6 sm:p-8 shadow-[0_0_30px_rgba(0,255,178,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <span
                className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#00FFB2]/10 border border-[#00FFB2]/40 text-[#00FFB2]"
                style={monoStyle}
              >
                Preview
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-white">
                Instant Skill Snapshot
              </h2>
            </div>
            <span className="text-xs text-gray-400" style={monoStyle}>
              Uses public GitHub data only. Nothing is stored.
            </span>
          </div>

          <p className="text-sm sm:text-base text-gray-400 mb-6">
            Enter any GitHub username and choose a target track to preview your inferred skills and starting topics.
          </p>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5 relative">
              <Github className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="GitHub username (e.g. torvalds)"
                aria-label="GitHub username"
                maxLength={39}
                className="w-full pl-10 pr-4 py-3 rounded-lg bg-[#0A0A0F] border border-white/15 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-[#00FFB2]/70"
              />
            </div>

            <div className="md:col-span-4">
              <select
                value={roadmapId}
                onChange={(e) => setRoadmapId(e.target.value)}
                aria-label="Target roadmap"
                className="w-full px-4 py-3 rounded-lg bg-[#0A0A0F] border border-white/15 text-sm text-white focus:outline-none focus:border-[#00FFB2]/70"
              >
                {ROADMAP_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={loading}
                className="w-full h-full min-h-[46px] flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-transparent border border-[#00FFB2]/70 text-[#00FFB2] font-bold text-sm hover:bg-[#00FFB2]/10 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Scanning…
                  </>
                ) : (
                  <>
                    Get Snapshot
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>

          {errorMsg && (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {result && (
            <div className="mt-6 pt-6 border-t border-white/10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div className="flex items-center justify-between text-xs text-gray-400" style={monoStyle}>
                  <span>
                    Detected skills ({result.skills.length})
                  </span>
                  <span>
                    {result.repo_count} public {result.repo_count === 1 ? 'repo' : 'repos'}
                  </span>
                </div>

                {result.skills.length > 0 ? (
                  <div className="space-y-3">
                    {result.skills.slice(0, 6).map((skill) => {
                      const pct = Math.round(skill.confidence * 100);
                      return (
                        <div key={skill.roadmap_skill} className="space-y-1.5">
                          <div className="flex items-center justify-between text-sm">
                            <span className="font-medium text-white">
                              {skill.language}{' '}
                              <span className="text-xs text-gray-400" style={monoStyle}>
                                ({skill.roadmap_skill})
                              </span>
                            </span>
                            <span className="text-xs text-[#00FFB2]" style={monoStyle}>
                              {pct}% confidence
                            </span>
                          </div>
                          <div className="h-1.5 bg-[#0A0A0F] rounded-full overflow-hidden border border-white/5">
                            <div
                              className="h-full bg-[#00FFB2] rounded-full"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#0A0A0F] border border-white/10 p-4 text-sm text-gray-400">
                    No mapped languages found across {result.repo_count} public{' '}
                    {result.repo_count === 1 ? 'repository' : 'repositories'}. You can still start with the foundational topics for this track.
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 rounded-xl bg-[#0A0A0F] border border-[rgba(0,255,178,0.18)] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Layers className="w-4 h-4 text-[#00FFB2]" />
                    <span>Starting topics ({result.roadmap_id})</span>
                  </div>
                  {typeof result.topic_count === 'number' && (
                    <span className="text-xs text-gray-400" style={monoStyle}>
                      {result.topic_count} total
                    </span>
                  )}
                </div>

                {result.entry_topics.length > 0 ? (
                  <ul className="space-y-2">
                    {result.entry_topics.map((topic) => (
                      <li key={topic} className="flex items-center gap-2 text-sm text-gray-300">
                        <CheckCircle2 className="w-4 h-4 text-[#00FFB2] shrink-0" />
                        <span>{topic}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-gray-400">
                    Entry-level topics are unlocked automatically as soon as you create your path.
                  </p>
                )}

                <Link
                  to="/signup"
                  onClick={() =>
                    posthog?.capture('snapshot_signup_clicked', {
                      roadmap_id: result.roadmap_id,
                    })
                  }
                  className="w-full flex items-center justify-center gap-2 bg-[#00FFB2]/10 border border-[#00FFB2]/70 text-[#00FFB2] px-4 py-2.5 rounded-lg text-sm font-bold hover:bg-[#00FFB2]/20 transition-colors"
                >
                  Save &amp; build full roadmap
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
