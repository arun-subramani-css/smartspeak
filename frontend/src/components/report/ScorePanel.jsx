import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { ScoreBreakdownPanel } from '../ScoreBreakdownPanel';

/**
 * ScorePanel — the SmartSpeak Index as a large figure, its grade, the three
 * component scores with their real contribution, the confidence gate notice
 * and the "How is this calculated?" breakdown. Pure renderer of the
 * server-computed score_breakdown.
 */
export function ScorePanel({ fusionReport }) {
  const breakdown = fusionReport?.score_breakdown || null;
  const fusionComponents = breakdown?.fusion?.components || [];
  const componentByKey = (key) => fusionComponents.find((c) => c.key === key) || null;
  const weightLabel = (key, fallbackPct) => {
    const comp = componentByKey(key);
    if (!comp) return fallbackPct; // legacy report without a breakdown yet
    if (!comp.included) return 'Excluded';
    return `${Math.round(comp.effective_weight * 100)}%`;
  };
  const confidenceGated = breakdown?.confidence?.status === 'gated';

  return (
              <div className="pro-card print-break-avoid">
                <div className="pro-card-body">
                {/* Score: the figure leads, grade beside it */}
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                    <span className="score-figure">{Math.round(fusionReport.smartspeak_index)}</span>
                    <span className="num" style={{ fontSize: 18, color: 'var(--text-muted)' }}>/100</span>
                  </div>
                  <div style={{ paddingBottom: 6 }}>
                    <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>
                      Overall Performance Score
                    </h2>
                    <p style={{ margin: '2px 0 0', fontSize: 14, color: 'var(--text-secondary)' }}>
                      Grade <span style={{ color: 'var(--accent)', fontWeight: 500 }}>{fusionReport.grade}</span>
                      <span style={{ color: 'var(--text-muted)' }}> on the SmartSpeak Index</span>
                    </p>
                  </div>
                </div>

                {/* Component scores — aligned compact cards with their actual
                    contribution to the index (server-computed effective weight
                    × score). Responsive wrap; no fixed-width rows. */}
                <div className="component-row">
                  {[
                    { key: 'verbal', label: 'Verbal', value: fusionReport.verbal_score },
                    { key: 'non_verbal', label: 'Non-Verbal', value: fusionReport.non_verbal_score },
                    { key: 'ml_confidence', label: 'Body language', value: fusionReport.ml_confidence_score },
                  ].map((comp) => {
                    const compData = componentByKey(comp.key);
                    const excluded = compData ? !compData.included : (comp.key === 'ml_confidence' && confidenceGated);
                    const effWeight = compData?.effective_weight ?? null;
                    const contribution = (!excluded && effWeight != null && typeof comp.value === 'number')
                      ? Math.round(effWeight * comp.value * 10) / 10
                      : null;
                    return (
                      <div key={comp.key} className="component-cell">
                        <span style={{ display: 'block', fontSize: 13, color: 'var(--text-muted)' }}>
                          {comp.label} ({weightLabel(comp.key, comp.key === 'ml_confidence' ? '20%' : '40%')})
                        </span>
                        <strong className="num" style={{ display: 'block', fontSize: 22, fontWeight: 500, color: excluded ? 'var(--text-muted)' : 'var(--text-primary)', marginTop: 2 }}>
                          {excluded ? 'Excluded' : `${comp.value}%`}
                        </strong>
                        {contribution != null && (
                          <span className="num" style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                            adds {contribution} pts to the index
                          </span>
                        )}
                        {excluded && compData?.excluded_reason && (
                          <span style={{ display: 'block', fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                            {compData.excluded_reason}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Confidence gating notice (approved criteria) */}
                {confidenceGated && (
                  <div style={{
                    marginTop: 16,
                    padding: '12px 16px',
                    background: 'var(--warn-bg)',
                    border: '1px solid var(--warn-border)',
                    borderRadius: 'var(--radius-md)',
                    display: 'flex',
                    gap: '8px',
                    alignItems: 'flex-start',
                  }} role="status">
                    <AlertTriangle size={16} color="var(--warn)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ fontSize: '0.85rem', color: 'var(--warn)' }}>
                        Confidence not reliable for this framing.
                      </strong>
                      <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Excluded from this session's index — its 20% weight was re-weighted across the remaining components.
                      </p>
                    </div>
                  </div>
                )}

                {/* "How is this calculated?" — directly below the score and
                    component breakdown, same section, rendered once. */}
                <ScoreBreakdownPanel breakdown={breakdown} />

                </div>
              </div>
  );
}

export default ScorePanel;
