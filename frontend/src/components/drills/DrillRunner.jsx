import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Play, Square, RotateCcw, FileVideo, AlertCircle } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useLiveSession, fmtClock } from '../../live/useLiveSession';
import { LiveStage } from '../../live/LiveStage';
import { DrillReadout } from './DrillReadout';

/**
 * DrillRunner — one attempt at a practice drill.
 *   intro -> (impromptu: question + prep countdown) -> live (auto-stops at the
 *   drill's duration) -> result (saved automatically; personal best flagged).
 * Impromptu answers can also be sent for the full report.
 */

export const localDate = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const RECENT_QUESTIONS_KEY = 'smartspeak.recentQuestions';

function resultLines(drill, p) {
  if (!p) return [];
  switch (drill.id) {
    case 'no_filler':
      return [
        ['Clean time', `${Math.floor(p.clean_seconds)}s of ${drill.duration}s`],
        ['Fillers', p.fillers],
        ['Words', p.words],
      ];
    case 'pace_ladder':
      return (p.stages || []).map((s) => [`${s.target} WPM stage`, s.wpm == null ? '–' : `${Math.round(s.wpm)} WPM${s.in_band ? ', on target' : ''}`]);
    case 'eye_hold':
      return [['Eye contact', `${Math.round(p.eye_contact)}%`], ['Longest hold', `${Math.floor(p.longest_hold)}s`]];
    default:
      return [
        ['Spoken', `${Math.floor(p.spoke_seconds)}s`],
        ['Live score', p.live_index != null ? Math.round(p.live_index) : '–'],
        ['Fillers', p.fillers ?? 0],
      ];
  }
}

