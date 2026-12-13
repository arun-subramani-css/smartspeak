import React, { useEffect, useState } from 'react';
import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { apiFetch } from '../api/client';

const GOAL_LABELS = {
  wpm: 'Pace', fillers: 'Fillers', pauses: 'Pauses', repetitions: 'Repeats',
  eye_contact: 'Eye contact', posture: 'Posture', gestures: 'Gestures', head_movement: 'Head',
};

const DIRECTION_STYLE = {
  improved: { color: 'var(--good)', Icon: TrendingUp },
  regressed: { color: 'var(--bad)', Icon: TrendingDown },
  same: { color: 'var(--text-secondary)', Icon: Minus },
  unavailable: { color: 'var(--text-muted)', Icon: Minus },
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

  if (!profileId || failed || !summary || !summary.session_count) return null;

  const change = summary.change_vs_previous;
  const changeColor = change == null ? 'var(--text-muted)' : change > 0.05 ? 'var(--good)' : change < -0.05 ? 'var(--bad)' : 'var(--text-muted)';

  return (
    <section className="panel animate-fade-in" data-testid="profile-progress" aria-labelledby="progress-heading">
      <div className="pro-card-header">
        <div>
          <h2 id="progress-heading" className="section-title">Progress — {summary.name}</h2>
          <p className="section-sub">
            {summary.session_count} analyzed session{summary.session_count === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      <div className="pro-card-body" style={{ paddingTop: 16 }}>
        {/* Headline numbers */}
        <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '16px 24px', marginBottom: 20 }}>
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
            <div key={stat.label}>
              <dt style={{ fontSize: 13, color: 'var(--text-muted)' }}>{stat.label}</dt>
              <dd className="num" style={{ fontSize: 22, fontWeight: 500, color: stat.color || 'var(--text-primary)' }}>
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>

        {/* Key metrics: latest vs previous */}
        <ul style={{ listStyle: 'none', borderTop: '1px solid var(--border-subtle)' }}>
          {(summary.metrics || []).map((m) => {
            const { color, Icon } = DIRECTION_STYLE[m.direction] || DIRECTION_STYLE.unavailable;
            return (
              <li
                key={m.metric}
                title={m.verdict || `${m.label}: no comparable previous value`}
                data-direction={m.direction}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '8px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: 14,
                }}
              >
                <Icon size={16} strokeWidth={1.5} color={color} style={{ flexShrink: 0 }} />
                <span style={{ color: 'var(--text-secondary)', flex: 1 }}>{m.label}</span>
                <span className="num" style={{ color: 'var(--text-primary)' }}>{fmt(m.latest, m.unit)}</span>
              </li>
            );
          })}
        </ul>

        {/* Current focus goal */}
        {summary.focus_goal && (
          <p style={{ marginTop: 16, fontSize: 14, color: 'var(--text-secondary)' }}>
            Current focus: <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{GOAL_LABELS[summary.focus_goal] || summary.focus_goal}</span>
            {summary.focus_goal_met === true && (
              <span style={{ color: 'var(--good)' }}> — previous goal met</span>
            )}
            {summary.focus_goal_met === false && (
              <span style={{ color: 'var(--warn)' }}> — previous goal still in progress</span>
            )}
          </p>
        )}
      </div>
    </section>
  );
}

export default ProfileProgress;
