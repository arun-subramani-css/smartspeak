import React from 'react';
import { Loader2 } from 'lucide-react';
import { fmtClock } from './useLiveSession';

/**
 * LiveStage — the mirrored camera preview with the recording clock (or a
 * countdown) and the live nudges. `children` render over the video, e.g. a
 * drill's big readout.
 */
export function LiveStage({ live, countdown = null, label = null, children }) {
  const { videoRef, phase, elapsed, snapshot } = live;
  const nudges = snapshot?.nudges || [];
  return (
    <div style={{ position: 'relative', background: '#16181c', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        style={{ width: '100%', display: 'block', transform: 'scaleX(-1)', aspectRatio: '16 / 9', objectFit: 'cover' }}
      />
      <div className="live-badge">
        {phase === 'live' ? (
          <>
            <span className="dot" style={{ background: '#e5484d' }} />
            <span className="num">{countdown != null ? `${fmtClock(Math.max(0, countdown))} left` : fmtClock(elapsed)}</span>
            {label && <span style={{ color: '#a8afb8' }}>{label}</span>}
          </>
        ) : phase === 'finishing' ? (
          <><Loader2 size={14} className="animate-spin" /> Finishing</>
        ) : (
          <><Loader2 size={14} className="animate-spin" /> Preparing live analysis</>
        )}
      </div>
      {children}
      {phase === 'live' && nudges.length > 0 && (
        <div className="live-nudges" role="status">
          {nudges.map((n) => <span key={n.key}>{n.text}</span>)}
        </div>
      )}
    </div>
  );
}

export default LiveStage;
