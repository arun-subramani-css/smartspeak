import React from 'react';
import { fmtClock } from '../../live/useLiveSession';

/**
 * DrillReadout — the one number that matters for the running drill, big,
 * beside the camera. Everything comes from snapshot.drill (backend
 * app/services/drills.py); nothing is computed here.
 */

function Big({ value, unit, label }) {
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
        <span className="score-figure" data-testid="drill-figure">{value}</span>
        {unit && <span className="num" style={{ fontSize: 18, color: 'var(--text-muted)' }}>{unit}</span>}
      </div>
      <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>{label}</div>
    </div>
  );
}

function Row({ label, value, tone }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '8px 0', borderTop: '1px solid var(--border-subtle)', fontSize: 14 }}>
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span className="num" style={{ color: tone || 'var(--text-primary)', fontWeight: 500 }}>{value}</span>
    </div>
  );
}

export function DrillReadout({ drillId, progress }) {
  const p = progress || {};

  if (drillId === 'no_filler') {
    const last = (p.filler_words || []).at(-1);
    return (
      <div className="drill-readout">
        <Big value={Math.floor(p.clean_seconds ?? 0)} unit="s" label="Clean so far" />
        <div>
          <Row label="Fillers" value={p.fillers ?? 0} tone={p.fillers ? 'var(--bad)' : 'var(--good)'} />
          <Row label="Words" value={p.words ?? 0} />
          {last && <Row label="Last filler" value={`“${last.word}” at ${fmtClock(last.timestamp)}`} tone="var(--bad)" />}
        </div>
      </div>
    );
  }

  if (drillId === 'pace_ladder') {
    const stages = p.stages || [130, 145, 160].map((target) => ({ target }));
    const cur = p.current_stage ?? 0;
    return (
      <div className="drill-readout">
        <Big value={p.current_wpm != null ? Math.round(p.current_wpm) : '–'} unit="WPM" label={`Aim for ${p.target ?? stages[cur].target} WPM`} />
        <ol className="ladder">
          {stages.map((s, i) => (
            <li key={s.target} className={`ladder-step${i === cur ? ' is-current' : ''}`}>
              <span className="num">{s.target} WPM</span>
              <span className="num" style={{ color: s.wpm == null ? 'var(--text-muted)' : s.in_band ? 'var(--good)' : 'var(--warn)' }}>
                {s.wpm == null ? (i < cur ? '–' : i === cur ? 'now' : 'next') : `${Math.round(s.wpm)}`}
              </span>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  if (drillId === 'eye_hold') {
    return (
      <div className="drill-readout">
        <Big value={Math.floor(p.current_hold ?? 0)} unit="s" label="Holding the camera's gaze" />
        <div>
          <Row label="Longest hold" value={`${Math.floor(p.longest_hold ?? 0)}s`} tone={(p.longest_hold ?? 0) >= 10 ? 'var(--good)' : undefined} />
          <Row label="Eye contact" value={`${Math.round(p.eye_contact ?? 0)}%`} tone={(p.eye_contact ?? 0) >= 80 ? 'var(--good)' : undefined} />
        </div>
      </div>
    );
  }

  return (
    <div className="drill-readout">
      <Big value={p.live_index != null ? Math.round(p.live_index) : '–'} unit="/100" label="Live score" />
      <div>
        <Row label="Spoken" value={`${Math.floor(p.spoke_seconds ?? 0)}s`} tone={(p.spoke_seconds ?? 0) >= 60 ? 'var(--good)' : undefined} />
        <Row label="Fillers" value={p.fillers ?? 0} />
        <Row label="Pace" value={p.wpm != null ? `${Math.round(p.wpm)} WPM` : '–'} />
      </div>
    </div>
  );
}

export default DrillReadout;
