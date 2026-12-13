import React, { useEffect, useState } from 'react';
import { Info, Loader2 } from 'lucide-react';
import { apiFetch } from '../api/client';

function ChangeCell({ value }) {
  if (value == null) {
    return <span style={{ color: 'var(--text-muted)' }} title="First comparable pair">–</span>;
  }
  if (Math.abs(value) < 0.05) {
    return <span style={{ color: 'var(--text-muted)' }}>steady</span>;
  }
  const up = value > 0;
  return (
    <span style={{ color: up ? 'var(--good)' : 'var(--bad)' }}>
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
    <div className="panel animate-fade-in" data-testid="scoreboard">
      {failed && (
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', padding: 24 }}>
          The scoreboard couldn't be loaded. Check that the SmartSpeak backend is running.
        </p>
      )}

      {!failed && !board && (
        <p style={{ fontSize: 14, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8, padding: 24 }}>
          <Loader2 size={16} strokeWidth={1.5} className="animate-spin" /> Loading scoreboard…
        </p>
      )}

      {board && rows.length === 0 && (
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', padding: '40px 24px' }}>
          No profile qualifies yet — each profile needs at least {board.min_sessions} session{board.min_sessions === 1 ? '' : 's'} with
          reliable visual analysis.
        </p>
      )}

      {rows.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col" style={{ width: 56 }}>Rank</th>
                <th scope="col">Profile</th>
                <th scope="col" style={{ width: '28%' }}>Last-3 avg</th>
                <th scope="col" className="r">Latest</th>
                <th scope="col" className="r">Best</th>
                <th scope="col" className="r">Sessions</th>
                <th scope="col" className="r">Vs previous</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <React.Fragment key={r.profile_id}>
                  <tr>
                    <td className="num" style={{ fontFamily: 'var(--font-mono)', color: r.rank === 1 ? 'var(--accent)' : 'var(--text-muted)' }}>
                      {r.rank}
                    </td>
                    <th scope="row">{r.name}</th>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span className="num" style={{ width: 40, fontWeight: 500, color: 'var(--text-primary)' }}>
                          {r.last3_average ?? '–'}
                        </span>
                        <span aria-hidden="true" style={{ flex: 1, height: 4, borderRadius: 2, background: 'var(--bg-subtle)', overflow: 'hidden' }}>
                          <span style={{
                            display: 'block', height: '100%', borderRadius: 2,
                            width: `${Math.max(0, Math.min(100, Number(r.last3_average) || 0))}%`,
                            background: r.rank === 1 ? 'var(--accent)' : 'var(--text-muted)',
                          }} />
                        </span>
                      </div>
                    </td>
                    <td className="r">{r.latest ?? '–'}</td>
                    <td className="r">{r.best ?? '–'}</td>
                    <td className="r" style={{ color: 'var(--text-secondary)' }}>{r.sessions_counted}</td>
                    <td className="r"><ChangeCell value={r.change_vs_previous} /></td>
                  </tr>
                  {(r.sessions_excluded > 0 || r.pre_fix_sessions > 0) && (
                    <tr>
                      <td style={{ borderTop: 'none', paddingTop: 0 }} />
                      <td colSpan={6} style={{ borderTop: 'none', paddingTop: 0 }}>
                        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-muted)' }}>
                          {r.sessions_excluded > 0 && (
                            <span title="Sessions whose visual analysis couldn't be trusted (face detection failed or too many fallback frames) are left out of every number in this row."
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--warn)' }}>
                              <Info size={14} strokeWidth={1.5} />
                              {r.sessions_excluded} session{r.sessions_excluded === 1 ? '' : 's'} excluded (low reliability)
                            </span>
                          )}
                          {r.pre_fix_sessions > 0 && (
                            <span title="These sessions were analyzed before the head-movement accuracy fix; their scores are slightly less comparable."
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Info size={14} strokeWidth={1.5} />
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
        <p style={{ fontSize: 13, color: 'var(--text-muted)', padding: '12px 24px', borderTop: '1px solid var(--border-subtle)' }}>
          Profiles need at least {board.min_sessions} reliably-analyzed session{board.min_sessions === 1 ? '' : 's'} to rank.
          {' '}{board.profiles_below_minimum > 0
            ? `${board.profiles_below_minimum} profile${board.profiles_below_minimum === 1 ? ' is' : 's are'} still below that threshold. `
            : ''}The Unassigned profile is never ranked.
        </p>
      )}
    </div>
  );
}

export default Scoreboard;
