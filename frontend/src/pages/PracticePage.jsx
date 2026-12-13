import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useProfiles } from '../ProfileContext';
import { fmtClock } from '../live/useLiveSession';
import { DrillRunner, localDate } from '../components/drills/DrillRunner';

/**
 * PracticePage — /practice: short, single-skill drills scored live.
 * Lists the drills with the active profile's best and attempts, the daily
 * streak and recent results; picking one opens the DrillRunner.
 */
export function PracticePage() {
  const { activeProfileId, activeProfile } = useProfiles();
  const [drills, setDrills] = useState(null);
  const [summary, setSummary] = useState(null);
  const [active, setActive] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/v1/drills').then((d) => setDrills(d.drills)).catch((e) => setError(e.message));
  }, []);

  const loadSummary = useCallback(() => {
    if (!activeProfileId) { setSummary(null); return; }
    apiFetch(`/api/v1/drills/summary?profile_id=${encodeURIComponent(activeProfileId)}&today=${localDate()}`)
      .then(setSummary)
      .catch(() => setSummary(null));
  }, [activeProfileId]);

  useEffect(() => { loadSummary(); }, [loadSummary]);

  if (active) {
    return (
      <DrillRunner
        key={active.id}
        drill={active}
        profileId={activeProfileId}
        onExit={() => { setActive(null); loadSummary(); }}
        onSaved={loadSummary}
      />
    );
  }

  const byId = Object.fromEntries((drills || []).map((d) => [d.id, d]));
  const passes = summary ? Object.values(summary.drills || {}).reduce((n, d) => n + (d.passes || 0), 0) : null;

  return (
    <div className="animate-fade-in">
      <div className="page-head">
        <div>
          <h1 className="page-title">Practice drills</h1>
          <p className="page-sub">
            Short exercises that train one skill at a time, scored live while you speak.
            {activeProfile ? ` Results are saved to ${activeProfile.name}.` : ' Select a profile to save results.'}
          </p>
        </div>
      </div>

      <div className="stat-row" style={{ marginBottom: 32 }}>
        <div className="stat">
          <div className="stat-label">Streak</div>
          <div className="stat-value">{summary ? summary.streak_days : '–'}<span style={{ fontSize: 15, color: 'var(--text-muted)' }}> days</span></div>
          <div className="stat-meta">Days in a row with a drill</div>
        </div>
        <div className="stat">
          <div className="stat-label">Today</div>
          <div className="stat-value">{summary ? summary.today_count : '–'}</div>
          <div className="stat-meta">Drills done today</div>
        </div>
        <div className="stat">
          <div className="stat-label">Attempts</div>
          <div className="stat-value">{summary ? summary.total_attempts : '–'}</div>
          <div className="stat-meta">All drills, all time</div>
        </div>
        <div className="stat">
          <div className="stat-label">Passed</div>
          <div className="stat-value">{passes ?? '–'}</div>
          <div className="stat-meta">Attempts that met the goal</div>
        </div>
      </div>

      {error && <p role="alert" style={{ color: 'var(--bad)', fontSize: 14, marginBottom: 16 }}>Couldn't load drills: {error}</p>}

      <section className="panel" aria-labelledby="drills-heading" style={{ marginBottom: 24 }}>
        <div className="pro-card-header">
          <div>
            <h2 id="drills-heading" className="section-title">Drills</h2>
            <p className="section-sub">Each one stops by itself when the time is up.</p>
          </div>
        </div>
        <ul style={{ listStyle: 'none' }}>
          {(drills || []).map((d) => {
            const mine = summary?.drills?.[d.id];
            return (
              <li key={d.id} className="drill-row">
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ fontSize: 15, fontWeight: 500 }}>{d.title}</h3>
                  <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 2 }}>{d.summary}</p>
                </div>
                <span className="num drill-meta">{fmtClock(d.duration)}</span>
                <span className="num drill-meta" title="Personal best">
                  {mine?.best != null ? `Best ${mine.best}` : 'Not tried'}
                </span>
                <button type="button" className="btn-light" onClick={() => setActive(d)} aria-label={`Start ${d.title}`}>
                  Start <ChevronRight size={16} strokeWidth={1.5} color="var(--text-muted)" />
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {summary?.recent?.length > 0 && (
        <section className="panel" aria-labelledby="recent-drills-heading">
          <div className="pro-card-header">
            <h2 id="recent-drills-heading" className="section-title">Recent results</h2>
          </div>
          <ul style={{ listStyle: 'none' }}>
            {summary.recent.map((r) => (
              <li key={r.result_id} className="drill-row drill-row-result">
                <span className="num session-score">{r.score}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 500 }}>{byId[r.drill_id]?.title || r.drill_id}</div>
                  <div style={{ display: 'flex', gap: 12, fontSize: 13, color: 'var(--text-muted)', minWidth: 0 }}>
                    <span className="num" style={{ flexShrink: 0 }}>{r.local_date}</span>
                    {r.question && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.question}</span>}
                  </div>
                </div>
                <span style={{ fontSize: 13, color: r.passed ? 'var(--good)' : 'var(--text-muted)' }}>{r.passed ? 'Passed' : 'Not yet'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export default PracticePage;
