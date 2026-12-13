import React, { useEffect, useState } from 'react';
import { Info, Loader2, Trophy, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { apiFetch } from '../api/client';

function scoreColor(v) {
  if (v == null) return '#64748b';
  if (v >= 70) return '#10b981';
  if (v >= 40) return '#f59e0b';
  return '#ef4444';
}

function ChangeCell({ value }) {
  if (value == null) {
    return <span style={{ color: 'var(--text-muted)' }} title="First comparable pair">–</span>;
  }
  if (Math.abs(value) < 0.05) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--text-muted)', fontSize: '0.78rem' }}>
        <Minus size={12} /> steady
      </span>
    );
  }
  const up = value > 0;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 3,
      fontSize: '0.78rem', fontWeight: 700, color: up ? '#059669' : '#dc2626',
    }}>
      {up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
      {up ? '+' : ''}{value.toFixed(1)}
    </span>
  );
}

/**
 * Scoreboard — ranked cross-profile view (Part 3), backed by
 * GET /api/v1/scoreboard. One row per eligible profile: rank, name,
 * sessions counted, latest / best / last-3-average SmartSpeak Index and
 * change vs previous, plus a visible note when sessions were excluded by
 * the visual-reliability rule and when counted scores predate the
 * head-movement pipeline fix.
 *
 * Only aggregates and profile names — the endpoint exposes no session-level
 * data. Profiles need at least 1 reliably-analyzed session to rank
 * Unassigned is never listed and deleted profiles disappear.
 */
export function Scoreboard() {
  const [board, setBoard] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBoard(null);
    setFailed(false);
    (async () => {
      try {
        const data = await apiFetch('/api/v1/scoreboard');
        if (!cancelled) setBoard(data);
      } catch (e) {
        console.error('Failed to load scoreboard:', e);
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const rows = board?.rows || [];

  return (
    <div className="pro-card animate-fade-in" style={{ marginTop: 24 }} data-testid="scoreboard">
      <div className="pro-card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Trophy size={17} color="var(--accent)" />
          <h3 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
            Scoreboard
          </h3>
        </div>          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            ranked by the average score of each profile's last 3 reliable sessions
          </span>
      </div>

      <div className="pro-card-body" style={{ paddingTop: 16 }}>
        {failed && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
            The scoreboard couldn't be loaded. Check that the backend is running.
          </p>
        )}

        {!failed && !board && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
            <Loader2 size={15} className="animate-spin" color="var(--accent)" /> Loading scoreboard…
          </p>
        )}

        {board && rows.length === 0 && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
            No profile qualifies yet — each profile needs at least {board.min_sessions} session{board.min_sessions === 1 ? '' : 's'} with
            reliable visual analysis. Keep recording and practicing!
          </p>
        )}

        {rows.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--text-muted)', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <th style={{ padding: '6px 8px', width: 36 }}>#</th>
                  <th style={{ padding: '6px 8px' }}>Profile</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>Sessions</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>Latest</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>Best</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>Last-3 avg</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right' }}>Vs previous</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <React.Fragment key={r.profile_id}>
                    <tr style={{ borderTop: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '9px 8px', fontWeight: 800, color: r.rank === 1 ? '#d97706' : 'var(--text-secondary)' }}>
                        {r.rank}
                      </td>
                      <td style={{ padding: '9px 8px', fontWeight: 700, color: 'var(--text-primary)' }}>{r.name}</td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', color: 'var(--text-secondary)' }}>{r.sessions_counted}</td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 800, color: scoreColor(r.latest) }}>
                        {r.latest ?? '–'}
                      </td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 700, color: scoreColor(r.best) }}>
                        {r.best ?? '–'}
                      </td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {r.last3_average ?? '–'}
                      </td>
                      <td style={{ padding: '9px 8px', textAlign: 'right' }}>
                        <ChangeCell value={r.change_vs_previous} />
                      </td>
                    </tr>
                    {(r.sessions_excluded > 0 || r.pre_fix_sessions > 0) && (
                      <tr style={{ borderTop: 'none' }}>
                        <td />
                        <td colSpan={6} style={{ padding: '0 8px 9px' }}>
                          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            {r.sessions_excluded > 0 && (
                              <span title="Sessions whose visual analysis couldn't be trusted (face detection failed or too many fallback frames) are left out of every number in this row."
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#b45309' }}>
                                <Info size={11} />
                                {r.sessions_excluded} session{r.sessions_excluded === 1 ? '' : 's'} excluded (low reliability)
                              </span>
                            )}
                            {r.pre_fix_sessions > 0 && (
                              <span title="These sessions were analyzed before the head-movement accuracy fix; their scores are slightly less comparable."
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                <Info size={11} />
                                {r.pre_fix_sessions} score{r.pre_fix_sessions === 1 ? '' : 's'} from before the head-movement fix
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {board && rows.length > 0 && (
          <p style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 12, marginBottom: 0 }}>
            Profiles need at least {board.min_sessions} reliably-analyzed session{board.min_sessions === 1 ? '' : 's'} to rank.
            {' '}{board.profiles_below_minimum > 0
              ? `${board.profiles_below_minimum} profile${board.profiles_below_minimum === 1 ? ' is' : 's are'} still below that threshold. `
              : ''}The Unassigned profile is never ranked.
          </p>
        )}
      </div>
    </div>
  );
}

export default Scoreboard;
