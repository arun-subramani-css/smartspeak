import React, { useState } from 'react';
import { Calculator, ChevronDown, ChevronUp } from 'lucide-react';

/**
 * "How is this calculated?" — expandable panel placed directly below the
 * Overall Performance Score and its component breakdown.
 *
 * The panel is a pure renderer of `fusion_report.score_breakdown`, which the
 * backend builds inside compute_composite_scores (the production scoring
 * implementation). Every weight, input, formula, gating decision, re-weight
 * and grade threshold shown here comes from that payload — the frontend
 * never re-implements or hardcodes any part of the scoring math.
 */
const COMPONENT_ORDER = [
  { key: 'verbal', title: 'Verbal Score' },
  { key: 'non_verbal', title: 'Non-Verbal Score' },
  { key: 'confidence', title: 'ML Confidence Score' },
];

function fmtVal(v) {
  if (v === null || v === undefined) return '—';
  if (Array.isArray(v)) return v.map(fmtVal).join(' to ');
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return String(v);
    return String(Math.round(v * 100) / 100);
  }
  return String(v);
}

function pct(w) {
  if (typeof w !== 'number') return '';
  const p = Math.round(w * 1000) / 10;
  return `${p % 1 === 0 ? p.toFixed(0) : p}%`;
}

function InputsList({ inputs }) {
  const entries = Object.entries(inputs || {}).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
      {entries.map(([k, v]) => (
        <span key={k} style={{
          fontSize: '0.68rem',
          padding: '2px 8px',
          borderRadius: '999px',
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border-subtle)',
          color: 'var(--text-secondary)',
          fontFamily: 'var(--font-mono)',
          fontWeight: 600,
        }}>
          {`${k.replace(/_/g, ' ')}: ${fmtVal(v)}`}
        </span>
      ))}
    </div>
  );
}

function SubScoreRow({ sub }) {
  return (
    <div style={{
      padding: '8px 10px',
      borderRadius: '8px',
      background: 'var(--bg-subtle)',
      border: '1px solid var(--border-subtle)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '0.8rem', color: 'var(--text-primary)' }}>{sub.label}</strong>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
          weight {pct(sub.weight)} → <strong style={{ color: 'var(--green)' }}>{fmtVal(sub.score)}</strong>
        </span>
      </div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '4px' }}>
        {sub.formula}
      </div>
      <InputsList inputs={sub.inputs} />
    </div>
  );
}

