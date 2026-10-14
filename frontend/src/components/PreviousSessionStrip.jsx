import React, { useEffect, useState } from 'react';
import { GitCompare, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useProfiles } from '../ProfileContext';

/** Metrics surfaced in the compact report strip (the compare endpoint
 *  still returns its full delta set; the full view stays one click away). */
const HIGHLIGHT = new Set([
  'smartspeak_index', 'wpm', 'filler_ratio', 'repetition_count',
  'long_pause_count', 'eye_contact', 'posture', 'gesture_active',
  'head_movement', 'confidence',
]);

const DIRECTION_STYLE = {
  improved: { color: '#059669', Icon: TrendingUp },
  regressed: { color: '#dc2626', Icon: TrendingDown },
  same: { color: '#64748b', Icon: Minus },
};

function fmtValue(v, unit) {
  if (v == null) return '–';
  const num = Math.abs(v % 1) < 0.05 ? v.toFixed(0) : v.toFixed(1);
  return `${num}${unit || ''}`;
}

/**
 * PreviousSessionStrip — the "vs your previous session" strip on the
 * report page (Part 2). Finds the opened session's predecessor in the
 * active profile's own history and renders the existing profile-scoped
 * /sessions/compare deltas inline — same semantics as the full compare
 * view, no new backend surface, and cross-profile data can never appear
 * (the compare endpoint refuses mixed profiles anyway).
 *
 * Renders nothing when there is no previous session in this profile, no
 * active profile, or either request fails. Isolated StatusTracker tests
 * render without a ProfileProvider, so this stays hidden there.
 */
export function PreviousSessionStrip({ sessionId }) {
  const ctx = useProfiles();
  const profileId = ctx?.activeProfileId || null;
  const [comparison, setComparison] = useState(null); // { previousFilename, deltas, ... }

  useEffect(() => {
    if (!profileId || !sessionId) {
      setComparison(null);
      return undefined;
    }
    let cancelled = false;
    setComparison(null);
    (async () => {
      try {
        const params = new URLSearchParams({
          limit: '25', completed_only: 'true', profile_id: profileId,
        });
        const history = await apiFetch(`/api/v1/sessions/history?${params.toString()}`);
        const list = history.sessions || [];
        const idx = list.findIndex((s) => s.session_id === sessionId);
        if (idx < 0 || idx + 1 >= list.length) return; // no predecessor
        const previous = list[idx + 1];
        const compare = await apiFetch(
          `/api/v1/sessions/compare?older=${encodeURIComponent(previous.session_id)}&newer=${encodeURIComponent(sessionId)}`
        );
        if (!cancelled) {
          setComparison({ previousFilename: previous.original_filename, ...compare });
        }
      } catch {
        /* strip stays hidden on any failure — never breaks the report */
      }
    })();
    return () => { cancelled = true; };
  }, [profileId, sessionId]);

  if (!comparison) return null;

  const { previousFilename, deltas = [], score_delta: scoreDelta, score_direction: scoreDirection } = comparison;
  const chips = deltas.filter((d) => HIGHLIGHT.has(d.metric));

  return (
    <div
      data-testid="vs-previous-strip"
      className="no-print"
      style={{
        background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-md)', padding: '10px 14px', marginBottom: 16,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
          <GitCompare size={14} color="var(--accent)" />
          vs your previous session{previousFilename ? ` (${previousFilename})` : ''}
        </span>

        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          fontSize: '0.8rem', fontWeight: 800,
          color: scoreDirection === 'improved' ? '#059669' : scoreDirection === 'regressed' ? '#dc2626' : 'var(--text-muted)',
        }}>
          {scoreDirection === 'improved' ? <TrendingUp size={14} /> : scoreDirection === 'regressed' ? <TrendingDown size={14} /> : <Minus size={14} />}
          SmartSpeak {scoreDelta > 0 ? '+' : ''}{Number(scoreDelta ?? 0).toFixed(1)}
        </span>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
          {chips.map((d) => {
            const meta = DIRECTION_STYLE[d.direction] || DIRECTION_STYLE.same;
            const Icon = meta.Icon;
            return (
              <span
                key={d.metric}
                title={d.verdict}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  border: `1px solid ${meta.color}44`, background: `${meta.color}10`,
                  borderRadius: 999, padding: '2px 9px',
                  fontSize: '0.7rem', fontWeight: 700, color: meta.color,
                }}
              >
                <Icon size={11} />
                <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{d.label}</span>
                {fmtValue(d.newer, d.unit)}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default PreviousSessionStrip;
