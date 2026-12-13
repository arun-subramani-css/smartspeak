import React, { useEffect, useState } from 'react';
import { ChevronRight, GitCompare, Search, ChevronLeft } from 'lucide-react';
import { apiFetch } from '../api/client';

function formatWhen(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Difference vs the previous (older) session in the list. */
function TrendDelta({ current, previous }) {
  if (current?.smartspeak_index == null) return null;
  const base = { fontSize: 13, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
  if (previous?.smartspeak_index == null) {
    return <span style={{ ...base, color: 'var(--text-muted)' }}>baseline</span>;
  }
  const delta = current.smartspeak_index - previous.smartspeak_index;
  if (Math.abs(delta) < 0.5) {
    return <span style={{ ...base, color: 'var(--text-muted)' }}>steady</span>;
  }
  const up = delta > 0;
  return (
    <span style={{ ...base, color: up ? 'var(--good)' : 'var(--bad)' }}>
      {up ? '+' : ''}{delta.toFixed(1)} vs prev
    </span>
  );
}

/**
 * RecentReports — profile-scoped list of analyzed sessions.
 * Preserves the pagination fix: profile filtering happens before pagination.
 */
export function RecentReports({
  onOpenSession,
  onCompareSession,
  profileId,
  limit = 8,
  heading = 'Recent Reports',
}) {
  const [sessions, setSessions] = useState(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [filterText, setFilterText] = useState('');

  useEffect(() => {
    // Reset page on profile change
    setPage(0);
  }, [profileId]);

  useEffect(() => {
    if (profileId === null) {
      setSessions(null);
      setTotal(0);
      setFailed(false);
      return undefined;
    }
    let cancelled = false;
    setSessions(null);
    setFailed(false);

    (async () => {
      try {
        const params = new URLSearchParams({
          limit: String(limit),
          skip: String(page * limit),
          completed_only: 'true',
        });
        if (profileId) params.set('profile_id', profileId);
        if (filterText.trim()) params.set('filename', filterText.trim());

        const data = await apiFetch(`/api/v1/sessions/history?${params.toString()}`);
        if (!cancelled) {
          setSessions(data.sessions || []);
          setTotal(data.total || (data.sessions || []).length);
        }
      } catch (e) {
        console.error('Failed to load session history:', e);
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [profileId, limit, page, filterText]);

  if (profileId === null || failed || !sessions || (sessions.length === 0 && !filterText)) return null;

  const totalPages = Math.ceil(total / limit) || 1;

  return (
    <div className="pro-card animate-fade-in">
      <div className="pro-card-header">
        <div>
          <h2 className="section-title">{heading}</h2>
          <p className="section-sub">
            {total > 0 ? `${total} analyzed ${total === 1 ? 'recording' : 'recordings'}` : 'Open a recording to review its feedback'}
          </p>
        </div>

        <label style={{ position: 'relative', display: 'flex', alignItems: 'center', width: 240 }}>
          <span className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0,0,0,0)' }}>Filter by filename</span>
          <Search size={16} strokeWidth={1.5} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)' }} />
          <input
            type="text"
            placeholder="Filter by filename…"
            value={filterText}
            onChange={(e) => {
              setFilterText(e.target.value);
              setPage(0);
            }}
            style={{
              width: '100%', height: 36, padding: '0 12px 0 34px',
              borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)',
              fontSize: 14, background: 'var(--bg-surface)', color: 'var(--text-primary)',
            }}
          />
        </label>
      </div>

      {failed && (
        <p style={{ fontSize: 14, color: 'var(--bad)', padding: 24 }}>
          Could not load session history. Check that the SmartSpeak backend is running.
        </p>
      )}

      {!failed && !sessions && (
        <p style={{ fontSize: 14, color: 'var(--text-muted)', padding: 24 }}>
          Loading completed sessions…
        </p>
      )}

      {!failed && sessions && sessions.length === 0 && (
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', padding: '40px 24px' }}>
          {filterText ? 'No completed sessions match your filter.' : 'No completed sessions for this profile yet. Analyze a video to start its history.'}
        </p>
      )}

      {!failed && sessions && sessions.length > 0 && (
        <ul style={{ listStyle: 'none' }}>
          {sessions.map((s, i) => (
            <li key={s.session_id} className="session-row">
              <button
                type="button"
                className="session-row-main"
                onClick={() => onOpenSession(s.session_id)}
              >
                <span className="num session-score">
                  {s.smartspeak_index != null ? Math.round(s.smartspeak_index) : '–'}
                </span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 15, fontWeight: 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {s.original_filename}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 2, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-muted)' }}>
                    <span className="num">{formatWhen(s.upload_timestamp)}</span>
                    {s.grade && <span style={{ color: 'var(--text-secondary)' }}>{s.grade}</span>}
                  </span>
                </span>
                <TrendDelta current={s} previous={sessions[i + 1]} />
                <ChevronRight size={16} strokeWidth={1.5} color="var(--text-muted)" style={{ flexShrink: 0 }} />
              </button>

              {onCompareSession && sessions[i + 1] && (
                <button
                  type="button"
                  className="btn-light"
                  onClick={() => onCompareSession(s.session_id, sessions[i + 1].session_id)}
                  title={`Compare with previous session (${sessions[i + 1].original_filename})`}
                  aria-label={`Compare this session with ${sessions[i + 1].original_filename}`}
                  style={{ width: 36, padding: 0, flexShrink: 0 }}
                >
                  <GitCompare size={16} strokeWidth={1.5} color="var(--text-muted)" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Pagination controls */}
      {total > limit && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 24px', borderTop: '1px solid var(--border-subtle)' }}>
          <div className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Page {page + 1} of {totalPages} ({total} sessions)
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-light" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              <ChevronLeft size={16} strokeWidth={1.5} />
              <span>Previous</span>
            </button>
            <button type="button" className="btn-light" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>
              <span>Next</span>
              <ChevronRight size={16} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default RecentReports;