function ComponentSection({ title, section }) {
  if (!section) return null;
  // Confidence carries an explicit `included` flag (it can be gated even
  // when the analysis exists); verbal/non-verbal are included when available.
  const included = typeof section.included === 'boolean' ? section.included : Boolean(section.available);
  return (
    <div style={{ marginBottom: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>{title}</strong>
        <span style={{
          fontSize: '0.68rem', padding: '2px 8px', borderRadius: '999px',
          background: 'var(--accent-light)', border: '1px solid var(--accent-border)',
          color: 'var(--accent-contrast)', fontWeight: 700,
        }}>
          weight in index: {included ? pct(section.weight) : '0% (excluded)'}
        </span>
        {typeof section.value === 'number' && (
          <span style={{ fontSize: '0.8rem', color: 'var(--green)', fontWeight: 700 }}>
            {fmtVal(section.value)} / 100
          </span>
        )}
      </div>

      {!section.available && (
        <p style={{ fontSize: '0.75rem', color: 'var(--amber)', margin: '6px 0 0' }}>{section.reason}</p>
      )}

      {section.aggregation && (
        <div style={{
          fontSize: '0.74rem', margin: '6px 0', padding: '6px 8px',
          background: 'var(--accent-light)', border: '1px solid var(--accent-border)',
          borderRadius: '6px', color: 'var(--accent-contrast)', fontFamily: 'var(--font-mono)',
        }}>
          {section.aggregation}
        </div>
      )}

      {/* Confidence-specific detail: gating status, criteria, raw inputs */}
      {section.status && (
        <div style={{ fontSize: '0.75rem', margin: '6px 0', color: 'var(--text-secondary)' }}>
          <span style={{
            padding: '2px 8px', borderRadius: '999px', fontWeight: 700,
            background: section.status === 'gated' ? '#fffbeb' : '#f0fdf4',
            border: `1px solid ${section.status === 'gated' ? '#fde68a' : '#bbf7d0'}`,
            color: section.status === 'gated' ? '#b45309' : '#15803d',
          }}>
            {section.status === 'gated' ? 'Excluded by reliability gate' : section.status}
          </span>
          <span style={{ marginLeft: '8px' }}>{section.reason}</span>
          {typeof section.raw_score === 'number' && (
            <div style={{ marginTop: '4px' }}>
              Raw model output before gating: <strong>{fmtVal(section.raw_score)}</strong>
            </div>
          )}
        </div>
      )}
      {section.gating_criteria && section.status === 'gated' && (
        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', margin: '4px 0' }}>
          Criteria: {section.gating_criteria}
        </div>
      )}
      {section.formula && (
        <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', margin: '4px 0' }}>
          {section.formula}
        </div>
      )}
      <InputsList inputs={section.inputs} />

      {Array.isArray(section.sub_scores) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
          {section.sub_scores.map((sub) => <SubScoreRow key={sub.key} sub={sub} />)}
        </div>
      )}
    </div>
  );
}

export function ScoreBreakdownPanel({ breakdown }) {
  const [open, setOpen] = useState(false);

  if (!breakdown || !breakdown.fusion) return null;

  const { fusion, grade } = breakdown;

  return (
    <div style={{
      marginTop: '16px',
      paddingTop: '14px',
      borderTop: '1px solid var(--border-subtle)',
    }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="btn-light no-print"
        style={{ fontSize: '0.82rem', fontWeight: 700 }}
      >
        <Calculator size={15} />
        <span>How is this calculated?</span>
        {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>

      {open && (
        <div
          data-testid="score-breakdown-panel"
          style={{
            marginTop: '12px',
            padding: '16px',
            borderRadius: '12px',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)',
            fontSize: '0.8rem',
            lineHeight: 1.55,
          }}
        >
          {COMPONENT_ORDER.map(({ key, title }) => (
            <ComponentSection key={key} title={title} section={breakdown[key]} />
          ))}

          {/* Final weighted fusion */}
          <div style={{ marginBottom: '14px' }}>
            <strong style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>Final weighted fusion</strong>
            <div style={{
              fontSize: '0.76rem', margin: '6px 0', padding: '6px 8px',
              background: '#f0fdf4', border: '1px solid #bbf7d0',
              borderRadius: '6px', color: '#15803d', fontFamily: 'var(--font-mono)', fontWeight: 700,
            }}>
              {`${fusion.formula} = ${fmtVal(fusion.value)}`}
            </div>

            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
              <thead>
                <tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}>
                  <th style={{ padding: '4px 6px', fontWeight: 700 }}>Component</th>
                  <th style={{ padding: '4px 6px', fontWeight: 700 }}>Nominal weight</th>
                  <th style={{ padding: '4px 6px', fontWeight: 700 }}>Score</th>
                  <th style={{ padding: '4px 6px', fontWeight: 700 }}>Effective weight</th>
                </tr>
              </thead>
              <tbody>
                {fusion.components.map((c) => (
                  <tr key={c.key} style={{ borderTop: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '5px 6px', color: 'var(--text-primary)' }}>
                      {c.label}
                      {!c.included && (
                        <div style={{ fontSize: '0.68rem', color: 'var(--amber)' }}>
                          {c.excluded_reason}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '5px 6px' }}>{pct(c.weight)}</td>
                    <td style={{ padding: '5px 6px' }}>{c.included ? fmtVal(c.score) : '—'}</td>
                    <td style={{ padding: '5px 6px' }}>{c.included ? pct(c.effective_weight) : '0%'}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '8px' }}>
              {`Total included weight: ${fmtVal(fusion.total_weight)}`}
              {fusion.reweighted && (
                <> — missing or gated components are omitted and their weight is proportionally re-weighted across the remaining components (normalization by total included weight).</>
              )}
            </div>
          </div>

          {/* Grade mapping */}
          {grade && (
            <div>
              <strong style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>Index → grade mapping</strong>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', margin: '6px 0' }}>
                {grade.mapping}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {(grade.thresholds || []).map((t) => (
                  <span key={t.grade} style={{
                    fontSize: '0.72rem', padding: '3px 9px', borderRadius: '999px',
                    background: t.grade === grade.grade ? '#f0fdf4' : 'var(--bg-surface)',
                    border: `1px solid ${t.grade === grade.grade ? '#bbf7d0' : 'var(--border-subtle)'}`,
                    color: t.grade === grade.grade ? '#15803d' : 'var(--text-secondary)',
                    fontWeight: t.grade === grade.grade ? 700 : 500,
                  }}>
                    {t.grade}: ≥ {fmtVal(t.min)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {breakdown.note && (
            <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: '12px 0 0' }}>
              {breakdown.note}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default ScoreBreakdownPanel;
