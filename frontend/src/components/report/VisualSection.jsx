import React from 'react';
import { MetricInfoTip } from '../MetricInfoTip';
import { MetricBar } from './shared';

/**
 * VisualSection — eye contact, posture, gestures and head stability.
 */
export function VisualSection({ visualAnalysis }) {
  return (
    <>
                {/* VISUAL ANALYSIS DASHBOARD RESULTS */}
                {visualAnalysis && (
                  <section aria-labelledby="visual-heading" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <h2 id="visual-heading" className="section-title">Body language</h2>
                      <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                        {visualAnalysis.face_sampling_fps != null || visualAnalysis.body_sampling_fps != null
                          ? `Sampled: ${visualAnalysis.face_sampling_fps ?? '?'} FPS face · ${visualAnalysis.body_sampling_fps ?? '?'} FPS body`
                          : 'MediaPipe 2.5 FPS Face & 1 FPS Body'}
                      </span>
                    </div>

                    <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      {/* Eye Contact Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h3 className="metric-title">
                            Eye Contact Rate
                            <MetricInfoTip
                              title="Eye contact rate"
                              formula="looking frames ÷ frames with a visible face"
                              limitation="Frames with no visible face are skipped. Quick glances under ~0.4s can be missed. Measures camera framing, not attention."
                            >
                              Share of face-visible frames where you looked at the camera.
                            </MetricInfoTip>
                          </h3>
                          <strong className="num metric-figure">
                            {visualAnalysis.eye_contact?.eye_contact_percentage}%
                          </strong>
                        </div>
                        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', margin: 0, flexWrap: 'wrap', gap: 4 }}>
                          <span>
                            {(() => {
                              const awayCount = visualAnalysis.eye_contact?.looking_away_count ?? 0;
                              const missed = visualAnalysis.eye_contact?.no_detection_frame_count ?? 0;
                              const cov = visualAnalysis.head_movement?.pose_coverage_pct != null
                                ? `${visualAnalysis.head_movement.pose_coverage_pct}% face coverage`
                                : (missed > 0 ? `face missed in ${missed} frame${missed === 1 ? '' : 's'}` : null);
                              return `${awayCount} looking-away event${awayCount === 1 ? '' : 's'}${cov ? ` — ${cov}` : ''}`;
                            })()}
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            Detection conf: {visualAnalysis.eye_contact?.average_detection_confidence != null
                              ? `${(visualAnalysis.eye_contact.average_detection_confidence * 100).toFixed(0)}%`
                              : '— (No face-detection confidence recorded)'}
                          </span>
                        </p>
                        <MetricBar value={visualAnalysis.eye_contact?.eye_contact_percentage} />
                      </div>

                      {/* Posture Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h3 className="metric-title">
                            Posture Score
                            <MetricInfoTip
                              title="Posture score"
                              formula="good-posture frames ÷ body frames with a detectable pose (trained 4-feature classifier on shoulder/spine geometry; falls back to shoulder-tilt ≥10° / spine-angle ≥15° thresholds if the model is missing)"
                              limitation="Frames without a detectable body pose are excluded, not counted as good. Sampling is at the body frame rate — posture changes between samples are invisible."
                            >
                              Share of body frames classified as upright.
                            </MetricInfoTip>
                          </h3>
                          <strong className="num metric-figure">
                            {visualAnalysis.posture?.total_frames_analyzed
                              ? `${visualAnalysis.posture.posture_score}%`
                              : 'Insufficient data'}
                          </strong>
                        </div>
                        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', margin: 0, flexWrap: 'wrap', gap: 4 }}>
                          <span>
                            {visualAnalysis.posture?.good_posture_count ?? 0} of {visualAnalysis.posture?.total_frames_analyzed ?? 0} frames upright
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            Landmark conf: {visualAnalysis.posture?.average_detection_confidence != null
                              ? `${(visualAnalysis.posture.average_detection_confidence * 100).toFixed(0)}%`
                              : '— (No landmark confidence recorded)'}
                          </span>
                        </p>
                        {(visualAnalysis.posture?.total_frames_analyzed || 0) === 0 && (
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                            No body pose was detectable in any sampled frame — posture could not be measured.
                          </p>
                        )}
                        <MetricBar value={visualAnalysis.posture?.total_frames_analyzed ? visualAnalysis.posture.posture_score : 0} />
                      </div>

                      {/* Gesture Usage Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h3 className="metric-title">
                            Hand Gestures
                            <MetricInfoTip
                              title="Active hand share"
                              formula="frames with ≥1 hand detected ÷ body frames analysed; classification: <15% too few, 15-60% average, >60% too many"
                              limitation="A visible hand counts as active — hand visibility, not deliberate gesturing. Frames with no pose/hand detection are excluded."
                            >
                              Share of frames with at least one hand detected.
                            </MetricInfoTip>
                          </h3>
                          <span className="metric-figure" style={{ fontSize: 15, textTransform: 'capitalize' }}>
                            {visualAnalysis.gesture?.gesture_usage_classification?.replace('_', ' ')}
                          </span>
                        </div>
                        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', margin: 0, flexWrap: 'wrap', gap: 4 }}>
                          <span>
                            {visualAnalysis.gesture?.gesture_frequency_count ?? 0} active hand frame{(visualAnalysis.gesture?.gesture_frequency_count ?? 0) === 1 ? '' : 's'} ({visualAnalysis.gesture?.active_hand_percentage ?? 0}%)
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            Hand det. conf: {visualAnalysis.gesture?.average_detection_confidence != null
                              ? `${(visualAnalysis.gesture.average_detection_confidence * 100).toFixed(0)}%`
                              : '— (No hand-detection confidence recorded)'}
                          </span>
                        </p>
                        <MetricBar value={visualAnalysis.gesture?.active_hand_percentage} />
                      </div>

                      {/* Head Stability Card (share of frames WITHOUT rapid head movement) */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h3 className="metric-title">
                            Head Stability
                            <MetricInfoTip
                              title="Head stability"
                              formula="100 × (1 − rapid samples ÷ landmark samples); a sample is rapid when angular velocity between consecutive landmark samples > 45°/s (single-sample spikes rejected, events merged within 1s)"
                              limitation="Requires ≥8 landmark samples and ≥10% coverage of sampled frames, else shown as unavailable. Stability and rapid-movement counts measure the same series at different granularity — a mostly-steady talk can still contain a few events. This is not a measure of confidence."
                            >
                              Share of landmark samples below the rapid-movement threshold.
                            </MetricInfoTip>
                          </h3>
                          {visualAnalysis.head_movement?.head_movement_score != null ? (
                            <strong className="num metric-figure">
                              {visualAnalysis.head_movement.head_movement_score}%
                            </strong>
                          ) : (
                            <span className="metric-count">
                              Unavailable
                            </span>
                          )}
                        </div>
                        {visualAnalysis.head_movement?.head_movement_score != null ? (
                          <>
                            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                              Rapid Movement Events: <strong>{visualAnalysis.head_movement?.excessive_movement_count}</strong>
                            </p>
                            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                              {(() => {
                                const hm = visualAnalysis.head_movement;
                                // The API model defaults landmark_frame_count to 0 when a
                                // legacy stored document lacks it, so count-based wording is
                                // only shown for landmark-sourced measurements; older
                                // sessions carry measurement_source "unknown"/"position_proxy".
                                if (hm?.measurement_source === 'landmarks' || (hm?.landmark_frame_count || 0) > 0) {
                                  return `Measured from face landmarks in ${hm.landmark_frame_count} frames${
                                    hm.pose_coverage_pct != null ? ` (${hm.pose_coverage_pct}% of sampled frames)` : ''
                                  }`;
                                }
                                if (hm?.measurement_source === 'position_proxy') {
                                  return 'Measured with the older position-based method (no landmark head pose recorded).';
                                }
                                return 'Measurement provenance not recorded for this session (legacy analysis).';
                              })()}.
                            </p>
                            <MetricBar value={visualAnalysis.head_movement?.head_movement_score} />
                          </>
                        ) : (
                          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                            Not enough clear face tracking to measure head stillness — try a brighter, closer take.
                          </p>
                        )}
                      </div>
                    </div>
                  </section>
                )}
    </>
  );
}

export default VisualSection;
