import React, { useEffect, useState } from 'react';
import { Activity, TrendingDown, TrendingUp, Minus, Target, CheckCircle2, CircleDashed } from 'lucide-react';
import { apiFetch } from '../api/client';

const GOAL_LABELS = {
  wpm: 'Pace', fillers: 'Fillers', pauses: 'Pauses', repetitions: 'Repeats',
  eye_contact: 'Eye contact', posture: 'Posture', gestures: 'Gestures', head_movement: 'Head',
};

const DIRECTION_STYLE = {
  improved: { color: '#059669', Icon: TrendingUp },
  regressed: { color: '#dc2626', Icon: TrendingDown },
  same: { color: '#64748b', Icon: Minus },
  unavailable: { color: '#94a3b8', Icon: Minus },
};

function fmt(v, unit = '') {
  if (v == null) return '–';
  const num = Math.abs(v % 1) < 0.05 ? v.toFixed(0) : v.toFixed(1);
  return `${num}${unit}`;
}

/**
 * ProfileProgress — the active profile's progress overview (Part 2),
 * backed by GET /api/v1/profiles/{id}/summary: session count, latest /
 * best / last-3 average index, change vs previous, key-metric
 * latest-vs-previous chips (compare_service verdicts) and the current
 * focus goal with its met flag.
 *
 * Switching profiles drops the previous summary immediately (no stale
 * flash) and refetches. Hidden when there is no active profile, the
 * request fails, or the profile has no completed sessions yet.
 */
export function ProfileProgress({ profileId }) {
  const [summary, setSummary] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!profileId) {
      setSummary(null);
      setFailed(false);
      return undefined;
    }
    let cancelled = false;
    // Clear immediately on profile switch so the previous profile's numbers
    // never render while the new summary loads.
    setSummary(null);
    setFailed(false);
    (async () => {
      try {
        const data = await apiFetch(`/api/v1/profiles/${profileId}/summary`);
        if (!cancelled) setSummary(data);
      } catch (e) {
        console.error('Failed to load profile summary:', e);
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [profileId]);

  if (!profileId || failed || !summary || summary.session_count === 0) return null;

  const change = summary.change_vs_previous;
  const changeColor = change == null ? 'var(--text-muted)' : change > 0.05 ? '#059669' : change < -0.05 ? '#dc2626' : 'var(--text-muted)';

  return (
    <div className="pro-card animate-fade-in" style={{ marginTop: 24 }} data-testid="profile-progress">
      <div className="pro-card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Activity size={17} color="var(--accent)" />
          <h3 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
            Progress — {summary.name}
          </h3>
        </div>
        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
          {summary.session_count} analyzed session{summary.session_count === 1 ? '' : 's'}
        </span>
      </div>

      <div className="pro-card-body" style={{ paddingTop: 16 }}>
        {/* Headline numbers */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
          {[
            { label: 'Latest', value: fmt(summary.latest_index) },
            { label: 'Best', value: fmt(summary.best_index) },
            { label: 'Last-3 average', value: fmt(summary.last3_average) },
            {
              label: 'Vs previous',
              value: change == null ? 'baseline' : `${change > 0 ? '+' : ''}${change.toFixed(1)}`,
              color: changeColor,
            },
          ].map((stat) => (
            <div key={stat.label} style={{
              flex: '1 1 120px', background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)', padding: '10px 12px', textAlign: 'center',
            }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                {stat.label}
              </div>
              <div style={{ fontSize: '1.15rem', fontWeight: 800, color: stat.color || 'var(--text-primary)', marginTop: 2 }}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        {/* Key-metric chips: latest vs previous */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {summary.metrics.map((m) => {
            const { color, Icon } = DIRECTION_STYLE[m.direction] || DIRECTION_STYLE.unavailable;
            return (
              <span
                key={m.metric}
                title={m.verdict || `${m.label}: no comparable previous value`}
                data-direction={m.direction}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  border: `1px solid ${color}44`, background: `${color}10`,
                  borderRadius: 999, padding: '3px 10px',
                  fontSize: '0.72rem', fontWeight: 700, color,
                }}
              >
                <Icon size={12} />
                <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{m.label}</span>
                {fmt(m.latest, m.unit)}
              </span>
            );
          })}
        </div>

        {/* Current focus goal */}
        {summary.focus_goal && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, marginTop: 14,
            fontSize: '0.8rem', color: 'var(--text-secondary)',
          }}>
            <Target size={15} color="#d97706" />
            <span>
              Current focus: <strong>{GOAL_LABELS[summary.focus_goal] || summary.focus_goal}</strong>
              {summary.focus_goal_met === true && (
                <span style={{ color: '#059669', fontWeight: 700 }}> — previous goal met <CheckCircle2 size={13} style={{ verticalAlign: '-2px' }} /></span>
              )}
              {summary.focus_goal_met === false && (
                <span style={{ color: '#d97706', fontWeight: 700 }}> — previous goal still in progress <CircleDashed size={13} style={{ verticalAlign: '-2px' }} /></span>
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default ProfileProgress;
