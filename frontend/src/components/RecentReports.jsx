import React, { useEffect, useState } from 'react';
import { History, ChevronRight, TrendingUp, TrendingDown, Minus, GitCompare, Search, ChevronLeft } from 'lucide-react';
import { apiFetch } from '../api/client';

const GRADE_COLORS = {
  Executive: '#079669',
  Polished: '#2878e7',
  Competent: '#0d8878',
  'Needs Practice': '#e8780b',
};

function scoreColor(v) {
  if (v == null) return '#8492a6';
  if (v >= 70) return '#079669';
  if (v >= 40) return '#e8780b';
  return '#dc2626';
}

/** Difference vs the previous (older) session in the list. */
function TrendDelta({ current, previous }) {
  if (current?.smartspeak_index == null) return null;
  if (previous?.smartspeak_index == null) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.72rem', color: '#8492a6' }}>
        <Minus size={12} /> baseline
      </span>
    );
  }
  const delta = current.smartspeak_index - previous.smartspeak_index;
  if (Math.abs(delta) < 0.5) {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.72rem', color: '#8492a6' }}>
        <Minus size={12} /> steady
      </span>
    );
  }
  const up = delta > 0;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 3,
        fontSize: '0.72rem',
        fontWeight: 700,
        color: up ? '#079669' : '#dc2626',
      }}
    >
      {up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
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
    <div className="pro-card animate-fade-in" style={{ marginTop: 24 }}>
      <div className="pro-card-header" style={{ padding: '22px 28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: '8px',
              background: 'var(--accent-light)',
              color: 'var(--accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <History size={18} />
          </div>
          <div>
            <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
              {heading}
            </h2>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>
              {total > 0 ? `${total} analyzed ${total === 1 ? 'recording' : 'recordings'} found` : 'Click a recording to review detailed feedback'}
            </p>
          </div>
        </div>

        {/* Search filter input */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 220 }}>
          <div
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              width: '100%',
            }}
          >
            <Search size={14} style={{ position: 'absolute', left: 10, color: 'var(--text-muted)' }} />
            <input
              type="text"
              placeholder="Filter by filename…"
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
                setPage(0);
              }}
              style={{
                width: '100%',
                padding: '6px 10px 6px 30px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                fontSize: '0.82rem',
                background: '#ffffff',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        </div>
      </div>

      <div className="pro-card-body" style={{ padding: '24px 28px' }}>
        {failed && (
          <p style={{ fontSize: '0.85rem', color: 'var(--red)', margin: 0 }}>
            Could not load session history. Please verify the backend is running.
          </p>
        )}

        {!failed && !sessions && (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>
            Loading completed sessions…
          </p>
        )}

        {!failed && sessions && sessions.length === 0 && (
          <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-muted)' }}>
            <p style={{ fontSize: '0.9rem', margin: 0 }}>
              {filterText ? 'No completed sessions match your filter.' : 'No completed sessions found for this profile yet.'}
            </p>
          </div>
        )}

        {!failed && sessions && sessions.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {sessions.map((s, i) => (
              <div
                key={s.session_id}
                style={{
                  display: 'flex',
                  alignItems: 'stretch',
                  gap: 8,
                  width: '100%',
                }}
              >
                <button
                  type="button"
                  onClick={() => onOpenSession(s.session_id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 16,
                    width: '100%',
                    padding: '14px 18px',
                    textAlign: 'left',
                    background: '#ffffff',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-lg)',
                    cursor: 'pointer',
                    boxShadow: 'var(--shadow-card)',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = 'var(--accent-border)';
                    e.currentTarget.style.boxShadow = 'var(--shadow-card-hover)';
                    e.currentTarget.style.transform = 'translateY(-1px)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'var(--border-subtle)';
                    e.currentTarget.style.boxShadow = 'var(--shadow-card)';
                    e.currentTarget.style.transform = 'none';
                  }}
                >
                  {/* Score circle */}
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: '50%',
                      flexShrink: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: `2px solid ${scoreColor(s.smartspeak_index)}`,
                      background: `${scoreColor(s.smartspeak_index)}12`,
                    }}
                  >
                    <strong style={{ fontSize: '1rem', lineHeight: 1, color: scoreColor(s.smartspeak_index) }}>
                      {s.smartspeak_index != null ? Math.round(s.smartspeak_index) : '–'}
                    </strong>
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '0.95rem',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {s.original_filename}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {new Date(s.upload_timestamp).toLocaleString()}
                      </span>
                      {s.grade && (
                        <span
                          className="badge-pill"
                          style={{
                            fontSize: '0.7rem',
                            padding: '2px 8px',
                            background: `${GRADE_COLORS[s.grade] || '#8492a6'}15`,
                            color: GRADE_COLORS[s.grade] || '#8492a6',
                            border: `1px solid ${GRADE_COLORS[s.grade] || '#8492a6'}40`,
                          }}
                        >
                          {s.grade}
                        </span>
                      )}
                      <TrendDelta current={s} previous={sessions[i + 1]} />
                    </div>
                  </div>

                  <div
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      background: 'var(--bg-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--accent)',
                      flexShrink: 0,
                    }}
                  >
                    <ChevronRight size={18} />
                  </div>
                </button>

                {onCompareSession && sessions[i + 1] && (
                  <button
                    type="button"
                    onClick={() => onCompareSession(s.session_id, sessions[i + 1].session_id)}
                    title={`Compare with previous session (${sessions[i + 1].original_filename})`}
                    aria-label={`Compare this session with ${sessions[i + 1].original_filename}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: '#ffffff',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-lg)',
                      cursor: 'pointer',
                      padding: '0 14px',
                      color: 'var(--text-muted)',
                      transition: 'all 0.15s ease',
                      flexShrink: 0,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.color = 'var(--accent)';
                      e.currentTarget.style.borderColor = 'var(--accent-border)';
                      e.currentTarget.style.background = 'var(--accent-light)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.color = 'var(--text-muted)';
                      e.currentTarget.style.borderColor = 'var(--border-subtle)';
                      e.currentTarget.style.background = '#ffffff';
                    }}
                  >
                    <GitCompare size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Pagination controls */}
        {total > limit && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 20,
              paddingTop: 16,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Page {page + 1} of {totalPages} ({total} sessions)
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn-light"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                style={{
                  opacity: page === 0 ? 0.5 : 1,
                  cursor: page === 0 ? 'not-allowed' : 'pointer',
                  padding: '6px 12px',
                }}
              >
                <ChevronLeft size={14} />
                <span>Previous</span>
              </button>

              <button
                type="button"
                className="btn-light"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                style={{
                  opacity: page + 1 >= totalPages ? 0.5 : 1,
                  cursor: page + 1 >= totalPages ? 'not-allowed' : 'pointer',
                  padding: '6px 12px',
                }}
              >
                <span>Next</span>
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default RecentReports;

