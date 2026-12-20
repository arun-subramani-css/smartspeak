import { useEffect, useRef, useState } from 'react';

/**
 * useLiveSession — one live take against /api/v1/live/ws.
 *
 * Owns the camera stream, the WebSocket, 16 kHz audio chunking, ~4 fps frame
 * capture and a MediaRecorder for the full take. Used by Live practice and by
 * the practice drills, which pass a drill spec in the start message so the
 * server adds drill progress to every snapshot.
 *
 *   const live = useLiveSession({ onUnavailable });
 *   <video ref={live.videoRef} />
 *   live.start({ drill: { id: 'no_filler' } });
 *   const { file, final } = await live.stop();
 */

export const FRAME_INTERVAL_MS = 250;
const FRAME_WIDTH = 480;
const AUDIO_RATE = 16000;
const AUDIO_CHUNK_SECONDS = 3;
const FINAL_TIMEOUT_MS = 8000;

export const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function liveSocketUrl(loc = window.location) {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/api/v1/live/ws`;
}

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

export function useLiveSession({ onUnavailable, filePrefix = 'live-take' } = {}) {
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
  const finalRef = useRef({ resolve: null, value: null });

  const [phase, setPhase] = useState('idle'); // idle | preparing | live | finishing | done | error
  const [error, setError] = useState('');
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
    setError(msg);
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
    setElapsed(0);
    setPhase('live');
  };

  /** Opens camera + socket; `startExtras` is merged into the start message (e.g. { drill }). */
  const start = async (startExtras = {}) => {
    setError('');
    setSnapshot(null);
    setElapsed(0);
    finalRef.current = { resolve: null, value: null };
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === 'undefined' || typeof window.WebSocket === 'undefined') {
      fail('Live practice needs a browser with camera, recording and WebSocket support. Try Chrome or Edge.');
      if (onUnavailable) onUnavailable();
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
      if (onUnavailable) onUnavailable();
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
        finalRef.current.value = msg;
        if (finalRef.current.resolve) finalRef.current.resolve();
      } else if (msg.type === 'error') {
        fail(msg.message || 'Live analysis stopped.');
      }
    };
    ws.onerror = () => fail('Couldn\'t reach the SmartSpeak backend for live analysis. Check that it is running.');
    ws.onopen = () => ws.send(JSON.stringify({ type: 'start', ...startExtras }));
  };

  /**
   * Ends the take. Resolves with the recorded file and the final snapshot.
   * `file` is null when the recorder captured nothing (an overloaded computer
   * can take seconds to start recording): an empty video must not be uploaded.
   */
  const stop = async () => {
    const recorder = recorderRef.current;
    if (!recorder) return { file: null, final: null };
    setPhase('finishing');
    clearInterval(frameTimerRef.current);
    clearInterval(clockRef.current);
    flushAudio();

    const fileReady = new Promise((resolve) => {
      recorder.onstop = () => {
        const type = recorder.mimeType || 'video/webm';
        const ext = type.includes('mp4') ? 'mp4' : 'webm';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        resolve(new File([new Blob(chunksRef.current, { type })], `${filePrefix}-${stamp}.${ext}`, { type }));
      };
    });
    if (recorder.state !== 'inactive') recorder.stop();

    const finalReady = new Promise((resolve) => {
      if (finalRef.current.value) resolve();
      finalRef.current.resolve = resolve;
      setTimeout(resolve, FINAL_TIMEOUT_MS);
    });
    send({ type: 'stop' });
    const [file] = await Promise.all([fileReady, finalReady]);
    teardown();
    setPhase('done');
    return { file: file.size > 0 ? file : null, final: finalRef.current.value };
  };

  const cancel = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    teardown();
    setPhase('idle');
  };

  return { videoRef, phase, error, snapshot, elapsed, start, stop, cancel, fail };
}
