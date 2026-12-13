import React, { useEffect, useRef, useState } from 'react';
import { Radio, Square, AlertCircle, Loader2 } from 'lucide-react';

/**
 * LivePractice — record a take while SmartSpeak analyzes it as you speak.
 *
 * The camera stream is used three ways at once:
 *   1. MediaRecorder keeps the full take, which is uploaded at the end so the
 *      normal pipeline produces the complete report;
 *   2. ~4 frames per second are sent as small JPEGs over /api/v1/live/ws;
 *   3. microphone audio is resampled to 16 kHz and sent in 3-second chunks.
 * The backend answers with running snapshots (score, metrics, transcript,
 * mistakes, nudges) rendered by LivePanel. Everything stays on this computer.
 */

const FRAME_INTERVAL_MS = 250;
const FRAME_WIDTH = 480;
const AUDIO_RATE = 16000;
const AUDIO_CHUNK_SECONDS = 3;
const FINAL_TIMEOUT_MS = 8000;

const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function pickMimeType() {
  const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  for (const type of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function floatToPcm16(samples) {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out.buffer;
}

// Collects microphone samples on the audio thread and posts them in blocks.
const WORKLET_SOURCE = `
class Collector extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('smartspeak-collector', Collector);
`;

export function liveSocketUrl(loc = window.location) {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/api/v1/live/ws`;
}

/** Presentational: one live snapshot. Exported for tests. */
export function LivePanel({ snapshot, phase }) {
  const s = snapshot || {};
  const m = s.metrics || {};
  const fillerSet = new Set((s.filler_times || []).map((t) => Number(t).toFixed(2)));
  const rows = [
    ['Pace now', m.current_wpm != null ? `${Math.round(m.current_wpm)} WPM` : '–', 'Aim for 130–160'],
    ['Filler words', m.fillers ?? '–', null],
    ['Long pauses', m.long_pauses ?? '–', null],
    ['Eye contact', m.eye_contact != null ? `${Math.round(m.eye_contact)}%` : '–', null],
    ['Posture', m.posture != null ? `${Math.round(m.posture)}%` : '–', null],
    ['Head stability', m.head_stability != null ? `${Math.round(m.head_stability)}%` : '–', null],
  ];

  return (
    <div className="live-panel" aria-live="polite">
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
          <span className="score-figure" data-testid="live-score">
            {s.smartspeak_index != null ? Math.round(s.smartspeak_index) : '–'}
          </span>
          <span className="num" style={{ fontSize: 18, color: 'var(--text-muted)' }}>/100</span>
        </div>
        <div style={{ paddingBottom: 6 }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>Live score</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            {s.grade ? `${s.grade} so far` : phase === 'live' ? 'Starts once you speak' : 'Estimate while you speak'}
          </div>
        </div>
      </div>

      <dl className="live-metrics">
        {rows.map(([label, value, hint]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
            {hint && <dd className="live-hint">{hint}</dd>}
          </div>
        ))}
      </dl>

      <div>
        <h3 className="metric-title" style={{ fontSize: 14 }}>What you said</h3>
        <p className="live-transcript">
          {(s.transcript_tail || []).length === 0 && <span style={{ color: 'var(--text-muted)' }}>Your words appear here a few seconds after you say them.</span>}
          {(s.transcript_tail || []).map((w, i) => (
            <span
              key={`${w.start}-${i}`}
              style={fillerSet.has(Number(w.start).toFixed(2)) ? { borderBottom: '2px solid var(--warn)' } : undefined}
            >
              {w.word}{' '}
            </span>
          ))}
        </p>
      </div>

      <div>
        <h3 className="metric-title" style={{ fontSize: 14 }}>Latest notes</h3>
        {(s.mistakes || []).length === 0 ? (
          <p style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 4 }}>Nothing flagged yet.</p>
        ) : (
          <ul className="note-list" style={{ marginTop: 4 }}>
            {s.mistakes.slice(0, 5).map((mk, i) => (
              <li key={`${mk.timestamp}-${i}`}>
                <div className="note-row">
                  <span className="timecode">{fmtClock(mk.timestamp)}</span>
                  <span className="dot" style={{ background: mk.severity === 'high' ? 'var(--bad)' : mk.severity === 'medium' ? 'var(--warn)' : 'var(--text-muted)' }} />
                  <span style={{ flex: 1, minWidth: 0 }}>{mk.description}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function LivePractice({ onRecordingReady, onCancel, onCameraUnavailable }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const wsRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const audioCtxRef = useRef(null);
  const audioBufRef = useRef([]);
  const audioLenRef = useRef(0);
  const audioT0Ref = useRef(0);
  const frameTimerRef = useRef(null);
  const clockRef = useRef(null);
  const startedAtRef = useRef(0);
  const encodingRef = useRef(false);
  const finalResolveRef = useRef(null);

  const [phase, setPhase] = useState('idle'); // idle | preparing | live | finishing | error
  const [errorMsg, setErrorMsg] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [elapsed, setElapsed] = useState(0);

  const nowSeconds = () => (performance.now() - startedAtRef.current) / 1000;

  const teardown = () => {
    clearInterval(frameTimerRef.current);
    clearInterval(clockRef.current);
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (wsRef.current && wsRef.current.readyState <= 1) wsRef.current.close();
    wsRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => () => teardown(), []);

  const fail = (msg) => {
    teardown();
    setErrorMsg(msg);
    setPhase('error');
  };

  const send = (msg) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  };

  const flushAudio = () => {
    if (audioLenRef.current === 0) return;
    const merged = new Float32Array(audioLenRef.current);
    let o = 0;
    for (const part of audioBufRef.current) { merged.set(part, o); o += part.length; }
    const t0 = audioT0Ref.current;
    audioT0Ref.current = t0 + merged.length / AUDIO_RATE;
    audioBufRef.current = [];
    audioLenRef.current = 0;
    send({ type: 'audio', t0, data: toBase64(floatToPcm16(merged)) });
  };

  const startAudio = async (stream) => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx({ sampleRate: AUDIO_RATE });
    audioCtxRef.current = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const onSamples = (samples) => {
      audioBufRef.current.push(samples);
      audioLenRef.current += samples.length;
      if (audioLenRef.current >= AUDIO_RATE * AUDIO_CHUNK_SECONDS) flushAudio();
    };
    if (ctx.audioWorklet) {
      const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const node = new AudioWorkletNode(ctx, 'smartspeak-collector');
      node.port.onmessage = (e) => onSamples(e.data);
      source.connect(node);
    } else {
      const node = ctx.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => onSamples(new Float32Array(e.inputBuffer.getChannelData(0)));
      source.connect(node);
      node.connect(ctx.destination);
    }
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || encodingRef.current || !video.videoWidth) return;
    encodingRef.current = true;
    const t = nowSeconds();
    const canvas = document.createElement('canvas');
    canvas.width = FRAME_WIDTH;
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * FRAME_WIDTH);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(async (blob) => {
      try {
        if (blob) send({ type: 'frame', t, data: toBase64(await blob.arrayBuffer()) });
      } finally {
        encodingRef.current = false;
      }
    }, 'image/jpeg', 0.7);
  };

  const start = async () => {
    setErrorMsg('');
    setSnapshot(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === 'undefined' || typeof window.WebSocket === 'undefined') {
      fail('Live practice needs a browser with camera, recording and WebSocket support. Try Chrome or Edge.');
      if (onCameraUnavailable) onCameraUnavailable();
      return;
    }
    setPhase('preparing');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: false, channelCount: 1 },
      });
    } catch (err) {
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      fail(denied
        ? 'Camera or microphone access was blocked. Allow it in the browser and try again.'
        : 'Couldn\'t start the camera. You can still upload a video file instead.');
      if (onCameraUnavailable) onCameraUnavailable();
      return;
    }
    streamRef.current = stream;
    if (videoRef.current) videoRef.current.srcObject = stream;

    const ws = new WebSocket(liveSocketUrl());
    wsRef.current = ws;
    ws.onmessage = async (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.type === 'ready') {
        await beginTake(stream);
      } else if (msg.type === 'update') {
        setSnapshot(msg);
      } else if (msg.type === 'final') {
        setSnapshot(msg);
        if (finalResolveRef.current) finalResolveRef.current();
      } else if (msg.type === 'error') {
        fail(msg.message || 'Live analysis stopped.');
      }
    };
    ws.onerror = () => fail('Couldn\'t reach the SmartSpeak backend for live analysis. Check that it is running.');
    ws.onopen = () => ws.send(JSON.stringify({ type: 'start' }));
  };

  const beginTake = async (stream) => {
    const mimeType = pickMimeType();
    let recorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      fail('Recording isn\'t supported in this browser. Try Chrome, Edge, or Firefox.');
      return;
    }
    recorderRef.current = recorder;
    chunksRef.current = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };

    startedAtRef.current = performance.now();
    audioT0Ref.current = 0;
    audioBufRef.current = [];
    audioLenRef.current = 0;
    try {
      await startAudio(stream);
    } catch {
      fail('Couldn\'t read the microphone for live analysis.');
      return;
    }
    recorder.start(1000);
    frameTimerRef.current = setInterval(captureFrame, FRAME_INTERVAL_MS);
    clockRef.current = setInterval(() => setElapsed(nowSeconds()), 250);
    setPhase('live');
  };

  const stop = async () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    setPhase('finishing');
    clearInterval(frameTimerRef.current);
    clearInterval(clockRef.current);
    flushAudio();

    const fileReady = new Promise((resolve) => {
      recorder.onstop = () => {
        const type = recorder.mimeType || 'video/webm';
        const ext = type.includes('mp4') ? 'mp4' : 'webm';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        resolve(new File([new Blob(chunksRef.current, { type })], `live-take-${stamp}.${ext}`, { type }));
      };
    });
    if (recorder.state !== 'inactive') recorder.stop();

    const finalReady = new Promise((resolve) => {
      finalResolveRef.current = resolve;
      setTimeout(resolve, FINAL_TIMEOUT_MS);
    });
    send({ type: 'stop' });
    const [file] = await Promise.all([fileReady, finalReady]);
    teardown();
    if (onRecordingReady) onRecordingReady(file);
  };

  const cancel = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    teardown();
    setPhase('idle');
    if (onCancel) onCancel();
  };

  const nudges = snapshot?.nudges || [];

  if (phase === 'idle' || phase === 'error') {
    return (
      <div className="panel" style={{ padding: '32px 24px', textAlign: 'center', background: 'var(--bg-surface-hover)' }}>
        <Radio size={24} strokeWidth={1.5} color="var(--text-muted)" style={{ marginBottom: 12 }} />
        <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Live practice</h3>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', maxWidth: 480, margin: '0 auto 16px' }}>
          See your score, pace, fillers, eye contact and posture update while you speak. When you stop,
          the take is analyzed in full like any upload.
        </p>
        {phase === 'error' && (
          <p role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 14, color: 'var(--bad)', marginBottom: 16 }}>
            <AlertCircle size={16} strokeWidth={1.5} /> {errorMsg}
          </p>
        )}
        <button type="button" className="btn-primary" onClick={start}>
          <Radio size={16} strokeWidth={1.5} />
          <span>Start live practice</span>
        </button>
      </div>
    );
  }

  return (
    <div className="live-layout">
      <div className="live-stage">
        <div style={{ position: 'relative', background: '#16181c', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            style={{ width: '100%', display: 'block', transform: 'scaleX(-1)', aspectRatio: '16 / 9', objectFit: 'cover' }}
          />
          <div className="live-badge">
            {phase === 'live' ? (
              <><span className="dot" style={{ background: '#e5484d' }} /> <span className="num">{fmtClock(elapsed)}</span></>
            ) : phase === 'finishing' ? (
              <><Loader2 size={14} className="animate-spin" /> Finishing</>
            ) : (
              <><Loader2 size={14} className="animate-spin" /> Preparing live analysis</>
            )}
          </div>
          {phase === 'live' && nudges.length > 0 && (
            <div className="live-nudges" role="status">
              {nudges.map((n) => <span key={n.key}>{n.text}</span>)}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <button type="button" className="btn-primary" onClick={stop} disabled={phase !== 'live'}>
            <Square size={16} strokeWidth={1.5} />
            <span>Stop and get the full report</span>
          </button>
          <button type="button" className="btn-light" onClick={cancel} disabled={phase === 'finishing'} style={{ height: 40 }}>
            Cancel
          </button>
        </div>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 8 }}>
          Live numbers are an estimate. The full report after you stop is the one to trust.
        </p>
      </div>

      <LivePanel snapshot={snapshot} phase={phase} />
    </div>
  );
}

export default LivePractice;
