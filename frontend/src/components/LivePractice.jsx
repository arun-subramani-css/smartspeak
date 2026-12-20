import React from 'react';
import { Radio, Square, AlertCircle } from 'lucide-react';
import { useLiveSession, fmtClock, liveSocketUrl } from '../live/useLiveSession';
import { LiveStage } from '../live/LiveStage';

/**
 * LivePractice — record a take while SmartSpeak analyzes it as you speak.
 * The camera, socket, audio and recorder plumbing lives in useLiveSession
 * (shared with the practice drills); this component is the Analyze-page UI.
 * Stopping hands the recorded file to the normal upload for the full report.
 */

export { liveSocketUrl };

/** Presentational: one live snapshot. Exported for tests. */
export function LivePanel({ snapshot, phase }) {
  const s = snapshot || {};
  const m = s.metrics || {};
  const fillerSet = new Set((s.filler_times || []).map((t) => Number(t).toFixed(2)));
  const rows = [
    ['Pace now', m.current_wpm != null ? `${Math.round(m.current_wpm)} WPM` : '–', 'Aim for 130–160'],
    ['Filler words', m.fillers ?? '–', null],
    ['Long pauses', m.long_pauses ?? '–', null],
    ['Eye contact', m.eye_contact != null ? `${Math.round(m.eye_contact)}%` : '–', null],
    ['Posture', m.posture != null ? `${Math.round(m.posture)}%` : '–', null],
    ['Head stability', m.head_stability != null ? `${Math.round(m.head_stability)}%` : '–', null],
  ];

  return (
    <div className="live-panel" aria-live="polite">
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
          <span className="score-figure" data-testid="live-score">
            {s.smartspeak_index != null ? Math.round(s.smartspeak_index) : '–'}
          </span>
          <span className="num" style={{ fontSize: 18, color: 'var(--text-muted)' }}>/100</span>
        </div>
        <div style={{ paddingBottom: 6 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>Live score</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            {s.grade ? `${s.grade} so far` : phase === 'live' ? 'Starts once you speak' : 'Estimate while you speak'}
          </div>
        </div>
      </div>

      <dl className="live-metrics">
        {rows.map(([label, value, hint]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
            {hint && <dd className="live-hint">{hint}</dd>}
          </div>
        ))}
      </dl>

      <div>
        <h3 className="metric-title" style={{ fontSize: 14 }}>What you said</h3>
        <p className="live-transcript">
          {(s.transcript_tail || []).length === 0 && <span style={{ color: 'var(--text-muted)' }}>Your words appear here a few seconds after you say them.</span>}
          {(s.transcript_tail || []).map((w, i) => (
            <span
              key={`${w.start}-${i}`}
              style={fillerSet.has(Number(w.start).toFixed(2)) ? { borderBottom: '2px solid var(--warn)' } : undefined}
            >
              {w.word}{' '}
            </span>
          ))}
        </p>
      </div>

      <div>
        <h3 className="metric-title" style={{ fontSize: 14 }}>Latest notes</h3>
        {(s.mistakes || []).length === 0 ? (
          <p style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 4 }}>Nothing flagged yet.</p>
        ) : (
          <ul className="note-list" style={{ marginTop: 4 }}>
            {s.mistakes.slice(0, 5).map((mk, i) => (
              <li key={`${mk.timestamp}-${i}`}>
                <div className="note-row">
                  <span className="timecode">{fmtClock(mk.timestamp)}</span>
                  <span className="dot" style={{ background: mk.severity === 'high' ? 'var(--bad)' : mk.severity === 'medium' ? 'var(--warn)' : 'var(--text-muted)' }} />
                  <span style={{ flex: 1, minWidth: 0 }}>{mk.description}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function LivePractice({ onRecordingReady, onCancel, onCameraUnavailable }) {
  const live = useLiveSession({ onUnavailable: onCameraUnavailable });
  const { phase, error, snapshot } = live;

  const stop = async () => {
    const { file, final } = await live.stop();
    if (!file) {
      live.fail('The camera recording came out empty, so there is nothing to analyze. Close other heavy programs and try again.');
      return;
    }
    // The last live snapshot goes along with the upload so the report can
    // compare the live estimate with the final score.
    if (onRecordingReady) onRecordingReady(file, final || snapshot);
  };

  const cancel = () => {
    live.cancel();
    if (onCancel) onCancel();
  };

  if (phase === 'idle' || phase === 'error') {
    return (
      <div className="panel" style={{ padding: '32px 24px', textAlign: 'center', background: 'var(--bg-surface-hover)' }}>
        <Radio size={24} strokeWidth={1.5} color="var(--text-muted)" style={{ marginBottom: 12 }} />
        <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Live practice</h3>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', maxWidth: 480, margin: '0 auto 16px' }}>
          See your score, pace, fillers, eye contact and posture update while you speak. When you stop,
          the take is analyzed in full like any upload.
        </p>
        {phase === 'error' && (
          <p role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 14, color: 'var(--bad)', marginBottom: 16 }}>
            <AlertCircle size={16} strokeWidth={1.5} /> {error}
          </p>
        )}
        <button type="button" className="btn-primary" onClick={() => live.start()}>
          <Radio size={16} strokeWidth={1.5} />
          <span>Start live practice</span>
        </button>
      </div>
    );
  }

  return (
    <div className="live-layout">
      <div className="live-stage">
        <LiveStage live={live} />
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <button type="button" className="btn-primary" onClick={stop} disabled={phase !== 'live'}>
            <Square size={16} strokeWidth={1.5} />
            <span>Stop and get the full report</span>
          </button>
          <button type="button" className="btn-light" onClick={cancel} disabled={phase === 'finishing'} style={{ height: 40 }}>
            Cancel
          </button>
        </div>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 8 }}>
          Live numbers are an estimate. The full report after you stop is the one to trust.
        </p>
      </div>

      <LivePanel snapshot={snapshot} phase={phase} />
    </div>
  );
}

export default LivePractice;
