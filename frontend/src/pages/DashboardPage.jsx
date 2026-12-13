import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Trophy,
  Upload,
  ArrowRight,
  TrendingUp,
  Users,
  Award,
  Activity,
  Layers,
  ChevronRight,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useProfiles } from '../ProfileContext';
import { apiFetch } from '../api/client';


function ProfileAvatar({ name }) {
  const initial = (name || 'P').charAt(0).toUpperCase();
  const colors = [
    { bg: '#fbedee', text: '#970f22' },
    { bg: '#e6f6f4', text: '#0d8878' },
    { bg: '#edf4fe', text: '#2878e7' },
    { bg: '#fef7ec', text: '#e8780b' },
  ];
  const charCode = (name || 'A').charCodeAt(0);
  const color = colors[charCode % colors.length];

  return (
    <div
      style={{
        width: 44,
        height: 44,
        borderRadius: '50%',
        background: color.bg,
        color: color.text,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '1.1rem',
        fontWeight: 800,
        flexShrink: 0,
      }}
    >
      {initial}
    </div>
  );
}

function ProfileCard({ profile, summary, onOpenProfile }) {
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
            .map((m) => {
              if (m.direction === 'improved') {
                return `Improving: ${m.label}`;
              }
              return `Watch: ${m.label}`;
            })
            .pop() ||
          (sessions > 0 ? 'Consistent practice trajectory' : 'No recorded sessions yet')
          : sessions > 0
            ? 'Consistent practice trajectory'
            : 'No recorded sessions yet');

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-lg)',
        padding: '22px 20px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: 16,
        boxShadow: 'var(--shadow-card)',
        transition: 'all 0.2s ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = 'var(--accent-border)';
        e.currentTarget.style.boxShadow = 'var(--shadow-card-hover)';
        e.currentTarget.style.transform = 'translateY(-2px)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = 'var(--border-subtle)';
        e.currentTarget.style.boxShadow = 'var(--shadow-card)';
        e.currentTarget.style.transform = 'none';
      }}
    >
      <div>
        {/* Profile Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <ProfileAvatar name={profile?.name} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <h3
              style={{
                fontSize: '1.05rem',
                fontWeight: 700,
                color: 'var(--text-primary)',
                margin: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {profile?.name || 'Profile'}
            </h3>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 2 }}>
              {summary === undefined
                ? 'Loading sessions…'
                : summary === null
                  ? 'Sessions unavailable'
                  : `${sessions ?? 0} ${sessions === 1 ? 'session' : 'sessions'}`}
            </div>
          </div>
        </div>

        {/* Score metrics strip */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 10,
            marginTop: 18,
            padding: '12px 14px',
            background: 'var(--bg-subtle)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Latest Score
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: latest != null ? 'var(--text-primary)' : 'var(--text-muted)', lineHeight: 1.2, marginTop: 2 }}>
              {latest != null ? Math.round(latest) : '–'}
            </div>
            {change != null && (
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: change > 0 ? 'var(--green)' : change < 0 ? 'var(--red)' : 'var(--text-muted)', marginTop: 2 }}>
                {change > 0 ? `+${change.toFixed(1)}` : change.toFixed(1)} vs prev
              </div>
            )}
          </div>

          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Best Score
            </div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, color: best != null ? 'var(--accent)' : 'var(--text-muted)', lineHeight: 1.2, marginTop: 2 }}>
              {best != null ? Math.round(best) : '–'}
            </div>
          </div>
        </div>

        {/* Insight / hint line */}
        <div
          style={{
            fontSize: '0.78rem',
            color: 'var(--text-secondary)',
            marginTop: 12,
            lineHeight: 1.4,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--secondary-accent)', flexShrink: 0 }}></span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{insight}</span>
        </div>
      </div>

      {/* Card Action */}
      <button
        type="button"
        onClick={() => onOpenProfile(profile?.profile_id)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          padding: '10px 14px',
          background: 'var(--accent-light)',
          border: '1px solid var(--accent-border)',
          borderRadius: 'var(--radius-md)',
          color: 'var(--accent)',
          fontSize: '0.85rem',
          fontWeight: 700,
          cursor: 'pointer',
          transition: 'all 0.15s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'var(--accent)';
          e.currentTarget.style.color = '#ffffff';
          e.currentTarget.style.borderColor = 'var(--accent)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'var(--accent-light)';
          e.currentTarget.style.color = 'var(--accent)';
          e.currentTarget.style.borderColor = 'var(--accent-border)';
        }}
      >
        <span>Open Profile</span>
        <ChevronRight size={15} />
      </button>
    </div>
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

  return <ProfileCard profile={profile} summary={summary} onOpenProfile={onOpenProfile} />;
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

  return (
    <div className="animate-fade-in" style={{ maxWidth: 1040, margin: '0 auto' }}>
      {/* Hero Section */}
      <div
        style={{
          background: 'linear-gradient(135deg, #ffffff 0%, #fdfcfb 100%)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-xl)',
          padding: '36px 36px',
          boxShadow: 'var(--shadow-card)',
          position: 'relative',
          overflow: 'hidden',
          marginBottom: 28,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ maxWidth: 560, position: 'relative', zIndex: 1 }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 12px',
                background: 'var(--accent-light)',
                border: '1px solid var(--accent-border)',
                borderRadius: 'var(--radius-full)',
                fontSize: '0.75rem',
                color: 'var(--accent)',
                fontWeight: 700,
                letterSpacing: '0.04em',
                textTransform: 'uppercase',
                marginBottom: 14,
              }}
            >
              <Activity size={13} />
              Speaking Workspace
            </div>

            <h1
              style={{
                fontSize: 'clamp(1.8rem, 3.8vw, 2.3rem)',
                fontWeight: 800,
                color: 'var(--text-primary)',
                letterSpacing: '-0.03em',
                lineHeight: 1.2,
                margin: '0 0 10px',
              }}
            >
              Your <span style={{ color: 'var(--accent)' }}>Speaking Workspace</span>
            </h1>

            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: 1.6 }}>
              {activeProfile
                ? `Showing ${activeProfile.name}'s recordings below.`
                : 'Select a profile to review its recorded sessions.'}
            </p>

            {activeProfile && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: 18,
                  padding: '6px 14px',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.82rem',
                }}
              >
                <span style={{ color: 'var(--accent)', fontWeight: 700 }}>Active Profile:</span>
                <strong style={{ color: 'var(--text-primary)' }}>{activeProfile.name}</strong>
              </div>
            )}
          </div>

          {/* Decorative Microphone Illustration */}
          <div
            style={{
              flexShrink: 0,
              width: 140,
              height: 140,
              borderRadius: '50%',
              background: 'radial-gradient(circle, #fbedee 0%, #ffffff 80%)',
              border: '1px solid var(--accent-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 24px rgba(151, 15, 34, 0.08)',
            }}
          >
            <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--accent)' }}>
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" fill="rgba(151, 15, 34, 0.1)" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
              <line x1="8" x2="16" y1="22" y2="22" />
            </svg>
          </div>
        </div>
      </div>

      {/* 4 Summary Metric Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: 16,
          marginBottom: 28,
        }}
      >
        {/* Card 1: Total Sessions */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '20px 22px',
            boxShadow: 'var(--shadow-card)',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '12px',
              background: 'var(--accent-light)',
              color: 'var(--accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Layers size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>Total Sessions</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2, marginTop: 2 }}>
              {metricsLoading ? '–' : aggregates.totalSessions ?? 0}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>Across all profiles</div>
          </div>
        </div>

        {/* Card 2: Active Profiles */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '20px 22px',
            boxShadow: 'var(--shadow-card)',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '12px',
              background: 'var(--secondary-accent-light)',
              color: 'var(--secondary-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Users size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>Active Profiles</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2, marginTop: 2 }}>
              {metricsLoading ? '–' : aggregates.activeProfilesCount ?? 0}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>Configured in app</div>
          </div>
        </div>

        {/* Card 3: Best Score */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '20px 22px',
            boxShadow: 'var(--shadow-card)',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '12px',
              background: 'var(--amber-light)',
              color: 'var(--amber)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Award size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>Best Score</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--accent)', lineHeight: 1.2, marginTop: 2 }}>
              {metricsLoading || aggregates.bestScore == null ? '–' : (aggregates.activeProfilesCount > 1 ? Math.round(aggregates.bestScore) : aggregates.bestScore.toFixed(1))}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>Platform peak</div>
          </div>
        </div>

        {/* Card 4: Average Score */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '20px 22px',
            boxShadow: 'var(--shadow-card)',
            display: 'flex',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '12px',
              background: 'var(--blue-light)',
              color: 'var(--blue)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <TrendingUp size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>Average Score</div>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2, marginTop: 2 }}>
              {metricsLoading || aggregates.avgScore == null ? '–' : (aggregates.activeProfilesCount > 1 ? Math.round(aggregates.avgScore) : aggregates.avgScore.toFixed(1))}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: 2 }}>Across recent takes</div>
          </div>
        </div>
      </div>

      {/* Your Profiles Section Card */}
      <div className="pro-card" style={{ marginBottom: 28 }}>
        <div className="pro-card-header">
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              Your Profiles
            </h2>
            <p style={{ fontSize: '0.825rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
              {profiles
                ? hasMoreProfiles && !showAllProfiles
                  ? `Showing 4 of ${sortedProfiles.length} profiles (A–Z)`
                  : `${sortedProfiles.length} ${sortedProfiles.length === 1 ? 'profile' : 'profiles'} configured with individual score tracking`
                : 'Loading profiles…'}
            </p>
          </div>

          <button
            type="button"
            className="btn-light"
            onClick={openScoreboard}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
          >
            <Trophy size={15} color="var(--amber)" />
            <span>View Scoreboard</span>
          </button>
        </div>

        <div className="pro-card-body">
          {loadFailed && (
            <div
              role="alert"
              style={{
                padding: 16,
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 'var(--radius-md)',
                color: '#991b1b',
                fontSize: '0.85rem',
              }}
            >
              Profiles could not be loaded. Please ensure the backend server is running.
              <button
                type="button"
                className="btn-light"
                onClick={() => window.location.reload()}
                style={{ marginLeft: 12 }}
              >
                Retry
              </button>
            </div>
          )}

          {!loadFailed && (!profiles || profiles.length === 0) && (
            <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-muted)' }}>
              No profiles found. Create one using the profile picker in the header.
            </div>
          )}

          {!loadFailed && profiles && profiles.length > 0 && (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                  gap: 18,
                }}
              >
                {displayedProfiles.map((p) => (
                  <ProfileCardWithSummary
                    key={p.profile_id}
                    profile={p}
                    onOpenProfile={handleOpenProfile}
                  />
                ))}
              </div>

              {hasMoreProfiles && (
                <div
                  style={{
                    marginTop: 22,
                    display: 'flex',
                    justifyContent: 'center',
                    paddingTop: 16,
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowAllProfiles((prev) => !prev)}
                    className="btn-light"
                    data-testid="toggle-profiles-btn"
                    aria-expanded={showAllProfiles}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '10px 22px',
                      fontWeight: 700,
                      fontSize: '0.875rem',
                      borderRadius: 'var(--radius-full)',
                      background: '#ffffff',
                      border: '1px solid var(--border-subtle)',
                      boxShadow: 'var(--shadow-xs, 0 1px 3px rgba(0,0,0,0.06))',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      color: 'var(--text-primary)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = 'var(--accent-border)';
                      e.currentTarget.style.boxShadow = '0 3px 8px rgba(151, 15, 34, 0.1)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = 'var(--border-subtle)';
                      e.currentTarget.style.boxShadow = 'var(--shadow-xs, 0 1px 3px rgba(0,0,0,0.06))';
                    }}
                  >
                    {showAllProfiles ? (
                      <>
                        <ChevronUp size={16} color="var(--accent)" />
                        <span>Show Less</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown size={16} color="var(--accent)" />
                        <span>Show All Profiles ({sortedProfiles.length})</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Secondary Action: Analyze a New Video */}
      <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
        <button
          type="button"
          onClick={openAnalyze}
          className="btn-primary"
          style={{ padding: '12px 22px' }}
        >
          <Upload size={16} />
          <span>Analyze a New Video</span>
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}

export default DashboardPage;

