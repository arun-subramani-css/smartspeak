import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';

/**
 * ConfidenceCard: how confident the speaker comes across, from eyes, voice,
 * words and body. Pure renderer of fusion_report.confidence_report
 * (backend/app/services/confidence_score.py). Never part of the index.
 * Renders nothing for reports made before it existed.
 */

const LEVELS = {
  confident: { label: 'Comes across as confident', color: 'var(--good)' },
  mostly_confident: { label: 'Mostly confident', color: 'var(--warn)' },
  unsure: { label: 'Comes across as unsure', color: 'var(--bad)' },
};

const DRILL_NAMES = {
  eye_hold: 'eye-contact hold',
  pace_ladder: 'pace ladder',
  no_filler: 'no-filler minute',
  impromptu: 'impromptu answer',
};

const reading = (m) => (m.value == null ? '' : `${Math.round(m.value)}${m.unit}`);

function Reasons({ title, rows }) {
  if (!rows.length) return null;
  return (
    <div style={{ flex: '1 1 220px', minWidth: 0 }}>
      <h3 style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', margin: '0 0 4px' }}>{title}</h3>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
        {rows.map((m) => (
          <li key={m.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0' }}>
            <span>{m.label}</span>
            <span className="num" style={{ color: 'var(--text-muted)', textAlign: 'right' }}>{reading(m)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ConfidenceCard({ report }) {
  const [showMath, setShowMath] = useState(false);
  if (!report || typeof report.score !== 'number') return null;

  const level = LEVELS[report.level] || LEVELS.mostly_confident;
  const parts = report.parts || [];
  const measures = parts.flatMap((p) => p.measures || []);
  const pick = (keys) => (keys || []).map((k) => measures.find((m) => m.key === k)).filter(Boolean);
  const next = report.next_step;
  const missing = report.not_measured || [];

  return (
    <section className="panel print-break-avoid" aria-labelledby="confidence-heading" data-testid="confidence-card">
      <div className="pro-card-body">
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
            <span className="score-figure" data-testid="confidence-score">{Math.round(report.score)}</span>
            <span className="num" style={{ fontSize: 18, color: 'var(--text-muted)' }}>/100</span>
          </div>
          <div style={{ paddingBottom: 6 }}>
            <h2 id="confidence-heading" style={{ fontSize: 17, fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>
              Confidence score
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: 14, color: level.color, fontWeight: 500 }}>{level.label}</p>
          </div>
        </div>
        <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          An estimate of how confident you come across, not yet checked against audience ratings. It does not change
          your SmartSpeak Index.
        </p>

        <div className="component-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))' }}>
          {parts.map((p) => (
            <div key={p.key} className="component-cell" data-testid={`confidence-part-${p.key}`}>
              <span style={{ display: 'block', fontSize: 13, color: 'var(--text-muted)' }}>{p.label}</span>
              <strong className="num" style={{ display: 'block', fontSize: 22, fontWeight: 600, color: 'var(--text-primary)', margin: '4px 0' }}>
                {Math.round(p.score)}
              </strong>
              <span aria-hidden="true" style={{ display: 'block', height: 4, borderRadius: 2, background: 'var(--bg-subtle)', overflow: 'hidden' }}>
                <span style={{ display: 'block', height: '100%', width: `${p.score}%`, background: 'var(--accent)' }} />
              </span>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap', marginTop: 24 }}>
          <Reasons title="What helped" rows={pick(report.helped)} />
          <Reasons title="What lowered it" rows={pick(report.lowered)} />
        </div>

        {next && (
          <p style={{ margin: '16px 0 0', fontSize: 15, color: 'var(--text-primary)' }}>
            <strong style={{ fontWeight: 600 }}>Work on this next:</strong> {next.text}
            {DRILL_NAMES[next.drill_id] && (
              <>{' '}<Link to="/practice" className="no-print" style={{ color: 'var(--accent)' }}>Practice with the {DRILL_NAMES[next.drill_id]}</Link></>
            )}
          </p>
        )}

        {missing.length > 0 && (
          <p style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            Not measured in this video, so left out: {missing.join(', ').toLowerCase()}.
          </p>
        )}

        <button
          type="button"
          className="btn-light no-print"
          aria-expanded={showMath}
          onClick={() => setShowMath((v) => !v)}
          style={{ marginTop: 16 }}
        >
          <span>How confidence is calculated</span>
          {showMath ? <ChevronUp size={16} strokeWidth={1.5} /> : <ChevronDown size={16} strokeWidth={1.5} />}
        </button>
        {showMath && (
          <div style={{ overflowX: 'auto', marginTop: 12 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col" className="r">Reading</th>
                  <th scope="col" className="r">Score</th>
                  <th scope="col" className="r">Share</th>
                </tr>
              </thead>
              <tbody>
                {measures.map((m) => (
                  <tr key={m.key}>
                    <th scope="row">{m.label}</th>
                    <td className="r">{reading(m)}</td>
                    <td className="r">{Math.round(m.score)}</td>
                    <td className="r">{Math.round(m.weight * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

export default ConfidenceCard;
