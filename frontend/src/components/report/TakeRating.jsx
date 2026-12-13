import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';

/**
 * TakeRating — "How did this take feel?" Two optional 1-5 ratings saved with
 * the session. They are the ground truth used to check the vocal tension
 * score (scripts/calibrate_vocal_tension.py); they change nothing in the
 * report. A self-rating can be changed; someone watching can add their own.
 */

const SCALES = [
  { key: 'felt_tension', label: 'How tense did it feel?', low: 'Calm', high: 'Very tense', observerLabel: 'How tense did they sound?' },
  { key: 'felt_confidence', label: 'How confident did you come across?', low: 'Unsure', high: 'Very confident', observerLabel: 'How confident did they look?' },
];

function Scale({ scale, value, onChange, observer }) {
  const name = `${scale.key}-${observer ? 'observer' : 'self'}`;
  return (
    <fieldset className="rating-scale">
      <legend>{observer ? scale.observerLabel : scale.label}</legend>
      <div className="rating-options" role="radiogroup" aria-label={observer ? scale.observerLabel : scale.label}>
        <span className="rating-end">{scale.low}</span>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={`rating-option${value === n ? ' is-on' : ''}`}>
            <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} />
            <span className="num">{n}</span>
          </label>
        ))}
        <span className="rating-end">{scale.high}</span>
      </div>
    </fieldset>
  );
}

export function TakeRating({ sessionId }) {
  const [observer, setObserver] = useState(false);
  const [values, setValues] = useState({});
  const [observerName, setObserverName] = useState('');
  const [saved, setSaved] = useState(null); // latest saved self rating
  const [observerCount, setObserverCount] = useState(0);
  const [state, setState] = useState('idle'); // idle | saving | error

  useEffect(() => {
    let cancelled = false;
    apiFetch(`/api/v1/sessions/${sessionId}/ratings`)
      .then((data) => {
        if (cancelled) return;
        const ratings = data.ratings || [];
        const self = ratings.find((r) => r.rater === 'self') || null;
        setSaved(self);
        setObserverCount(ratings.filter((r) => r.rater === 'observer').length);
        if (self) setValues({ felt_tension: self.felt_tension, felt_confidence: self.felt_confidence });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [sessionId]);

  const submit = async () => {
    setState('saving');
    try {
      const body = { ...values, rater: observer ? 'observer' : 'self' };
      if (observer && observerName.trim()) body.rater_name = observerName.trim();
      const data = await apiFetch(`/api/v1/sessions/${sessionId}/ratings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const ratings = data.ratings || [];
      setSaved(ratings.find((r) => r.rater === 'self') || null);
      setObserverCount(ratings.filter((r) => r.rater === 'observer').length);
      if (observer) { setValues({}); setObserverName(''); setObserver(false); }
      setState('idle');
    } catch {
      setState('error');
    }
  };

  const canSave = values.felt_tension != null || values.felt_confidence != null;

  return (
    <section className="panel print-break-avoid no-print" aria-labelledby="take-rating-heading" data-testid="take-rating">
      <div className="pro-card-header">
        <div>
          <h2 id="take-rating-heading" className="section-title">How did this take feel?</h2>
          <p className="section-sub">
            Optional. Your answers stay on this computer and help check how well the voice measures match how talks really feel.
          </p>
        </div>
        <div role="group" aria-label="Who is rating" style={{ display: 'inline-flex', gap: 2, padding: 2, borderRadius: 8, background: 'var(--bg-subtle)' }}>
          {[[false, 'Me'], [true, 'Someone watching']].map(([obs, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={observer === obs}
              onClick={() => { setObserver(obs); setValues(obs ? {} : { felt_tension: saved?.felt_tension, felt_confidence: saved?.felt_confidence }); }}
              className="seg-btn"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="pro-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {SCALES.map((scale) => (
          <Scale
            key={scale.key}
            scale={scale}
            observer={observer}
            value={values[scale.key] ?? null}
            onChange={(n) => setValues((v) => ({ ...v, [scale.key]: n }))}
          />
        ))}
        {observer && (
          <label style={{ fontSize: 14, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 8 }}>
            Their name (optional)
            <input
              value={observerName}
              onChange={(e) => setObserverName(e.target.value)}
              maxLength={40}
              style={{ height: 32, padding: '0 10px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
            />
          </label>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" className="btn-primary" onClick={submit} disabled={!canSave || state === 'saving'} style={{ height: 36 }}>
            {state === 'saving' ? 'Saving…' : observer ? 'Save their rating' : saved ? 'Update my rating' : 'Save my rating'}
          </button>
          <span role="status" style={{ fontSize: 13, color: state === 'error' ? 'var(--bad)' : 'var(--text-muted)' }}>
            {state === 'error'
              ? 'Could not save. Check that the backend is running.'
              : [saved && 'Your rating is saved', observerCount > 0 && `${observerCount} rating${observerCount === 1 ? '' : 's'} from people watching`].filter(Boolean).join('. ')}
          </span>
        </div>
      </div>
    </section>
  );
}

export default TakeRating;
