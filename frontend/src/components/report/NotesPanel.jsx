import React, { useState } from 'react';
import { Seekable, RewriteCallout, groupFeedbackItems, rewriteFor } from './shared';

/**
 * NotesPanel — every flagged moment of the take as a timecoded list, with
 * suggested rewrites under the speech notes and the gesture-speech
 * correlations below. Timecodes seek the session video when it exists.
 */
export function NotesPanel({ fusionReport }) {
  const [showAllMistakes, setShowAllMistakes] = useState(false);
  const [showAllCorrelations, setShowAllCorrelations] = useState(false);

  return (
    <>
            {((fusionReport.mistakes && fusionReport.mistakes.length > 0) ||
              (fusionReport.speech_gesture_correlation && fusionReport.speech_gesture_correlation.length > 0)) && (
              <section className="panel print-break-avoid" aria-labelledby="notes-heading">
                <div className="pro-card-header">
                  <div>
                    <h2 id="notes-heading" className="section-title">Notes on this take</h2>
                    <p className="section-sub">Click a timecode to watch that moment.</p>
                  </div>
                </div>
                <div className="pro-card-body" style={{ paddingTop: 8 }}>
                {/* Behavioral Cues & Feedback */}
                {fusionReport.mistakes && fusionReport.mistakes.length > 0 && (() => {
                  const groupedMistakes = groupFeedbackItems(fusionReport.mistakes);
                  const displayedMistakes = showAllMistakes ? groupedMistakes : groupedMistakes.slice(0, 6);
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                        Key Behavioral Feedback ({groupedMistakes.length} {groupedMistakes.length === 1 ? 'group' : 'groups'})
                      </span>
                      <ul className="note-list">
                        {displayedMistakes.map((item, idx) => (
                          <li key={idx}>
                            <Seekable t={item.timestamp} as="div" className="note-row">
                              <span className="timecode">{item.timeLabel}</span>
                              <span className="dot" style={{ background: item.severity === 'high' ? 'var(--bad)' : item.severity === 'medium' ? 'var(--warn)' : 'var(--text-muted)' }} />
                              <span style={{ flex: 1, minWidth: 0 }}>{item.description}</span>
                              {item.count > 1 && <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>x{item.count}</span>}
                            </Seekable>
                          </li>
                        ))}
                      </ul>
                      {groupedMistakes.length > 6 && (
                        <button type="button" className="btn-quiet" onClick={() => setShowAllMistakes((v) => !v)} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                          {showAllMistakes ? 'Show less' : `Show all ${groupedMistakes.length}`}
                        </button>
                      )}
                      {/* AI suggested rewrites for the flagged speech moments
                          above (filler words / repetitions only). */}
                      {fusionReport.rewrites?.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                          {displayedMistakes.map((item, idx) => {
                            const rewrite = rewriteFor(fusionReport.rewrites, item.raw);
                            return rewrite ? <RewriteCallout key={`rewrite-${idx}`} rewrite={rewrite} /> : null;
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Gesture ↔ Speech Correlation Insights */}
                {fusionReport.speech_gesture_correlation && fusionReport.speech_gesture_correlation.length > 0 && (() => {
                  const groupedCorrelations = groupFeedbackItems(fusionReport.speech_gesture_correlation);
                  const displayedCorrelations = showAllCorrelations ? groupedCorrelations : groupedCorrelations.slice(0, 6);
                  return (
                    <div style={{ marginTop: 24, paddingTop: 16, borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                        Gesture ↔ Speech Correlation ({groupedCorrelations.length} {groupedCorrelations.length === 1 ? 'group' : 'groups'})
                      </span>
                      <ul className="note-list">
                        {displayedCorrelations.map((c, i) => (
                          <li key={i}>
                            <Seekable t={c.timestamp} as="div" className="note-row">
                              <span className="timecode">{c.timeLabel}</span>
                              <span className="dot" style={{ background: c.events?.includes('fluent') ? 'var(--good)' : (c.severity === 'medium' ? 'var(--warn)' : 'var(--text-muted)') }} />
                              <span style={{ flex: 1, minWidth: 0 }}>{c.description}</span>
                              {c.count > 1 && <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>x{c.count}</span>}
                            </Seekable>
                          </li>
                        ))}
                      </ul>
                      {groupedCorrelations.length > 6 && (
                        <button type="button" className="btn-quiet" onClick={() => setShowAllCorrelations((v) => !v)} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                          {showAllCorrelations ? 'Show less' : `Show all ${groupedCorrelations.length}`}
                        </button>
                      )}
                    </div>
                  );
                })()}
                </div>
              </section>
            )}
    </>
  );
}

export default NotesPanel;
