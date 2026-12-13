import React, { useMemo, useState } from 'react';

/**
 * TimelineChart — unified session timeline rendered as pure SVG (no chart deps).
 *
 * Layers (toggleable via the legend):
 *  - WPM pacing curve with the ideal 110-160 WPM band
 *  - Long pauses (blue spans)
 *  - Looking away / down (amber spans)
 *  - Poor posture (orange spans)
 *  - Head-movement triggers (red ticks)
 *  - Gesture-active segments (green spans)
 *  - Filler words (amber diamonds) & repetitions (teal diamonds)
 *  - Compound mistakes from the fusion report (dark red diamonds)
 */

// Geometry is sized for the report's main column (~670px), so 1 viewBox
// unit is close to 1 CSS pixel and labels stay readable.
const W = 720; // viewBox width
const CURVE_H = 112; // WPM plot height
const LANE_H = 12; // each band lane height
const LANE_GAP = 8;
const PAD_L = 92;
const PAD_R = 8;
const TOP_PAD = 8;
const FONT = 'IBM Plex Sans, system-ui, sans-serif';
const MONO = 'IBM Plex Mono, ui-monospace, monospace';

// One lead series (flagged moments, in the accent); every other color names
// a kind of event so the lanes can be told apart at a glance.
const LAYERS = [
  { key: 'wpm', label: 'WPM Pacing', color: 'var(--text-secondary)' },
  { key: 'pauses', label: 'Long Pauses', color: 'var(--info)' },
  { key: 'eye', label: 'Looking Away', color: 'var(--warn)' },
  { key: 'posture', label: 'Poor Posture', color: '#c08a3e' },
  { key: 'head', label: 'Head Jerks', color: 'var(--bad)' },
  { key: 'gesture', label: 'Gestures', color: 'var(--good)' },
  { key: 'fillers', label: 'Fillers / Reps', color: 'var(--warn)' },
  { key: 'mistakes', label: 'Mistakes', color: 'var(--accent)' },
];
const COLOR = Object.fromEntries(LAYERS.map((l) => [l.key, l.color]));

const fmt = (s) => {
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m > 0 ? `${m}m${String(sec).padStart(2, '0')}s` : `${sec}s`;
};

