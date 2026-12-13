import React from 'react';
import { CheckCircle2 } from 'lucide-react';

/**
 * ImprovementPlan — turns the report from descriptive to prescriptive.
 *
 * Rendered above the hero score card. Shows:
 *  - the ranked 2–3 action plan computed by the fusion engine (drills cite
 *    this session's real numbers)
 *  - a banner with the previous session's focus goal and this session's
 *    standing against it (gap to target, or "met" when the target is reached)
 *
 * The component renders nothing when there is no plan and no previous goal,
 * so legacy reports and flawless sessions stay clean.
 */

const LABELS = {
  wpm: 'Speaking pace',
  fillers: 'Filler words',
  pauses: 'Long pauses',
  repetitions: 'Repeated phrases',
  eye_contact: 'Eye contact',
  posture: 'Posture',
  gestures: 'Hand gestures',
  head_movement: 'Head movement',
  vocal_tension: 'Vocal tension',
};

const TARGETS = {
  wpm: { min: 130, max: 160, higherIsBetter: false, band: true },
  fillers: { min: 0, max: 0, higherIsBetter: false },
  pauses: { min: 0, max: 3, higherIsBetter: false },
  repetitions: { min: 0, max: 0, higherIsBetter: false },
  eye_contact: { min: 60, max: 100, higherIsBetter: true },
  posture: { min: 90, max: 100, higherIsBetter: true },
  gestures: { min: 15, max: 60, higherIsBetter: false, band: true },
  head_movement: { min: 80, max: 100, higherIsBetter: true },
  vocal_tension: { min: 0, max: 30, higherIsBetter: false },
};

const fmtValue = (metric, v) => {
  if (v == null || Number.isNaN(Number(v))) return '–';
  if (metric === 'wpm') return `${Math.round(Number(v))} WPM`;
  if (metric === 'fillers' || metric === 'repetitions') return `${Math.round(Number(v))}`;
  if (metric === 'pauses') return `${Number(v).toFixed(1)}s`;
  if (metric === 'vocal_tension') return `${Math.round(Number(v))}/100`;
  return `${Math.round(Number(v))}%`;
};

const gapToTarget = (metric, value) => {
  const t = TARGETS[metric];
  if (!t || value == null) return null;
  const v = Number(value);
  if (t.band) {
    if (v < t.min) return t.min - v;   // below band
    if (v > t.max) return v - t.max;   // above band
    return 0;
  }
  if (t.higherIsBetter) return Math.max(0, t.min - v);
  return Math.max(0, v - t.max);
};

/** Previous focus goal banner: shows this session's standing against it. */
function FocusGoalBanner({ previousGoal, plan }) {
  if (!previousGoal) return null;
  const label = LABELS[previousGoal] || previousGoal;
  const action = (plan || []).find((a) => a.metric === previousGoal);

  let status;
  let tone; // 'good' | 'warn'
  if (!action) {
    tone = 'good';
    status = (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--good)' }}>
        <CheckCircle2 size={16} strokeWidth={1.5} />
        {previousGoal === 'gestures' || previousGoal === 'wpm'
          ? 'now within the healthy range'
          : 'target met this session'}
      </span>
    );
  } else {
    const gap = gapToTarget(previousGoal, action.current_value);
    tone = 'warn';
    status = (
      <span style={{ color: 'var(--warn)' }}>
        still {gap != null ? `~${Math.round(gap)}${previousGoal === 'wpm' ? ' WPM' : previousGoal === 'pauses' ? 's' : '%'}` : ''} away — keep working on it below
      </span>
    );
  }

  return (
    <div className="print-break-avoid" style={{
      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      padding: '12px 20px',
      borderBottom: '1px solid var(--border-subtle)',
      background: 'var(--bg-surface-hover)',
      fontSize: 14,
      color: 'var(--text-secondary)',
    }}>
      <span className="dot" style={{ background: tone === 'good' ? 'var(--good)' : 'var(--warn)' }} />
      <span>
        <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>Last session's focus:</span> {label} —{' '}
      </span>
      {status}
    </div>
  );
}

export function ImprovementPlan({ fusionReport }) {
  const plan = fusionReport?.improvement_plan || [];
  const previousGoal = fusionReport?.previous_focus_goal || null;

  if (!plan.length && !previousGoal) return null;

  return (
    <section className="panel print-break-avoid" aria-labelledby="plan-heading">
      <FocusGoalBanner previousGoal={previousGoal} plan={plan} />

      {plan.length > 0 && (
        <>
          <div className="pro-card-header">
            <div>
              <h2 id="plan-heading" className="section-title">Your improvement plan</h2>
              <p className="section-sub">Ranked by impact on your score</p>
            </div>
          </div>

          <ol style={{ listStyle: 'none' }}>
            {plan.map((a, i) => (
              <li key={a.metric} style={{
                display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr) auto', gap: 16, alignItems: 'start',
                padding: '16px 24px',
                borderTop: i === 0 ? 'none' : '1px solid var(--border-subtle)',
              }}>
                <span className="num" style={{
                  fontFamily: 'var(--font-mono)', fontSize: 13, lineHeight: '22px',
                  color: i === 0 ? 'var(--accent)' : 'var(--text-muted)',
                }}>
                  {i + 1}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-primary)' }}>{a.title}</strong>
                    <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                      {LABELS[a.metric] || a.metric}
                    </span>
                  </div>
                  <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: '4px 0 0', lineHeight: 1.55, maxWidth: '68ch' }}>
                    {a.drill}
                  </p>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>now</div>
                  <strong className="num" style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-primary)' }}>
                    {fmtValue(a.metric, a.current_value)}
                  </strong>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

export default ImprovementPlan;
