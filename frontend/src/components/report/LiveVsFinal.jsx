import React from 'react';

/**
 * LiveVsFinal — what live practice estimated while the take was recorded,
 * next to what the full analysis found. Only shown for live takes (the
 * upload carried a live_estimate). Live scoring works on rough 3 s chunks
 * with a lighter speech model, so the gap tells the speaker how far to trust
 * the live numbers.
 */

const round = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);

export function buildRows(estimate, fusionReport, speechAnalysis, visualAnalysis) {
  const m = estimate?.metrics || {};
  const posture = visualAnalysis?.posture;
  return [
    { key: 'index', label: 'SmartSpeak Index', live: round(estimate?.smartspeak_index), final: round(fusionReport?.smartspeak_index), unit: '' },
    { key: 'wpm', label: 'Pace', live: round(m.wpm), final: round(speechAnalysis?.wpm_data?.overall_wpm), unit: ' wpm' },
    { key: 'fillers', label: 'Filler words', live: round(m.fillers), final: round(speechAnalysis?.filler_word_count), unit: '' },
    { key: 'eye', label: 'Eye contact', live: round(m.eye_contact), final: round(visualAnalysis?.eye_contact?.eye_contact_percentage), unit: '%' },
    {
      key: 'posture',
      label: 'Posture',
      live: round(m.posture),
      final: posture?.total_frames_analyzed ? round(posture.posture_score) : null,
      unit: '%',
    },
  ].filter((r) => r.live != null && r.final != null);
}

export function summaryLine(live, final) {
  const gap = live - final;
  if (Math.abs(gap) <= 3) return `The live estimate was within ${Math.abs(gap) || 0} point${Math.abs(gap) === 1 ? '' : 's'} of the final score.`;
  return `The live estimate was ${Math.abs(gap)} points ${gap > 0 ? 'higher' : 'lower'} than the final score.`;
}

const signed = (n, unit) => (n === 0 ? `0${unit}` : `${n > 0 ? '+' : '−'}${Math.abs(n)}${unit}`);

export function LiveVsFinal({ estimate, fusionReport, speechAnalysis, visualAnalysis }) {
  if (!estimate || !fusionReport) return null;
  const rows = buildRows(estimate, fusionReport, speechAnalysis, visualAnalysis);
  const index = rows.find((r) => r.key === 'index');
  if (!index) return null;

  return (
    <section className="panel print-break-avoid" aria-labelledby="live-vs-final-heading" data-testid="live-vs-final">
      <div className="pro-card-header">
        <div>
          <h2 id="live-vs-final-heading" className="section-title">Live estimate vs final score</h2>
          <p className="section-sub">
            {summaryLine(index.live, index.final)} Live practice scores short chunks as you speak; the final score
            comes from the full analysis of the whole take.
          </p>
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col" className="r">Live</th>
              <th scope="col" className="r">Final</th>
              <th scope="col" className="r">Difference</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="r">{r.live}{r.unit}</td>
                <td className="r" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{r.final}{r.unit}</td>
                <td className="r" style={{ color: 'var(--text-muted)' }}>{signed(r.live - r.final, r.unit === '%' ? ' pts' : r.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default LiveVsFinal;
