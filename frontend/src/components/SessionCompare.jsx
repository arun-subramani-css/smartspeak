import React, { useEffect, useState } from 'react';
import {
  TrendingUp, TrendingDown, Minus, X, Crosshair, CheckCircle2, ArrowRight, AlertTriangle,
} from 'lucide-react';
import { apiFetch } from '../api/client';

/**
 * SessionCompare — side-by-side comparison of two completed sessions.
 *
 * Score delta front and center, then one row per metric with old → new
 * values and a color-coded improved/regressed/same chip, plus the older
 * session's focus-goal progress between the two takes. Data comes from the
 * compare endpoint; the component only renders presentation.
 */

function DirectionChip({ direction }) {
  const meta = {
    improved: { color: 'var(--good)', Icon: TrendingUp, label: 'improved' },
    regressed: { color: 'var(--bad)', Icon: TrendingDown, label: 'regressed' },
  }[direction] || { color: 'var(--text-muted)', Icon: Minus, label: 'same' };
  const { Icon } = meta;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, color: meta.color }}>
      <Icon size={14} strokeWidth={1.5} /> {meta.label}
    </span>
  );
}

const fmtVal = (d, which) => {
  const v = d[which];
  if (v == null) return '–';
  const unit = d.unit || '';
  if (d.metric === 'wpm') return `${Math.round(v)}${unit}`;
  if (d.metric === 'longest_pause') return `${Number(v).toFixed(1)}${unit}`;
  if (d.metric === 'filler_ratio' || d.metric === 'eye_contact' || d.metric === 'posture' || d.metric === 'head_movement') {
    return `${Math.round(v)}${unit}`;
  }
  return `${v}`;
};

export function SessionCompare({ olderId, newerId, onOpenSession, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      try {
        const body = await apiFetch(`/api/v1/sessions/compare?older=${encodeURIComponent(olderId)}&newer=${encodeURIComponent(newerId)}`);
        if (!cancelled) setData(body);
      } catch (e) {
        if (!cancelled) setError(e.message || 'Could not load the comparison.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [olderId, newerId]);

  if (loading) {
    return (
      <div className="panel animate-fade-in" style={{ marginTop: 40 }}>
        <div className="pro-card-body" style={{ color: 'var(--text-secondary)' }}>
          <p>Building comparison…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="panel animate-fade-in" style={{ marginTop: 40 }}>
        <div className="pro-card-body">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--bad)', fontWeight: 500, marginBottom: 4 }}>
            <AlertTriangle size={16} strokeWidth={1.5} /> Comparison unavailable
          </div>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', marginBottom: 12 }}>{error}</p>
          {onClose && <button className="btn-light" onClick={onClose}>Close</button>}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { older, newer, score_delta, score_direction, deltas, focus_goal_progress } = data;
  const dirColor = score_direction === 'improved' ? 'var(--good)' : score_direction === 'regressed' ? 'var(--bad)' : 'var(--text-muted)';

  const ScoreButton = ({ session, label, strong }) => (
    <button
      type="button"
      onClick={() => onOpenSession && onOpenSession(session.session_id)}
      className="compare-score"
      title="Open this report"
    >
      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{label}</span>
      <span className="num" style={{ fontSize: 40, lineHeight: 1.1, fontWeight: 500, color: strong ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
        {Math.round(session.smartspeak_index ?? 0)}
      </span>
      <span style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {session.original_filename}
      </span>
    </button>
  );

  return (
    <div className="animate-fade-in print-break-avoid">
      <div className="page-head">
        <div>
          <h1 className="page-title">Session Comparison</h1>
          <p className="page-sub">How the newer take moved against the older one, metric by metric.</p>
        </div>
        {onClose && (
          <div className="page-actions">
            <button className="btn-light no-print" onClick={onClose} aria-label="Close comparison" style={{ height: 40 }}>
              <X size={16} strokeWidth={1.5} /> Close
            </button>
          </div>
        )}
      </div>

      <section className="panel" style={{ marginBottom: 24 }}>
        <div className="compare-hero">
          <ScoreButton session={older} label="Older take" />
          <div style={{ textAlign: 'center' }}>
            <ArrowRight size={20} strokeWidth={1.5} color="var(--text-muted)" />
            <div className="num" style={{ fontSize: 24, fontWeight: 500, color: dirColor }}>
              {score_delta > 0 ? '+' : ''}{score_delta}
            </div>
            <div style={{ fontSize: 13, color: dirColor }}>
              {score_direction}
            </div>
          </div>
          <ScoreButton session={newer} label="Newer take" strong />
        </div>

        {/* Focus-goal progress between the two sessions */}
        {focus_goal_progress && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
            padding: '12px 24px', borderTop: '1px solid var(--border-subtle)', fontSize: 14,
            color: 'var(--text-secondary)',
          }}>
            {focus_goal_progress.improved
              ? <CheckCircle2 size={16} strokeWidth={1.5} color="var(--good)" style={{ flexShrink: 0 }} />
              : <Crosshair size={16} strokeWidth={1.5} color="var(--warn)" style={{ flexShrink: 0 }} />}
            <span>
              <strong style={{ fontWeight: 500, color: 'var(--text-primary)' }}>Focus goal was {focus_goal_progress.goal_label.toLowerCase()}:</strong> {focus_goal_progress.summary}
            </span>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="pro-card-header">
          <h2 className="section-title">Metrics</h2>
        </div>
        {deltas.length > 0 ? (
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col" className="r">Before</th>
                <th scope="col" className="r">After</th>
                <th scope="col">Change</th>
                <th scope="col">What it means</th>
              </tr>
            </thead>
            <tbody>
              {deltas.map((d) => (
                <tr key={d.metric}>
                  <th scope="row">{d.label}</th>
                  <td className="r num" style={{ color: 'var(--text-muted)' }}>{fmtVal(d, 'older')}</td>
                  <td className="r num" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{fmtVal(d, 'newer')}</td>
                  <td><DirectionChip direction={d.direction} /></td>
                  <td style={{ color: 'var(--text-secondary)' }}>{d.verdict}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p style={{ fontSize: 14, color: 'var(--text-secondary)', padding: 24 }}>
            No comparable metrics — one of these sessions is missing analysis data.
          </p>
        )}
      </section>
    </div>
  );
}

export default SessionCompare;