export function TimelineChart({ speechAnalysis, visualAnalysis, fusionReport, onSeek }) {
  const [hidden, setHidden] = useState(new Set());
  const canSeek = typeof onSeek === 'function';

  // Every mark that seeks is also a keyboard button: focusable, named by its
  // <title>, and activated with Enter or Space.
  const seekProps = (t, label) => (canSeek ? {
    'aria-label': `${label} at ${fmt(t)}`,
    onClick: () => onSeek(t),
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSeek(t); } },
    tabIndex: 0,
    role: 'button',
    focusable: 'true',
    className: 'timeline-mark',
    style: { cursor: 'pointer' },
  } : {});

  const toggle = (key) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const data = useMemo(() => {
    const s = speechAnalysis || {};
    const v = visualAnalysis || {};
    const f = fusionReport || {};

    const windowed = s.wpm_data?.windowed_wpm || [];
    const pauses = s.long_pauses || [];
    const fillers = s.filler_words || [];
    const reps = s.repetitions || [];
    const eyeRanges = v.eye_contact?.looking_away_ranges || [];
    const postureRanges = v.posture?.poor_posture_ranges || [];
    const headTicks = v.head_movement?.excessive_movement_timestamps || [];
    const gestureRanges = v.gesture?.gesture_active_ranges || [];
    const mistakes = (f.mistakes || []).filter((m) => m.category === 'compound');

    const ends = [
      ...windowed.map((w) => Number(w.window_end) || 0),
      ...pauses.map((p) => Number(p.end_time) || 0),
      ...eyeRanges.map((r) => Number(r.end_time) || 0),
      ...postureRanges.map((r) => Number(r.end_time) || 0),
      ...headTicks.map((t) => Number(t) || 0),
      ...gestureRanges.map((r) => Number(r.end_time) || 0),
      ...mistakes.map((m) => Number(m.timestamp) || 0),
      ...reps.map((r) => Number(r.timestamp) || 0),
      Number(s.wpm_data?.total_speaking_duration_seconds) || 0,
    ];
    const duration = Math.max(10, ...ends);

    const maxWpm = Math.max(180, ...windowed.map((w) => Number(w.wpm) || 0)) * 1.08;
    const innerW = W - PAD_L - PAD_R;

    const lanes = [
      { key: 'pauses', visible: pauses.length > 0 },
      { key: 'eye', visible: eyeRanges.length > 0 },
      { key: 'posture', visible: postureRanges.length > 0 },
      { key: 'gesture', visible: gestureRanges.length > 0 },
    ].filter((l) => l.visible);

    const bandStart = TOP_PAD + CURVE_H + 14;
    const bandHeight = lanes.length * (LANE_H + LANE_GAP);
    const totalH = bandStart + bandHeight + 22;

    const x = (t) => PAD_L + ((Number(t) || 0) / duration) * innerW;
    const yWpm = (w) => TOP_PAD + CURVE_H - ((Number(w) || 0) / maxWpm) * CURVE_H;

    return {
      duration, windowed, pauses, fillers, reps, eyeRanges, postureRanges,
      headTicks, gestureRanges, mistakes, innerW, lanes, bandStart, totalH,
      x, yWpm,
    };
  }, [speechAnalysis, visualAnalysis, fusionReport]);

  const isVisible = (key) => !hidden.has(key);

  const {
    duration, windowed, pauses, fillers, reps, eyeRanges, postureRanges,
    headTicks, gestureRanges, mistakes, innerW, lanes, bandStart, totalH,
    x, yWpm,
  } = data;

  // Lane Y positions
  const laneY = {};
  lanes.forEach((lane, i) => {
    laneY[lane.key] = bandStart + i * (LANE_H + LANE_GAP);
  });

  // WPM polyline points (start each window at its start, drop at its end)
  const wpmPoints = [];
  windowed.forEach((w) => {
    wpmPoints.push(`${x(w.window_start)},${yWpm(w.wpm)}`);
    wpmPoints.push(`${x(w.window_end)},${yWpm(w.wpm)}`);
  });

  const idealTop = yWpm(160);
  const idealBottom = yWpm(110);

  const timeTicks = [];
  const step = duration <= 60 ? 10 : duration <= 180 ? 30 : duration <= 600 ? 60 : 120;
  for (let t = 0; t <= duration; t += step) timeTicks.push(t);

  return (
    <div className="animate-fade-in" style={{
      background: 'var(--bg-surface)',
      border: '1px solid var(--border-subtle)',
      borderRadius: 'var(--radius-lg)',
      padding: '20px',
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <h2 className="section-title" style={{ fontSize: 15, margin: 0 }}>
          <span>Session Timeline</span>
        </h2>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          <span className="num" style={{ fontFamily: 'var(--font-mono)' }}>{fmt(duration)}</span>
          {canSeek ? ' — click any mark to watch that moment' : ' — hover a mark for details'}
        </span>
      </div>

      <svg viewBox={`0 0 ${W} ${totalH}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Session timeline chart">
        {/* Ideal WPM band */}
        {isVisible('wpm') && (
          <g>
            <rect x={PAD_L} y={idealTop} width={innerW} height={Math.max(2, idealBottom - idealTop)} fill="var(--good)" opacity="0.08" />
            <line x1={PAD_L} y1={idealTop} x2={W - PAD_R} y2={idealTop} stroke="var(--good)" strokeWidth="1" strokeDasharray="3 4" opacity="0.5" />
            <line x1={PAD_L} y1={idealBottom} x2={W - PAD_R} y2={idealBottom} stroke="var(--good)" strokeWidth="1" strokeDasharray="3 4" opacity="0.5" />
            <text x={PAD_L - 8} y={(idealTop + idealBottom) / 2 + 4} textAnchor="end" fontSize="11" fontFamily={FONT} fill="var(--good)">110–160 WPM</text>
          </g>
        )}

        {/* WPM area + curve */}
        {isVisible('wpm') && wpmPoints.length > 0 && (
          <g>
            <polygon
              points={`${PAD_L},${TOP_PAD + CURVE_H} ${wpmPoints.join(' ')} ${W - PAD_R},${TOP_PAD + CURVE_H}`}
              fill={COLOR.wpm} opacity="0.06"
            />
            <polyline points={wpmPoints.join(' ')} fill="none" stroke={COLOR.wpm} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
            {windowed.map((w, i) => (
              <circle key={i} cx={x((Number(w.window_start) + Number(w.window_end)) / 2)} cy={yWpm(w.wpm)} r="3" fill={COLOR.wpm}>
                <title>{`WPM ${w.wpm} (${fmt(Number(w.window_start))}–${fmt(Number(w.window_end))})`}</title>
              </circle>
            ))}
          </g>
        )}

        {/* Head-movement trigger ticks across the curve area */}
        {isVisible('head') && headTicks.map((t, i) => (
          <line
            key={i}
            x1={x(t)} y1={TOP_PAD} x2={x(t)} y2={TOP_PAD + CURVE_H}
            stroke={COLOR.head} strokeWidth="1.25" opacity="0.5"
            {...seekProps(Number(t), 'Rapid head movement')}
          >
            <title>{canSeek ? `Rapid head movement @ ${fmt(Number(t))} — click to watch` : `Rapid head movement @ ${fmt(Number(t))}`}</title>
          </line>
        ))}

        {/* Fillers (diamonds) & repetitions */}
        {isVisible('fillers') && fillers.map((f, i) => {
          const cx = x(f.timestamp);
          const py = TOP_PAD + 10;
          return (
            <polygon key={i} points={`${cx},${py - 5} ${cx + 4.4},${py} ${cx},${py + 5} ${cx - 4.4},${py}`}
              fill={COLOR.fillers} stroke="var(--bg-surface)" strokeWidth="1"
              {...seekProps(Number(f.timestamp), `Filler "${f.word}"`)}>
              <title>{canSeek ? `Filler "${f.word}" @ ${fmt(Number(f.timestamp))} — click to watch` : `Filler "${f.word}" @ ${fmt(Number(f.timestamp))}`}</title>
            </polygon>
          );
        })}
        {isVisible('fillers') && reps.map((r, i) => {
          const cx = x(r.timestamp);
          const py = TOP_PAD + 22;
          return (
            <polygon key={i} points={`${cx},${py - 5} ${cx + 4.4},${py} ${cx},${py + 5} ${cx - 4.4},${py}`}
              fill={COLOR.pauses} stroke="var(--bg-surface)" strokeWidth="1"
              {...seekProps(Number(r.timestamp), `Repetition "${r.phrase}"`)}>
              <title>{canSeek ? `Repetition "${r.phrase}" ×${r.count} @ ${fmt(Number(r.timestamp))} — click to watch` : `Repetition "${r.phrase}" ×${r.count} @ ${fmt(Number(r.timestamp))}`}</title>
            </polygon>
          );
        })}

        {/* Compound mistakes from fusion */}
        {isVisible('mistakes') && mistakes.map((m, i) => {
          const cx = x(m.timestamp);
          const py = TOP_PAD + CURVE_H + 6;
          return (
            <polygon key={i} points={`${cx},${py - 5.5} ${cx + 5},${py} ${cx},${py + 5.5} ${cx - 5},${py}`}
              fill={COLOR.mistakes} stroke="var(--bg-surface)" strokeWidth="1"
              {...seekProps(Number(m.timestamp), m.description || 'Flagged moment')}>
              <title>{canSeek ? `${m.description} @ ${fmt(Number(m.timestamp))} — click to watch` : `${m.description} @ ${fmt(Number(m.timestamp))}`}</title>
            </polygon>
          );
        })}

        {/* Band lanes */}
        {lanes.map((lane) => {
          const y = laneY[lane.key];
          if (!isVisible(lane.key)) return null;
          let ranges = [];
          let fill = COLOR.pauses;
          let label = '';
          if (lane.key === 'pauses') { ranges = pauses; fill = COLOR.pauses; label = 'Pauses'; }
          if (lane.key === 'eye') { ranges = eyeRanges; fill = COLOR.eye; label = 'Looking away'; }
          if (lane.key === 'posture') { ranges = postureRanges; fill = COLOR.posture; label = 'Poor posture'; }
          if (lane.key === 'gesture') { ranges = gestureRanges; fill = COLOR.gesture; label = 'Gesturing'; }
          return (
            <g key={lane.key}>
              <text x={PAD_L - 8} y={y + LANE_H - 2} textAnchor="end" fontSize="11" fontFamily={FONT} fill="var(--text-muted)">{label}</text>
              <line x1={PAD_L} y1={y + LANE_H / 2} x2={W - PAD_R} y2={y + LANE_H / 2} stroke="var(--border-subtle)" strokeWidth="1" />
              {ranges.map((r, i) => {
                const rx = x(r.start_time);
                const rw = Math.max(2.5, x(r.end_time) - rx);
                return (
                  <rect
                    key={i}
                    x={rx} y={y} width={rw} height={LANE_H} rx="2"
                    fill={fill} opacity="0.85"
                    {...seekProps(Number(r.start_time), label)}
                  >
                    <title>{canSeek
                      ? `${label}: ${fmt(Number(r.start_time))} – ${fmt(Number(r.end_time))} (${(Number(r.duration) || 0).toFixed(1)}s) — click to watch`
                      : `${label}: ${fmt(Number(r.start_time))} – ${fmt(Number(r.end_time))} (${(Number(r.duration) || 0).toFixed(1)}s)`}
                    </title>
                  </rect>
                );
              })}
            </g>
          );
        })}

        {/* Time axis */}
        <line x1={PAD_L} y1={totalH - 14} x2={W - PAD_R} y2={totalH - 14} stroke="var(--border-strong)" strokeWidth="1" />
        {timeTicks.map((t) => (
          <g key={t}>
            <line x1={x(t)} y1={totalH - 14} x2={x(t)} y2={totalH - 10} stroke="var(--border-strong)" strokeWidth="1" />
            <text x={x(t)} y={totalH - 1} textAnchor="middle" fontSize="11" fontFamily={MONO} fill="var(--text-muted)">{fmt(t)}</text>
          </g>
        ))}
      </svg>

      {/* Legend */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 16 }}>
        {LAYERS.map((l) => {
          const off = hidden.has(l.key);
          return (
            <button
              key={l.key}
              type="button"
              onClick={() => toggle(l.key)}
              aria-pressed={!off}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                height: 28, padding: '0 8px', borderRadius: 6, fontSize: 13, fontWeight: 400,
                cursor: 'pointer', transition: 'background-color 120ms ease, color 120ms ease',
                border: '1px solid transparent',
                background: 'transparent',
                color: off ? 'var(--text-muted)' : 'var(--text-secondary)',
                textDecoration: off ? 'line-through' : 'none',
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 2, background: off ? '#cfd4da' : l.color }} />
              {l.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default TimelineChart;
