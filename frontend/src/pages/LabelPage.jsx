import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';

/**
 * LabelPage — /label: collect the human labels that retrain and check the
 * models. Two tasks, both keyboard-driven so a few hundred labels take
 * minutes, not hours:
 *   Posture     — one sampled frame at a time: Good (G), Poor (P), Skip (S).
 *   Confidence  — a 10-second clip: Low (1), Neutral (2), Confident (3), Skip (S).
 * Frames and clips rotate across profiles so the data covers many people.
 * Progress against each target comes from /api/v1/labeling/stats.
 */

const TASKS = [
  { key: 'posture', label: 'Posture frames' },
  { key: 'confidence', label: 'Confidence clips' },
];

function Progress({ stats }) {
  if (!stats) return null;
  const rows = [
    ['Rated takes', stats.rated_takes, 'From the "How did this take feel?" card on each report'],
    ['Posture frames', stats.posture_frames, 'Good or Poor'],
    ['Confidence clips', stats.confidence_clips, 'Low, Neutral or Confident'],
  ];
  return (
    <div className="progress-list" data-testid="label-progress">
      {rows.map(([name, s, hint]) => {
        const pct = Math.min(100, Math.round((100 * s.items) / s.target.items));
        return (
          <div key={name}>
            <div className="stat-label">{name}</div>
            <div className="stat-value" style={{ fontSize: 22 }}>
              {s.items}<span style={{ fontSize: 14, color: 'var(--text-muted)' }}> / {s.target.items}</span>
            </div>
            <div className="stat-meta">{s.people} of {s.target.people} people. {hint}</div>
            <div className="pro-progress-bg" style={{ marginTop: 8 }} aria-hidden="true">
              <div className="pro-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ChoiceButton({ hotkey, children, onClick, disabled }) {
  return (
    <button type="button" className="btn-light" onClick={onClick} disabled={disabled}>
      <span>{children}</span>
      <span className="kbd" aria-hidden="true">{hotkey}</span>
    </button>
  );
}

function PostureTask({ onSaved }) {
  const [queue, setQueue] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await apiFetch('/api/v1/labeling/posture/next?count=12');
      setQueue(data.items || []);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const current = queue && queue[0];

  const save = useCallback(async (label) => {
    if (!current || busy) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/labeling/posture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: current.session_id, frame: current.frame, label }),
      });
      const rest = queue.slice(1);
      if (rest.length === 0) await load(); else setQueue(rest);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [busy, current, load, onSaved, queue]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest && e.target.closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      if (k === 'g') save('good');
      else if (k === 'p') save('poor');
      else if (k === 's') save('skip');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  if (error) return <p role="alert" style={{ color: 'var(--bad)', fontSize: 14 }}>{error}</p>;
  if (!queue) return <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>Loading frames…</p>;
  if (!current) {
    return (
      <p style={{ color: 'var(--text-secondary)', fontSize: 15 }}>
        No unlabeled frames left. Analyze more recordings, ideally from other people, to get new ones.
      </p>
    );
  }

  return (
    <div className="label-stage">
      <img className="label-media" src={current.url} alt="Frame to label for posture" />
      <div>
        <h2 className="section-title">Is this posture upright?</h2>
        <p className="section-sub" style={{ marginBottom: 16 }}>
          Good: shoulders level and back straight, sitting or standing. Poor: slouched, leaning or hunched.
          Skip when no upper body is visible.
        </p>
        <div className="label-choices">
          <ChoiceButton hotkey="G" onClick={() => save('good')} disabled={busy}>Good posture</ChoiceButton>
          <ChoiceButton hotkey="P" onClick={() => save('poor')} disabled={busy}>Poor posture</ChoiceButton>
          <ChoiceButton hotkey="S" onClick={() => save('skip')} disabled={busy}>Skip</ChoiceButton>
        </div>
        <p className="num" style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 12 }}>
          {queue.length} in this batch
        </p>
      </div>
    </div>
  );
}

function ConfidenceTask({ onSaved }) {
  const [item, setItem] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch('/api/v1/labeling/confidence/next');
      setItem(data.item || null);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const play = () => {
    const v = videoRef.current;
    if (!v || !item) return;
    v.currentTime = item.start;
    v.play().catch(() => {});
  };

  const save = useCallback(async (label) => {
    if (!item || busy) return;
    setBusy(true);
    try {
      await apiFetch('/api/v1/labeling/confidence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: item.session_id, start: item.start, end: item.end, label }),
      });
      onSaved();
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [busy, item, load, onSaved]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest && e.target.closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      if (k === '1') save('low');
      else if (k === '2') save('neutral');
      else if (k === '3') save('confident');
      else if (k === 's') save('skip');
      else if (k === 'r') play();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (error) return <p role="alert" style={{ color: 'var(--bad)', fontSize: 14 }}>{error}</p>;
  if (item === undefined) return <p style={{ color: 'var(--text-muted)', fontSize: 14 }}>Loading a clip…</p>;
  if (item === null) {
    return (
      <p style={{ color: 'var(--text-secondary)', fontSize: 15 }}>
        No unlabeled clips left. Clips come from recordings whose video is still stored.
      </p>
    );
  }

  return (
    <div className="label-stage">
      <video
        key={`${item.session_id}-${item.start}`}
        ref={videoRef}
        className="label-media"
        src={item.video_url}
        preload="auto"
        controls
        onLoadedMetadata={play}
        onTimeUpdate={(e) => { if (e.currentTarget.currentTime >= item.end) e.currentTarget.pause(); }}
      />
      <div>
        <h2 className="section-title">How confident does the speaker look and sound?</h2>
        <p className="section-sub" style={{ marginBottom: 16 }}>
          Judge these 10 seconds only (from <span className="num">{Math.floor(item.start / 60)}:{String(Math.floor(item.start % 60)).padStart(2, '0')}</span>).
          Press R to replay.
        </p>
        <div className="label-choices">
          <ChoiceButton hotkey="1" onClick={() => save('low')} disabled={busy}>Low confidence</ChoiceButton>
          <ChoiceButton hotkey="2" onClick={() => save('neutral')} disabled={busy}>Neutral</ChoiceButton>
          <ChoiceButton hotkey="3" onClick={() => save('confident')} disabled={busy}>Confident</ChoiceButton>
          <ChoiceButton hotkey="S" onClick={() => save('skip')} disabled={busy}>Skip</ChoiceButton>
        </div>
      </div>
    </div>
  );
}

export function LabelPage() {
  const [task, setTask] = useState('posture');
  const [stats, setStats] = useState(null);

  const refreshStats = useCallback(() => {
    apiFetch('/api/v1/labeling/stats').then(setStats).catch(() => {});
  }, []);

  useEffect(() => { refreshStats(); }, [refreshStats]);

  return (
    <div className="animate-fade-in">
      <div className="page-head">
        <div>
          <h1 className="page-title">Label data</h1>
          <p className="page-sub">
            Your labels retrain the posture and confidence models and check the vocal tension score.
            Everything stays on this computer. Labels from many different people matter more than many from one.
          </p>
        </div>
        <div role="group" aria-label="Labeling task" className="page-actions" style={{ gap: 2, padding: 2, borderRadius: 8, background: 'var(--bg-subtle)' }}>
          {TASKS.map((t) => (
            <button key={t.key} type="button" className="seg-btn" aria-pressed={task === t.key} onClick={() => setTask(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <Progress stats={stats} />

      <section className="panel" style={{ padding: 24 }}>
        {task === 'posture'
          ? <PostureTask onSaved={refreshStats} />
          : <ConfidenceTask onSaved={refreshStats} />}
      </section>
    </div>
  );
}

export default LabelPage;
