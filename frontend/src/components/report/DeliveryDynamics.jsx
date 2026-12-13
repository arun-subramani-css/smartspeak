import React from 'react';

/**
 * DeliveryDynamics — how the delivery moves over the talk, from
 * fusion_report.delivery_dynamics (backend/app/services/delivery_dynamics.py):
 * energy-curve peak placement, rhythm variety and momentum recovery after
 * pauses. Informational like vocal tension: not part of the index.
 * Renders nothing for legacy or very short sessions.
 */

// Where the backend wants the energy peak (PEAK_PLACEMENT_IDEAL).
const IDEAL_PEAK = 0.7;

function EnergyCurve({ curve, peakFraction }) {
  if (!Array.isArray(curve) || curve.length < 2) return null;
  const w = 600;
  const h = 96;
  const padX = 8;
  const padY = 10;
  const max = Math.max(...curve, 0.0001);
  const x = (i) => padX + (i * (w - padX * 2)) / (curve.length - 1);
  const y = (v) => h - padY - (v / max) * (h - padY * 2);
  const line = curve.map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(v)}`).join(' ');
  const area = `${line} L ${x(curve.length - 1)} ${h - padY} L ${x(0)} ${h - padY} Z`;
  const peakIdx = curve.indexOf(Math.max(...curve));
  const idealX = padX + IDEAL_PEAK * (w - padX * 2);

  return (
    <figure style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label={`Speaking energy across the talk; peak ${Math.round((peakFraction ?? peakIdx / (curve.length - 1)) * 100)}% through, ideal around ${Math.round(IDEAL_PEAK * 100)}%`}
      >
        <line x1={padX} x2={w - padX} y1={h - padY} y2={h - padY} stroke="var(--border-subtle)" strokeWidth="1" />
        <line x1={idealX} x2={idealX} y1={padY - 4} y2={h - padY} stroke="var(--border-dashed)" strokeWidth="1" strokeDasharray="3 4" />
        <path d={area} fill="var(--accent)" opacity="0.06" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(peakIdx)} cy={y(curve[peakIdx])} r="3.5" fill="var(--accent)" stroke="var(--bg-surface)" strokeWidth="1.5" />
      </svg>
      <figcaption style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
        <span>Start</span>
        <span>Dashed line: where energy should peak</span>
        <span>End</span>
      </figcaption>
    </figure>
  );
}

export function DeliveryDynamics({ fusionReport }) {
  const dd = fusionReport?.delivery_dynamics;
  if (!dd || !Array.isArray(dd.parts) || dd.parts.length === 0) return null;
  const energy = dd.energy_curve;

  return (
    <section className="panel print-break-avoid" aria-labelledby="dynamics-heading" data-testid="delivery-dynamics">
      <div className="pro-card-header">
        <div>
          <h2 id="dynamics-heading" className="section-title">Delivery over time</h2>
          <p className="section-sub">How your energy and pace moved through the talk. Not part of the SmartSpeak Index.</p>
        </div>
        {typeof dd.overall === 'number' && (
          <span className="num" style={{ fontSize: 22, fontWeight: 500, color: 'var(--text-primary)' }}>
            {Math.round(dd.overall)}
            <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>/100</span>
          </span>
        )}
      </div>
      <div className="pro-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {energy && <EnergyCurve curve={energy.curve} peakFraction={energy.peak_fraction} />}
        <ul style={{ listStyle: 'none' }}>
          {dd.parts.map((part, i) => (
            <li
              key={part.name}
              style={{
                display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 16, alignItems: 'baseline',
                padding: '12px 0', borderTop: i === 0 ? 'none' : '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-primary)' }}>{part.name}</div>
                <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 2 }}>{part.verdict}</p>
              </div>
              <span className="num" style={{ fontSize: 15, color: 'var(--text-primary)' }}>{Math.round(part.score)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default DeliveryDynamics;
