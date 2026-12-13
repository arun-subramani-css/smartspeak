import React, { useState } from 'react';
import { Mic, ChevronDown, ChevronUp } from 'lucide-react';
import { MetricInfoTip } from './MetricInfoTip';

/**
 * Vocal Tension — renders fusion_report.stress_analysis, built by
 * backend/app/services/vocal_stress.py. Pure renderer: every number,
 * threshold and point value comes from the payload. Informational only —
 * the backend never adds it to the SmartSpeak Index.
 *
 * Renders nothing for legacy sessions or when the backend had too little
 * voiced speech to estimate it.
 */

const LEVEL_STYLE = {
  calm: { label: 'Calm', color: 'var(--good)', tint: 'var(--good-bg)', border: 'var(--good-border)' },
  moderate: { label: 'Some tension', color: 'var(--warn)', tint: 'var(--warn-bg)', border: 'var(--warn-border)' },
  elevated: { label: 'Tense', color: 'var(--bad)', tint: 'var(--bad-bg)', border: 'var(--bad-border)' },
};

const CUES = {
  jitter: {
    label: 'Pitch steadiness',
    unit: '%',
    help: 'How much your pitch wobbles from one 10 ms frame to the next (an approximation of jitter). A shaky voice scores higher.',
  },
  shimmer: {
    label: 'Loudness steadiness',
    unit: '%',
    help: 'How much your loudness wavers from frame to frame (an approximation of shimmer).',
  },
  pitch_rise: {
    label: 'Pitch climb',
    unit: ' st',
    help: 'How far your typical pitch rose from the first third of the talk to the last third, in semitones. Nerves tend to push pitch up.',
  },
  narrow_range: {
    label: 'Pitch range',
    unit: ' st',
    help: 'How widely your pitch moves, in semitones. A very narrow, flat range can mean a tight, held-back voice.',
  },
  pace_swings: {
    label: 'Pace swings',
    unit: '',
    help: 'How much your speaking pace varies between 15-second windows (coefficient of variation of WPM).',
  },
};

function fmt(v, unit) {
  if (v === null || v === undefined) return '—';
  const n = Math.round(Number(v) * 100) / 100;
  return `${n}${unit}`;
}

function CueRow({ c }) {
  const meta = CUES[c.cue] || { label: c.cue, unit: '', help: '' };
  const missing = c.points === null || c.points === undefined;
  const frac = missing ? 0 : Math.min(1, c.points / c.max_points);
  return (
    <li
      data-testid={`tension-cue-${c.cue}`}
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) 64px minmax(32px, 1fr) 56px', gap: 8, alignItems: 'center', padding: '6px 0' }}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
        {meta.label}
        <MetricInfoTip title={meta.label}>{meta.help}</MetricInfoTip>
      </span>
      <span style={{ fontSize: 14, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
        {fmt(c.value, meta.unit)}
      </span>
      <span aria-hidden="true" style={{ height: 6, borderRadius: 3, background: 'var(--bg-subtle)', overflow: 'hidden' }}>
        <span style={{ display: 'block', height: '100%', width: `${frac * 100}%`, background: frac > 0.66 ? 'var(--bad)' : frac > 0.33 ? 'var(--warn)' : 'var(--good)' }} />
      </span>
      <span style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
        {missing ? 'n/a' : `${c.points} / ${c.max_points}`}
      </span>
    </li>
  );
}

export function VocalTensionCard({ stress }) {
  const [showMath, setShowMath] = useState(false);
  if (!stress || typeof stress.vocal_tension_score !== 'number') return null;

  const level = LEVEL_STYLE[stress.level] || LEVEL_STYLE.moderate;
  const breakdown = stress.breakdown || {};
  const contributions = breakdown.contributions || [];
  const features = stress.features || {};
  const visualCues = stress.visual_cues || [];

  return (
    <section
      aria-labelledby="vocal-tension-heading"
      data-testid="vocal-tension-card"
      className="print-break-avoid"
      style={{ marginTop: 20, padding: '18px 20px', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', background: 'var(--bg-surface)' }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <h3 id="vocal-tension-heading" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
            <Mic size={16} color="var(--accent)" />
            Vocal Tension
            <MetricInfoTip
              title="Vocal Tension"
              formula={breakdown.formula}
              limitation="A coaching cue from your voice's acoustics, not a medical or psychological measurement. Mic quality and background noise affect it."
            >
              Reads nervous-sounding cues in your voice: pitch and loudness wobble, a climbing pitch, a flat range and pace swings. 0 is calm, 100 is very tense.
            </MetricInfoTip>
          </h3>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            Shown for coaching only — not part of the SmartSpeak Index. Lower is calmer.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <strong style={{ fontSize: 24, fontWeight: 600, color: level.color, fontVariantNumeric: 'tabular-nums' }}>
            {Math.round(stress.vocal_tension_score)}
            <span style={{ fontSize: 14, color: 'var(--text-muted)', fontWeight: 600 }}>/100</span>
          </strong>
          <span style={{ padding: '4px 10px', borderRadius: 6, fontSize: 13, fontWeight: 600, color: level.color, background: level.tint, border: `1px solid ${level.border}` }}>
            {level.label}
          </span>
        </div>
      </div>

      <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: 0 }}>
        {contributions.map((c) => <CueRow key={c.cue} c={c} />)}
      </ul>

      {visualCues.length > 0 && (
        <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Body language that often comes with nerves:</span>
          {visualCues.map((v) => (
            <span key={v.cue} style={{ fontSize: 13, padding: '3px 9px', borderRadius: 6, background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>
              {v.label}
            </span>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => setShowMath((s) => !s)}
        aria-expanded={showMath}
        style={{ marginTop: 12, display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', padding: 0, color: 'var(--accent)', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
      >
        {showMath ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        How is this calculated?
      </button>
      {showMath && (
        <div style={{ marginTop: 8, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          <p style={{ margin: '0 0 6px' }}>
            Each cue earns points on a straight line between its calm and tense values, up to its maximum.
            {' '}<code>{breakdown.formula}</code> = 100 × {breakdown.raw_points} / {breakdown.available_max_points}.
          </p>
          <ul style={{ margin: '0 0 6px', paddingLeft: 18 }}>
            {contributions.map((c) => (
              <li key={c.cue}>
                {(CUES[c.cue] || {}).label || c.cue}: calm at {c.calm_at}, tense at {c.tense_at}, max {c.max_points} pts
              </li>
            ))}
          </ul>
          <p style={{ margin: 0 }}>
            Based on {features.voiced_seconds ?? '—'}s of voiced speech, median pitch {features.median_pitch_hz ?? '—'} Hz.
            {' '}Levels: calm {breakdown.levels?.calm}, some tension {breakdown.levels?.moderate}, tense {breakdown.levels?.elevated}.
          </p>
        </div>
      )}
    </section>
  );
}

export default VocalTensionCard;