export function DrillRunner({ drill, profileId, onExit, onSaved }) {
  const navigate = useNavigate();
  const live = useLiveSession({ filePrefix: `drill-${drill.id}` });
  const [stage, setStage] = useState('intro'); // intro | prep | run | result
  const [question, setQuestion] = useState(null);
  const [prepLeft, setPrepLeft] = useState(drill.prep_seconds || 0);
  const [outcome, setOutcome] = useState(null); // { progress, saved, personalBest, previousBest, file }
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const stoppingRef = useRef(false);

  const progress = live.snapshot?.drill || null;
  const remaining = drill.duration - live.elapsed;

  const beginLive = (q) => {
    stoppingRef.current = false;
    setStage('run');
    live.start({ drill: q ? { id: drill.id, question: q.text } : { id: drill.id } });
  };

  const begin = async () => {
    setOutcome(null);
    setUploadError('');
    if (drill.id !== 'impromptu') {
      beginLive(null);
      return;
    }
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem(RECENT_QUESTIONS_KEY) || '[]'); } catch { /* ignore */ }
    const q = await apiFetch(`/api/v1/drills/question?exclude=${encodeURIComponent(recent.join(','))}`);
    localStorage.setItem(RECENT_QUESTIONS_KEY, JSON.stringify([q.id, ...recent].slice(0, 15)));
    setQuestion(q);
    setPrepLeft(drill.prep_seconds || 30);
    setStage('prep');
  };

  // Impromptu prep countdown, then go live with the question.
  useEffect(() => {
    if (stage !== 'prep') return undefined;
    if (prepLeft <= 0) {
      beginLive(question);
      return undefined;
    }
    const t = setTimeout(() => setPrepLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [stage, prepLeft]); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    const { file, final } = await live.stop();
    const p = final?.drill || live.snapshot?.drill || null;
    let saved = null;
    if (p && profileId) {
      try {
        saved = await apiFetch('/api/v1/drills/results', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profile_id: profileId,
            drill_id: drill.id,
            score: p.score,
            passed: p.passed,
            duration: Math.min(600, p.elapsed || 0),
            local_date: localDate(),
            question: question?.text,
            details: Object.fromEntries(Object.entries(p).filter(([k]) => !['id', 'title', 'question'].includes(k))),
          }),
        });
        if (onSaved) onSaved();
      } catch {
        saved = null;
      }
    }
    setOutcome({ progress: p, saved: Boolean(saved), personalBest: saved?.personal_best, previousBest: saved?.previous_best, file });
    setStage('result');
  };

  // Auto-stop when the drill's time is up.
  useEffect(() => {
    if (stage === 'run' && live.phase === 'live' && remaining <= 0) finish();
  }, [stage, live.phase, remaining]); // eslint-disable-line react-hooks/exhaustive-deps

  const fullReport = async () => {
    if (!outcome?.file) return;
    setUploading(true);
    setUploadError('');
    try {
      const form = new FormData();
      form.append('video', outcome.file);
      if (profileId) form.append('profile_id', profileId);
      const res = await apiFetch('/api/v1/upload', { method: 'POST', body: form, timeoutMs: 120000 });
      navigate(`/analysis/${res.session_id}`);
    } catch (e) {
      setUploadError(e.message || 'Upload failed.');
      setUploading(false);
    }
  };

  const back = () => {
    live.cancel();
    onExit();
  };

  const header = (
    <div className="page-head" style={{ paddingTop: 24 }}>
      <div>
        <button type="button" className="btn-quiet" onClick={back} style={{ marginBottom: 8 }}>
          <ArrowLeft size={16} strokeWidth={1.5} /> All drills
        </button>
        <h1 className="page-title">{drill.title}</h1>
        <p className="page-sub">{drill.summary}</p>
      </div>
    </div>
  );

  if (stage === 'intro') {
    return (
      <div className="animate-fade-in">
        {header}
        <section className="panel" style={{ padding: 24, maxWidth: 720 }}>
          <h2 className="section-title" style={{ fontSize: 15 }}>How it works</h2>
          <p style={{ fontSize: 15, color: 'var(--text-secondary)', marginTop: 4 }}>{drill.how}</p>
          <p style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 12 }}>
            To pass: {drill.pass_rule} Runs for <span className="num">{fmtClock(drill.duration)}</span>
            {drill.prep_seconds ? ` after ${drill.prep_seconds} seconds to think` : ''}, then stops by itself.
          </p>
          {live.phase === 'error' && (
            <p role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--bad)', fontSize: 14, marginTop: 12 }}>
              <AlertCircle size={16} strokeWidth={1.5} /> {live.error}
            </p>
          )}
          <button type="button" className="btn-primary" onClick={begin} style={{ marginTop: 20 }} disabled={!profileId}>
            <Play size={16} strokeWidth={1.5} />
            {drill.id === 'impromptu' ? 'Get my question' : 'Start the drill'}
          </button>
          {!profileId && <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 8 }}>Select a profile in the header first.</p>}
        </section>
      </div>
    );
  }

  if (stage === 'prep') {
    return (
      <div className="animate-fade-in">
        {header}
        <section className="panel prep-card" aria-live="polite">
          <p className="prep-category">{question?.category}</p>
          <p className="prep-question" data-testid="impromptu-question">{question?.text}</p>
          <p className="prep-timer">
            Think it over: <span className="num">{prepLeft}s</span>
          </p>
          <button type="button" className="btn-light" onClick={() => setPrepLeft(0)}>I'm ready, start now</button>
        </section>
      </div>
    );
  }

  if (stage === 'run') {
    if (live.phase === 'error') {
      return (
        <div className="animate-fade-in">
          {header}
          <p role="alert" style={{ color: 'var(--bad)', fontSize: 14 }}>{live.error}</p>
          <button type="button" className="btn-light" onClick={() => setStage('intro')} style={{ marginTop: 12 }}>Back</button>
        </div>
      );
    }
    return (
      <div className="animate-fade-in">
        {header}
        {question && <p className="prep-question" style={{ fontSize: 18, marginBottom: 16 }}>{question.text}</p>}
        <div className="live-layout">
          <div>
            <LiveStage live={live} countdown={live.phase === 'live' ? remaining : null} />
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" className="btn-light" onClick={finish} disabled={live.phase !== 'live'} style={{ height: 40 }}>
                <Square size={16} strokeWidth={1.5} /> Finish early
              </button>
            </div>
          </div>
          <DrillReadout drillId={drill.id} progress={progress} />
        </div>
      </div>
    );
  }

  const p = outcome?.progress;
  return (
    <div className="animate-fade-in">
      {header}
      <section className="panel drill-result" aria-labelledby="drill-result-heading">
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 16, flexWrap: 'wrap' }}>
          <span className="score-figure" data-testid="drill-score">{p ? p.score : '–'}</span>
          <div>
            <h2 id="drill-result-heading" style={{ fontSize: 17, fontWeight: 600 }}>
              {p == null ? 'No result' : p.passed ? 'Passed' : 'Not yet'}
            </h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              {outcome?.personalBest
                ? (outcome.previousBest == null ? 'First attempt recorded.' : `New personal best, up from ${outcome.previousBest}.`)
                : outcome?.saved ? `Your best is still ${outcome.previousBest}.` : p ? 'Result not saved.' : 'Nothing was measured. Check your camera and microphone.'}
            </p>
          </div>
        </div>
        {question && <p style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 12 }}>Question: {question.text}</p>}
        <dl className="detail-list" style={{ marginTop: 16 }}>
          {resultLines(drill, p).map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd className="num">{v}</dd></div>
          ))}
        </dl>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 20 }}>
          <button type="button" className="btn-primary" onClick={begin}>
            <RotateCcw size={16} strokeWidth={1.5} /> Try again
          </button>
          {drill.id === 'impromptu' && outcome?.file && (
            <button type="button" className="btn-light" onClick={fullReport} disabled={uploading} style={{ height: 40 }}>
              <FileVideo size={16} strokeWidth={1.5} /> {uploading ? 'Uploading…' : 'Get the full report'}
            </button>
          )}
          <button type="button" className="btn-light" onClick={onExit} style={{ height: 40 }}>All drills</button>
        </div>
        {drill.id === 'impromptu' && !outcome?.file && (
          <p role="status" style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 12 }}>
            The camera recording came out empty, so there is no full report for this answer.
          </p>
        )}
        {uploadError && <p role="alert" style={{ color: 'var(--bad)', fontSize: 14, marginTop: 8 }}>{uploadError}</p>}
      </section>
    </div>
  );
}

export default DrillRunner;
