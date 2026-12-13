import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trophy, Upload, ChevronRight, ChevronDown, ChevronUp } from 'lucide-react';
import { useProfiles } from '../ProfileContext';
import { apiFetch } from '../api/client';

/**
 * DashboardPage — practice overview across every profile.
 *
 * Page header with the one primary action (analyze a new video), a quiet
 * stat strip, then the profiles as a scannable list: each row reads like a
 * line on a rehearsal schedule — who, how many takes, latest and best score.
 */

function ProfileInitial({ name }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 32, height: 32, borderRadius: 8, flexShrink: 0,
        background: 'var(--bg-subtle)', color: 'var(--text-secondary)',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 14, fontWeight: 600,
      }}
    >
      {(name || 'P').charAt(0).toUpperCase()}
    </span>
  );
}

function ScoreBar({ value }) {
  // Thin bar for the latest score: one accent, neutral track.
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <span aria-hidden="true" style={{ display: 'block', height: 4, borderRadius: 2, background: 'var(--bg-subtle)', overflow: 'hidden', marginTop: 6 }}>
      <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: 'var(--accent)', borderRadius: 2 }} />
    </span>
  );
}

function ProfileRow({ profile, summary, onOpenProfile }) {
  const sessions = summary?.session_count ?? null;
  const latest = summary?.latest_index ?? null;
  const best = summary?.best_index ?? null;
  const change = summary?.change_vs_previous ?? null;
  const metrics = summary?.metrics ?? null;

  const insight =
    summary === undefined
      ? 'Loading progress…'
      : summary === null
        ? 'Progress unavailable right now.'
        : (metrics && metrics.length > 0
          ? metrics
            .filter((m) => m.direction === 'improved' || m.direction === 'regressed')
            .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
            .slice(0, 1)
            .map((m) => (m.direction === 'improved' ? `Improving: ${m.label}` : `Watch: ${m.label}`))
            .pop() ||
          (sessions > 0 ? 'Holding steady' : 'No recorded sessions yet')
          : sessions > 0
            ? 'Holding steady'
            : 'No recorded sessions yet');

  const insightTone = insight.startsWith('Improving')
    ? 'var(--good)'
    : insight.startsWith('Watch') ? 'var(--warn)' : 'var(--text-muted)';

  return (
    <li className="profile-row">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <ProfileInitial name={profile?.name} />
        <div style={{ minWidth: 0 }}>
          <h3 style={{ fontSize: 15, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {profile?.name || 'Profile'}
          </h3>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            {summary === undefined
              ? 'Loading sessions…'
              : summary === null
                ? 'Sessions unavailable'
                : `${sessions ?? 0} ${sessions === 1 ? 'session' : 'sessions'}`}
          </div>
        </div>
      </div>

      <div className="profile-row-score">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span className="num" style={{ fontSize: 20, fontWeight: 500, color: latest != null ? 'var(--text-primary)' : 'var(--text-muted)' }}>
            {latest != null ? Math.round(latest) : '–'}
          </span>
          {change != null && (
            <span className="num" style={{ fontSize: 13, color: change > 0 ? 'var(--good)' : change < 0 ? 'var(--bad)' : 'var(--text-muted)' }}>
              {change > 0 ? `+${change.toFixed(1)}` : change.toFixed(1)} vs prev
            </span>
          )}
        </div>
        <ScoreBar value={latest} />
      </div>

      <div className="num profile-row-best" style={{ fontSize: 15, color: best != null ? 'var(--text-primary)' : 'var(--text-muted)' }}>
        {best != null ? Math.round(best) : '–'}
      </div>

      <div className="profile-row-insight" style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
        <span className="dot" style={{ background: insightTone }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{insight}</span>
      </div>

      <button
        type="button"
        className="btn-light"
        onClick={() => onOpenProfile(profile?.profile_id)}
        aria-label={`Open profile ${profile?.name || ''}`.trim()}
        style={{ justifySelf: 'end' }}
      >
        Open
        <ChevronRight size={16} strokeWidth={1.5} color="var(--text-muted)" />
      </button>
    </li>
  );
}

function ProfileCardWithSummary({ profile, onOpenProfile }) {
  const [summary, setSummary] = useState(undefined);

  useEffect(() => {
    let cancelled = false;
    setSummary(undefined);
    apiFetch(`/api/v1/profiles/${profile.profile_id}/summary`)
      .then((s) => {
        if (!cancelled) setSummary(s);
      })
      .catch(() => {
        if (!cancelled) setSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [profile.profile_id]);

  return <ProfileRow profile={profile} summary={summary} onOpenProfile={onOpenProfile} />;
}

export function DashboardPage() {
  const { profiles, activeProfile, selectProfile, loadFailed } = useProfiles();
  const navigate = useNavigate();

  const [showAllProfiles, setShowAllProfiles] = useState(false);

  // Aggregate stats across profiles
  const [metricsLoading, setMetricsLoading] = useState(true);
  const [aggregates, setAggregates] = useState({
    totalSessions: null,
    activeProfilesCount: null,
    bestScore: null,
    avgScore: null,
  });

  // Sort profiles alphabetically by name (case-insensitive)
  const sortedProfiles = useMemo(() => {
    if (!profiles || !Array.isArray(profiles)) return [];
    return [...profiles].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', undefined, {
        sensitivity: 'base',
        numeric: true,
      })
    );
  }, [profiles]);

  // Limit default display to 4 profiles, with toggle to show all
  const PROFILE_LIMIT = 4;
  const hasMoreProfiles = sortedProfiles.length > PROFILE_LIMIT;
  const displayedProfiles = showAllProfiles || !hasMoreProfiles
    ? sortedProfiles
    : sortedProfiles.slice(0, PROFILE_LIMIT);

  useEffect(() => {
    let cancelled = false;
    if (!profiles) return;

    (async () => {
      try {
        setMetricsLoading(true);
        const summaries = await Promise.all(
          profiles.map((p) =>
            apiFetch(`/api/v1/profiles/${p.profile_id}/summary`).catch(() => null)
          )
        );

        if (cancelled) return;

        let totalSessions = 0;
        let bestScore = null;
        const validLatestScores = [];

        for (const s of summaries) {
          if (!s) continue;
          if (typeof s.session_count === 'number') {
            totalSessions += s.session_count;
          }
          if (typeof s.best_index === 'number') {
            if (bestScore === null || s.best_index > bestScore) {
              bestScore = s.best_index;
            }
          }
          if (typeof s.latest_index === 'number') {
            validLatestScores.push(s.latest_index);
          }
        }

        const avgScore =
          validLatestScores.length > 0
            ? validLatestScores.reduce((a, b) => a + b, 0) / validLatestScores.length
            : null;

        setAggregates({
          totalSessions,
          activeProfilesCount: profiles.length,
          bestScore,
          avgScore,
        });
      } catch (err) {
        console.error('Failed to load dashboard aggregate metrics:', err);
      } finally {
        if (!cancelled) setMetricsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [profiles]);

  const openScoreboard = () => navigate('/scoreboard');
  const openAnalyze = () => navigate('/analyze');
  const handleOpenProfile = (profileId) => {
    if (profileId) {
      selectProfile(profileId);
      navigate('/history');
    } else {
      openAnalyze();
    }
  };

  const fmtScore = (v) => (v == null ? '–' : (aggregates.activeProfilesCount > 1 ? Math.round(v) : v.toFixed(1)));

  return (
    <div className="animate-fade-in">
      <div className="page-head">
        <div>
          <h1 className="page-title">Practice overview</h1>
          <p className="page-sub">
            {activeProfile
              ? `Showing ${activeProfile.name}'s recordings below.`
              : 'Select a profile to review its recorded sessions.'}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn-light" onClick={openScoreboard} style={{ height: 40 }}>
            <Trophy size={16} strokeWidth={1.5} color="var(--text-muted)" />
            View scoreboard
          </button>
          <button type="button" onClick={openAnalyze} className="btn-primary">
            <Upload size={16} strokeWidth={1.5} />
            Analyze a new video
          </button>
        </div>
      </div>

      <div className="stat-row" style={{ marginBottom: 32 }}>
        <div className="stat">
          <div className="stat-label">Sessions recorded</div>
          <div className="stat-value">{metricsLoading ? '–' : aggregates.totalSessions ?? 0}</div>
          <div className="stat-meta">Across all profiles</div>
        </div>
        <div className="stat">
          <div className="stat-label">Profiles</div>
          <div className="stat-value">{metricsLoading ? '–' : aggregates.activeProfilesCount ?? 0}</div>
          <div className="stat-meta">People practicing here</div>
        </div>
        <div className="stat">
          <div className="stat-label">Best score</div>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>
            {metricsLoading ? '–' : fmtScore(aggregates.bestScore)}
          </div>
          <div className="stat-meta">Highest SmartSpeak Index</div>
        </div>
        <div className="stat">
          <div className="stat-label">Average score</div>
          <div className="stat-value">{metricsLoading ? '–' : fmtScore(aggregates.avgScore)}</div>
          <div className="stat-meta">Of each profile's latest take</div>
        </div>
      </div>

      <section className="panel" aria-labelledby="profiles-heading">
        <div className="pro-card-header">
          <div>
            <h2 id="profiles-heading" className="section-title">Profiles</h2>
            <p className="section-sub">
              {profiles
                ? hasMoreProfiles && !showAllProfiles
                  ? `Showing 4 of ${sortedProfiles.length}, A–Z`
                  : `${sortedProfiles.length} ${sortedProfiles.length === 1 ? 'profile' : 'profiles'}, A–Z`
                : 'Loading profiles…'}
            </p>
          </div>
        </div>

        {loadFailed && (
          <div role="alert" style={{
            margin: 24, padding: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
            background: 'var(--bad-bg)', border: '1px solid var(--bad-border)', borderRadius: 'var(--radius-md)',
            color: 'var(--bad)', fontSize: 14,
          }}>
            Profiles could not be loaded. Check that the SmartSpeak backend is running.
            <button type="button" className="btn-light" onClick={() => window.location.reload()}>
              Retry
            </button>
          </div>
        )}

        {!loadFailed && (!profiles || profiles.length === 0) && (
          <div style={{ padding: '40px 24px', color: 'var(--text-secondary)', fontSize: 14 }}>
            No profiles yet. Create one from the profile picker in the header, then analyze a first video.
          </div>
        )}

        {!loadFailed && profiles && profiles.length > 0 && (
          <>
            <div className="profile-row profile-row-head" aria-hidden="true">
              <span>Name</span>
              <span>Latest</span>
              <span className="profile-row-best">Best</span>
              <span className="profile-row-insight">Trend</span>
              <span />
            </div>
            <ul style={{ listStyle: 'none' }}>
              {displayedProfiles.map((p) => (
                <ProfileCardWithSummary
                  key={p.profile_id}
                  profile={p}
                  onOpenProfile={handleOpenProfile}
                />
              ))}
            </ul>

            {hasMoreProfiles && (
              <div style={{ padding: '12px 24px', borderTop: '1px solid var(--border-subtle)' }}>
                <button
                  type="button"
                  onClick={() => setShowAllProfiles((prev) => !prev)}
                  className="btn-quiet"
                  data-testid="toggle-profiles-btn"
                  aria-expanded={showAllProfiles}
                >
                  {showAllProfiles ? (
                    <>
                      <ChevronUp size={16} strokeWidth={1.5} />
                      <span>Show less</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown size={16} strokeWidth={1.5} />
                      <span>Show all {sortedProfiles.length}</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export default DashboardPage;
