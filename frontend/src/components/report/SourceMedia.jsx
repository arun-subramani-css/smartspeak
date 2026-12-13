import React, { useState } from 'react';
import { X } from 'lucide-react';

/**
 * SourceMedia — the extracted audio track, frame count and frame previews
 * with an enlarge-on-click lightbox. Hidden once retention removed the
 * media (the report and analytics stay).
 */
export function SourceMedia({ sessionId, statusData }) {
  const [showAllFrames, setShowAllFrames] = useState(false);
  const [selectedFrameSrc, setSelectedFrameSrc] = useState(null);

  const mediaDeleted = Boolean(statusData?.media_deleted);
  const hasAudio = Boolean(statusData?.audio_path);
  const totalFrames = statusData?.frame_count || 0;
  const displayedCount = showAllFrames ? totalFrames : Math.min(totalFrames, 12);
  const frameList = totalFrames > 0 && !mediaDeleted
    ? Array.from({ length: displayedCount }, (_, i) => {
      const frameNum = String(i + 1).padStart(4, '0');
      return `/data/processed/${sessionId}/frames/frame_${frameNum}.jpg`;
    })
    : [];

  return (
    <>
                {/* Lightbox Modal for Enlarged Frame */}
                {selectedFrameSrc && (
                  <div
                    onClick={() => setSelectedFrameSrc(null)}
                    style={{
                      position: 'fixed',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      backgroundColor: 'rgba(15, 23, 42, 0.88)',
                      backdropFilter: 'blur(4px)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 9999,
                      padding: '24px',
                      cursor: 'pointer'
                    }}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        position: 'relative',
                        maxWidth: '92vw',
                        maxHeight: '88vh',
                        background: '#000000',
                        borderRadius: '12px',
                        overflow: 'hidden',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)',
                        border: '1px solid #16181c'
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedFrameSrc(null)}
                        style={{
                          position: 'absolute',
                          top: '10px',
                          right: '10px',
                          background: 'rgba(15, 23, 42, 0.8)',
                          color: 'var(--bg-surface)',
                          border: '1px solid rgba(255, 255, 255, 0.2)',
                          borderRadius: '50%',
                          width: '32px',
                          height: '32px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '18px',
                          cursor: 'pointer',
                          lineHeight: 1,
                          zIndex: 10
                        }}
                      >
                        <X size={16} strokeWidth={1.5} />
                      </button>
                      <img
                        src={selectedFrameSrc}
                        alt="Enlarged preview"
                        style={{
                          display: 'block',
                          maxWidth: '90vw',
                          maxHeight: '82vh',
                          objectFit: 'contain'
                        }}
                      />
                    </div>
                  </div>
                )}
                {(hasAudio || !mediaDeleted) && (
                  <section aria-labelledby="media-heading" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <h2 id="media-heading" className="section-title">Source media</h2>
                <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: hasAudio ? '1fr 1fr' : '1fr', gap: '16px' }}>
                  {/* Audio Card — only when the extracted audio still exists */}
                  {hasAudio && (
                  <div className="metric-card">
                    <h3 className="metric-title">Audio track</h3>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 12px' }}>Mono, 16 kHz, as sent to Whisper</p>
                    <audio controls style={{ width: '100%', height: 36 }} src={`/data/${statusData.audio_path}`} />
                  </div>
                  )}
                  {/* Frames Card — stats kept after media deletion; thumbnails hidden */}
                  {!mediaDeleted && (
                  <div className="metric-card">
                    <h3 className="metric-title">Video Frames Extracted</h3>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 12px' }}>Sampled for posture and gestures</p>
                    <p className="num metric-figure">{statusData.frame_count || 0} frames</p>
                  </div>
                  )}
                </div>

                {/* Frame Thumbnails Grid */}
                {frameList.length > 0 && (
                  <div className="metric-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                      <h3 className="metric-title">
                        Frame previews <span className="num" style={{ fontWeight: 400, color: 'var(--text-muted)' }}>{displayedCount} of {totalFrames}</span>
                      </h3>
                      {totalFrames > 12 && (
                        <button
                          type="button"
                          onClick={() => setShowAllFrames(!showAllFrames)}
                          className="btn-quiet"
                        >
                          {showAllFrames ? 'Show first 12' : `Show all ${totalFrames}`}
                        </button>
                      )}
                    </div>

                    <div className="frames-grid" style={{ maxHeight: showAllFrames ? '480px' : 'none', overflowY: showAllFrames ? 'auto' : 'visible', paddingRight: showAllFrames ? '6px' : '0' }}>
                      {frameList.map((src, idx) => (
                        <div
                          key={idx}
                          className="frame-thumb"
                          onClick={() => setSelectedFrameSrc(src)}
                          title={`Click to enlarge frame #${idx + 1}`}
                          style={{ cursor: 'pointer' }}
                        >
                          <img
                            src={src}
                            alt={`Frame ${idx + 1}`}
                            loading="lazy"
                            onError={(e) => { e.target.style.display = 'none'; }}
                          />
                          <span className="frame-badge">#{String(idx + 1).padStart(4, '0')}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                  </section>
                )}
    </>
  );
}

export default SourceMedia;
