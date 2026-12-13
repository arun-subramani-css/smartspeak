import React, { useEffect, useState } from 'react';
import { TrendingDown, TrendingUp, Minus } from 'lucide-react';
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
  improved: { color: 'var(--good)', Icon: TrendingUp },
  regressed: { color: 'var(--bad)', Icon: TrendingDown },
  same: { color: 'var(--text-secondary)', Icon: Minus },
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
        display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
        padding: '12px 0', marginBottom: 16,
        borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)',
        fontSize: 14,
      }}
    >
      <span style={{ color: 'var(--text-secondary)', minWidth: 0 }}>
        vs your previous session{previousFilename ? ` (${previousFilename})` : ''}
      </span>

      <span className="num" style={{
        fontWeight: 500,
        color: scoreDirection === 'improved' ? 'var(--good)' : scoreDirection === 'regressed' ? 'var(--bad)' : 'var(--text-muted)',
      }}>
        SmartSpeak {scoreDelta > 0 ? '+' : ''}{Number(scoreDelta ?? 0).toFixed(1)}
      </span>

      {chips.map((d) => {
        const meta = DIRECTION_STYLE[d.direction] || DIRECTION_STYLE.same;
        const Icon = meta.Icon;
        return (
          <span
            key={d.metric}
            title={d.verdict}
            className="num"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--text-secondary)' }}
          >
            <Icon size={14} strokeWidth={1.5} color={meta.color} />
            <span>{d.label}</span>
            <span style={{ color: 'var(--text-primary)' }}>{fmtValue(d.newer, d.unit)}</span>
          </span>
        );
      })}
    </div>
  );
}

export default PreviousSessionStrip;
