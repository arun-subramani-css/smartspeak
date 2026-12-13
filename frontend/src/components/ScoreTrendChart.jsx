import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../api/client';

const METRICS = [
  // The score leads in the accent; supporting metrics sit in neutral steps.
  { key: 'smartspeak_index', label: 'SmartSpeak score', color: 'var(--accent)', width: 2.25 },
  { key: 'eye_contact_rate', label: 'Eye contact', color: 'var(--text-secondary)', width: 1.5 },
  { key: 'posture_score', label: 'Posture', color: '#9aa1aa', width: 1.5 },
];

const GOAL_LABELS = {
  wpm: 'Pace', fillers: 'Fillers', pauses: 'Pauses', repetitions: 'Repeats',
  eye_contact: 'Eye contact', posture: 'Posture', gestures: 'Gestures', head_movement: 'Head',
};

/**
 * ScoreTrendChart — progress-over-time line chart of the most recent
 * completed sessions. Pure SVG, no chart library. Renders only when
 * there are at least 2 completed sessions to compare.
 *
 * profileId scopes the trend to the active person profile: switching
 * profiles clears the current series immediately (no stale flash) and
 * refetches. null = no active profile (hidden); omitted = legacy unscoped.
 */
export function ScoreTrendChart({ profileId }) {
  const [sessions, setSessions] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());

  useEffect(() => {
    if (profileId === null) {
      setSessions(null);
      return undefined;
    }
    let cancelled = false;
    // Drop the previous profile's series while the new one loads.
    setSessions(null);
    (async () => {
      try {
        const params = new URLSearchParams({ limit: '12', completed_only: 'true' });
        if (profileId) params.set('profile_id', profileId);
        const data = await apiFetch(`/api/v1/sessions/history?${params.toString()}`);
        if (!cancelled) setSessions((data.sessions || []).slice().reverse()); // oldest → newest
      } catch {
        if (!cancelled) setSessions([]); // hide silently when unreachable
      }
    })();
    return () => { cancelled = true; };
  }, [profileId]);

  const series = useMemo(() => {
    if (!sessions) return null;
    const w = 640, h = 200, padX = 38, padY = 24;
    const n = sessions.length;
    const x = (i) => (n === 1 ? w / 2 : padX + (i * (w - padX * 2)) / (n - 1));
    const y = (v) => h - padY - (Math.max(0, Math.min(100, v)) / 100) * (h - padY * 2);
    return {
      w, h, x, y,
      dates: sessions.map((s) => new Date(s.upload_timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })),
      lines: METRICS.filter((m) => !hidden.has(m.key)).map((m) => ({
        ...m,
        points: sessions.map((s, i) => ({ i, v: s[m.key] })).filter((p) => p.v != null),
      })),
      dots: sessions.map((s, i) => ({ i, v: s.smartspeak_index })),
      sessionIds: sessions.map((s) => s.session_id),
      filenames: sessions.map((s) => s.original_filename),
    };
  }, [sessions, hidden]);

  if (!sessions || sessions.length < 2) return null;

  const toggle = (key) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  return (
    <section className="panel animate-fade-in" aria-labelledby="trend-heading">
      <div className="pro-card-header">
        <div>
          <h2 id="trend-heading" className="section-title">Progress over time</h2>
          <p className="section-sub">Last {sessions.length} sessions, oldest to newest</p>
        </div>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {METRICS.map((m) => {
            const off = hidden.has(m.key);
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => toggle(m.key)}
                aria-pressed={!off}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  border: 'none', background: 'transparent',
                  color: off ? 'var(--text-muted)' : 'var(--text-secondary)',
                  textDecoration: off ? 'line-through' : 'none',
                  borderRadius: 6, height: 28, padding: '0 8px',
                  fontSize: 13, fontWeight: 400, cursor: 'pointer',
                }}
              >
                <span style={{ width: 12, height: 2, borderRadius: 1, background: off ? '#cfd4da' : m.color }} />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="pro-card-body" style={{ paddingTop: 16 }}>
        {series && (
          <svg viewBox={`0 0 ${series.w} ${series.h}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img"
            aria-label="Line chart of your scores across recent sessions">
            {/* horizontal gridlines */}
            {[0, 25, 50, 75, 100].map((g) => (
              <g key={g}>
                <line x1={series.x(0) - 20} x2={series.w - 8} y1={series.y(g)} y2={series.y(g)}
                  stroke="var(--border-subtle)" strokeWidth="1" strokeDasharray={g === 0 ? undefined : '3 5'} />
                <text x={series.x(0) - 26} y={series.y(g) + 4} textAnchor="end" fontSize="11" fontFamily="IBM Plex Mono, monospace" fill="var(--text-muted)">{g}</text>
              </g>
            ))}

            {/* lines */}
            {series.lines.map((line) => {
              if (line.points.length === 0) return null;
              const d = line.points.map((p, j) => `${j === 0 ? 'M' : 'L'} ${series.x(p.i)} ${series.y(p.v)}`).join(' ');
              return (
                <g key={line.key}>
                  <path d={d} fill="none" stroke={line.color} strokeWidth={line.width}
                    strokeLinecap="round" strokeLinejoin="round" />
                  {line.points.map((p) => (
                    <circle key={`${line.key}-${p.i}`} cx={series.x(p.i)} cy={series.y(p.v)} r="3.5"
                      fill="var(--bg-surface)" stroke={line.color} strokeWidth="2">
                      <title>{`${line.label}: ${Math.round(p.v)} — ${series.filenames[p.i] || ''} (${series.dates[p.i]})`}</title>
                    </circle>
                  ))}
                </g>
              );
            })}

            {/* x labels */}
            {series.dates.map((d, i) => (
              <text key={i} x={series.x(i)} y={series.h - 6} textAnchor="middle" fontSize="11" fill="var(--text-muted)">
                {series.dates.length > 8 && i % 2 === 1 ? '' : d}
              </text>
            ))}

            {/* Focus-goal markers: what each session set out to work on */}
            {sessions.map((s, i) => {
              const goal = s.focus_goal;
              if (!goal || hidden.has('smartspeak_index')) return null;
              const y = series.y(s.smartspeak_index ?? 0);
              return (
                <g key={`goal-${i}`}>
                  <circle cx={series.x(i)} cy={y} r="8" fill="none" stroke="var(--warn)" strokeWidth="1.25" strokeDasharray="2 3">
                    <title>{`Focus goal: ${GOAL_LABELS[goal] || goal} — ${series.filenames[i] || ''} (${series.dates[i]})`}</title>
                  </circle>
                </g>
              );
            })}
          </svg>
        )}

        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 12, marginBottom: 0 }}>
          Hover a point for the session. Dashed rings mark the focus goal each session set.
        </p>
      </div>
    </section>
  );
}

export default ScoreTrendChart;
