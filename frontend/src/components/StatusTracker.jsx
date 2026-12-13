import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  RefreshCw, AlertTriangle, Copy, Check, Download, Upload, X,
} from 'lucide-react';
import { TimelineChart } from './TimelineChart';
import { ReportVideoProvider, ReportVideoPlayer, useReportVideo } from './ReportVideoPlayer';
import { InteractiveTranscript } from './InteractiveTranscript';
import { ImprovementPlan } from './ImprovementPlan';
import { GitCompare } from 'lucide-react';
import { apiFetch, APIError } from '../api/client';
import { humanizeMistakeDescription } from './mistakeText';
import { ScoreBreakdownPanel } from './ScoreBreakdownPanel';
import { PreviousSessionStrip } from './PreviousSessionStrip';
import { MetricInfoTip } from './MetricInfoTip';
import { VocalTensionCard } from './VocalTensionCard';

// Grace period before the client re-triggers fusion for a session that is
// stuck at ready_for_fusion (e.g. the server restarted mid-pipeline). The
// normal auto-chain gets this long before we assume it was lost.
const FUSION_RETRY_GRACE_MS = 5000;
// AI rewrites are generated in the background after the report itself is
// served; poll for at most ~30s (T5 inference typically lands in ~13s).
const REWRITE_POLL_MS = 2500;
const MAX_REWRITE_POLLS = 12;

/**
 * Suggested rewrite matching — pairs a fusion mistake with its AI rewrite by
 * timestamp (within tolerance) for speech/compound mistakes only. Returns
 * null for visual mistakes, long pauses, and when rewrites are absent.
 */
const REWRITE_MATCH_TOLERANCE_S = 0.05;

export function rewriteFor(rewrites, mistake) {
  if (!Array.isArray(rewrites) || rewrites.length === 0) return null;
  const t = Number(mistake?.timestamp);
  if (!Number.isFinite(t)) return null;
  if (mistake?.category !== 'speech' && mistake?.category !== 'compound') return null;
  return rewrites.find((r) => {
    const rt = Number(r?.timestamp);
    return (
      Number.isFinite(rt) &&
      Math.abs(rt - t) <= REWRITE_MATCH_TOLERANCE_S &&
      (r.mistake_type === 'filler_word' || r.mistake_type === 'repetition')
    );
  }) || null;
}

/** Compact original-vs-rewritten callout reusing the report card styling. */
function RewriteCallout({ rewrite }) {
  return (
    <div style={{
      padding: '12px 16px',
      borderRadius: 'var(--radius-md)',
      background: 'var(--bg-surface-hover)',
      border: '1px solid var(--border-subtle)',
    }}>
      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
        <span>Suggested rewrite</span>
      </div>
      <div style={{ fontSize: 14, marginTop: 4, color: 'var(--text-muted)', textDecoration: 'line-through' }}>
        “{rewrite.original_segment}”
      </div>
      <div style={{ fontSize: 15, color: 'var(--text-primary)' }}>
        “{rewrite.rewritten_segment}”
      </div>
    </div>
  );
}

/**
 * Formats seconds into M:SS time format.
 */
export function formatTimeMSS(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Group feedback items (mistakes or gesture correlations) by category & text.
 * Sorts by severity (high > medium > minor) and tracks start, end, counts.
 */
export function groupFeedbackItems(items) {
  if (!Array.isArray(items) || items.length === 0) return [];

  const groupedMap = new Map();

  for (const m of items) {
    let text = humanizeMistakeDescription(m.description, m.events);
    let itemRepeatCount = 1;
    if (m.count != null && Number(m.count) > 1) {
      itemRepeatCount = Number(m.count);
    } else {
      const matchTimes = (m.description || '').match(/(\d+)\s*times/i);
      if (matchTimes) {
        itemRepeatCount = Number(matchTimes[1]) || 1;
      }
    }

    const repeatTimesMatch = text.match(/^(Repeated\s+'[^']+')\s+\d+\s+times$/i);
    if (repeatTimesMatch) {
      text = repeatTimesMatch[1];
    }

    const key = `${m.category || 'other'}:${text}`;
    const t = Number(m.timestamp) || 0;
    const endT = Number(m.end != null ? m.end : (m.detail?.end || t));

    if (!groupedMap.has(key)) {
      groupedMap.set(key, {
        description: text,
        severity: m.severity || 'minor',
        timestamp: t,
        timestamps: [t],
        start: t,
        end: endT,
        count: itemRepeatCount,
        events: m.events,
        raw: m,
      });
    } else {
      const entry = groupedMap.get(key);
      entry.count += itemRepeatCount;
      entry.timestamps.push(t);
      entry.start = Math.min(entry.start, t);
      entry.timestamp = entry.start;
      entry.end = Math.max(entry.end, endT);
      const SEV_ORDER = { high: 0, medium: 1, minor: 2 };
      if ((SEV_ORDER[m.severity] ?? 3) < (SEV_ORDER[entry.severity] ?? 3)) {
        entry.severity = m.severity;
      }
    }
  }

  const grouped = Array.from(groupedMap.values()).map((entry) => {
    let timeLabel = formatTimeMSS(entry.timestamp);
    if (entry.end > entry.start) {
      timeLabel = `${formatTimeMSS(entry.start)}–${formatTimeMSS(entry.end)}`;
    } else if (entry.timestamps.length > 1) {
      const minT = Math.min(...entry.timestamps);
      const maxT = Math.max(...entry.timestamps);
      if (maxT > minT) {
        timeLabel = `${formatTimeMSS(minT)}–${formatTimeMSS(maxT)}`;
      } else {
        timeLabel = formatTimeMSS(minT);
      }
    } else {
      timeLabel = formatTimeMSS(entry.timestamp);
    }

    return {
      ...entry,
      timeLabel,
    };
  });

  const SEVERITY_ORDER = { high: 0, medium: 1, minor: 2 };
  grouped.sort((a, b) => {
    const sDiff = (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3);
    if (sDiff !== 0) return sDiff;
    return a.timestamp - b.timestamp;
  });

  return grouped;
}

function scoreColor() {
  // Metric bars are neutral; the number beside them carries the meaning.
  return 'var(--text-secondary)';
}

/** Thin colored progress bar under a metric value. */
function MetricBar({ value, color }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  const c = color || scoreColor(v);
  return (
    <div style={{ height: 4, background: 'var(--bg-subtle)', borderRadius: 2, overflow: 'hidden', marginTop: 12 }}>
      <div style={{
        width: `${v}%`,
        height: '100%',
        background: c,
        borderRadius: 2,
      }} />
    </div>
  );
}

/**
 * Seekable — wraps any timestamped annotation. When the session video is
 * available, clicking it seeks the video to `t`; otherwise it renders as a
 * normal non-clickable element.
 */
function Seekable({ t, children, style, as: El = 'span', ...rest }) {
  const { seekTo, hasVideo } = useReportVideo();
  return (
    <El
      onClick={hasVideo ? () => seekTo(t) : undefined}
      onKeyDown={hasVideo ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); seekTo(t); } } : undefined}
      role={hasVideo ? 'button' : undefined}
      tabIndex={hasVideo ? 0 : undefined}
      title={hasVideo ? 'Click to watch this moment' : undefined}
      style={{ ...style, ...(hasVideo ? { cursor: 'pointer' } : {}) }}
      {...rest}
    >
      {children}
    </El>
  );
}

/**
 * ReportWorkspace — two columns (video and details pinned left) while a
 * video exists or is still loading; one column when the media is gone, so
 * reports past the retention window don't leave an empty rail.
 */
function ReportWorkspace({ children }) {
  const { videoState } = useReportVideo();
  const noVideo = videoState === 'unavailable';
  return <div className={`report-workspace${noVideo ? ' no-video' : ''}`}>{children}</div>;
}

/** Passes the video seek callback into the timeline chart. */
function TimelineWithSeek(props) {
  const { seekTo } = useReportVideo();
  return <TimelineChart {...props} onSeek={seekTo} />;
}

export function StatusTracker({ sessionId, onReset, onCompareWithPrevious }) {
  const [statusData, setStatusData] = useState(null);
  const [speechAnalysis, setSpeechAnalysis] = useState(null);
  const [visualAnalysis, setVisualAnalysis] = useState(null);
  const [fusionReport, setFusionReport] = useState(null);
  const [rewritesPending, setRewritesPending] = useState(false);
  const [sessionMissing, setSessionMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const [showAllFrames, setShowAllFrames] = useState(false);
  const [selectedFrameSrc, setSelectedFrameSrc] = useState(null);
  const [showAllMistakes, setShowAllMistakes] = useState(false);
  const [showAllCorrelations, setShowAllCorrelations] = useState(false);

  // --- Session isolation -------------------------------------------------
  // Every in-flight response is validated against the *currently active*
  // session before it touches state, so a slow Session-A response can never
  // overwrite Session-B's report after a switch (A2 regression guard).
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;

  // Per-session "already fetched" markers (scoped by id — a new session
  // implicitly resets them, so polling never duplicates completed fetches).
  const speechFetchedRef = useRef(null);
  const visualFetchedRef = useRef(null);
  const fusionFetchedRef = useRef(null);
  const fuseTriggeredRef = useRef(null);
  const fuseReadyRef = useRef(null);
  const rewritePollsRef = useRef(0);

  const fetchSpeechAnalysis = useCallback(async () => {
    const sid = sessionId;
    if (speechFetchedRef.current === sid) return;
    try {
      const data = await apiFetch(`/api/v1/sessions/${sid}/speech-analysis`);
      if (sid !== sessionRef.current) return; // stale session — drop
      if (data.session_id && data.session_id !== sid) return;
      speechFetchedRef.current = sid;
      setSpeechAnalysis(data.speech_analysis);
    } catch (_e) {
      console.error("Failed to fetch speech analysis details:");
    }
  }, [sessionId]);

  const fetchVisualAnalysis = useCallback(async () => {
    const sid = sessionId;
    if (visualFetchedRef.current === sid) return;
    try {
      const data = await apiFetch(`/api/v1/sessions/${sid}/visual-analysis`);
      if (sid !== sessionRef.current) return; // stale session — drop
      if (data.session_id && data.session_id !== sid) return;
      visualFetchedRef.current = sid;
      setVisualAnalysis(data.visual_analysis);
    } catch (_e) {
      console.error("Failed to fetch visual analysis details:");
    }
  }, [sessionId]);

  const fetchFusionReport = useCallback(async (force = false) => {
    const sid = sessionId;
    if (!force && fusionFetchedRef.current === sid) return;
    try {
      const data = await apiFetch(`/api/v1/sessions/${sid}/fusion-report`);
      if (sid !== sessionRef.current) return; // stale session — drop
      if (data.session_id && data.session_id !== sid) return;
      fusionFetchedRef.current = sid;
      setFusionReport(data.fusion_report);
      setRewritesPending(Boolean(data.rewrites_pending));
      rewritePollsRef.current = 0;
    } catch (_e) {
      // Transient failures during polling are non-fatal; the next poll retries.
      console.error("Failed to fetch fusion report details");
    }
  }, [sessionId]);

  // A session parked at ready_for_fusion with no report means the background
  // chain was lost (e.g. server restart). After a grace period, re-trigger it
  // exactly once — through the existing POST /fuse background architecture.
  const maybeTriggerFusion = useCallback((sid) => {
    if (fuseTriggeredRef.current === sid) return;
    const now = Date.now();
    if (fuseReadyRef.current?.sid !== sid) {
      fuseReadyRef.current = { sid, at: now };
      return; // first sighting: start the grace window
    }
    if (now - fuseReadyRef.current.at < FUSION_RETRY_GRACE_MS) return;
    fuseTriggeredRef.current = sid;
    apiFetch(`/api/v1/sessions/${sid}/fuse`, { method: 'POST' }).catch(() => {});
  }, []);

  const fetchStatus = useCallback(async () => {
    const sid = sessionId;
    try {
      const data = await apiFetch(`/api/v1/sessions/${sid}/status`);
      if (sid !== sessionRef.current) return; // stale session — drop
      if (data.session_id && data.session_id !== sid) return;
      setStatusData(data);
      setError(null);
      setSessionMissing(false);

      if (
        data.has_speech_analysis ||
        data.status === 'speech_analysis_complete' ||
        data.status === 'ready_for_fusion' ||
        data.status === 'fusion_complete'
      ) {
        fetchSpeechAnalysis();
      }

      if (
        data.has_visual_analysis ||
        data.status === 'visual_analysis_complete' ||
        data.status === 'ready_for_fusion' ||
        data.status === 'fusion_complete'
      ) {
        fetchVisualAnalysis();
      }

      // Report fetch is gated on actual completion: the report is retrieved,
      // never computed by this GET (the pipeline generates it in background).
      if (data.status === 'fusion_complete' || data.has_fusion_report) {
        fetchFusionReport();
      } else if (data.status === 'ready_for_fusion') {
        maybeTriggerFusion(sid);
      }
    } catch (err) {
      if (sid !== sessionRef.current) return; // stale session — drop
      if (err instanceof APIError && err.status === 404) {
        // Restored/foreign session id that no longer exists: stop polling and
        // offer a way out instead of retrying forever.
        setSessionMissing(true);
        setError(err.message);
      } else {
        setError(err.message);
      }
    } finally {
      if (sid === sessionRef.current) setLoading(false);
    }
  }, [sessionId, fetchSpeechAnalysis, fetchVisualAnalysis, fetchFusionReport, maybeTriggerFusion]);

  // Polling stop-condition lives in a ref so the interval callback never
  // reads stale state and the effect can depend only on the fetcher.
  const doneRef = useRef(false);
  useEffect(() => {
    doneRef.current = Boolean(
      sessionMissing ||
      (statusData && (statusData.status === 'fusion_complete' || statusData.status === 'failed')) ||
      (statusData?.has_fusion_report && fusionReport),
    );
  }, [statusData, fusionReport, sessionMissing]);

  // Background rewrites: the report arrives without them (they run off the
  // GET path), so poll while the server flags them as pending.
  useEffect(() => {
    if (!rewritesPending || !fusionReport) return undefined;
    if (rewritePollsRef.current >= MAX_REWRITE_POLLS) return undefined;
    const timer = setTimeout(() => {
      rewritePollsRef.current += 1;
      fetchFusionReport(true);
    }, REWRITE_POLL_MS);
    return () => clearTimeout(timer);
  }, [rewritesPending, fusionReport, fetchFusionReport]);

  useEffect(() => {
    if (!sessionId) return;

    // Switching sessions must not flash the previous session's data.
    setStatusData(null);
    setSpeechAnalysis(null);
    setVisualAnalysis(null);
    setFusionReport(null);
    setRewritesPending(false);
    setSessionMissing(false);
    setError(null);
    setLoading(true);
    speechFetchedRef.current = null;
    visualFetchedRef.current = null;
    fusionFetchedRef.current = null;
    fuseTriggeredRef.current = null;
    fuseReadyRef.current = null;
    rewritePollsRef.current = 0;

    fetchStatus();
    const interval = setInterval(() => {
      if (doneRef.current) {
        clearInterval(interval);
        return;
      }
      fetchStatus();
    }, 2000);

    return () => clearInterval(interval);
  }, [sessionId, fetchStatus]);

  const copySessionId = () => {
    navigator.clipboard.writeText(sessionId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getStatusBadge = (status) => {
    const map = {
      uploaded: ['var(--text-muted)', 'Queued'],
      processing: ['var(--warn)', 'Processing'],
      processed: ['var(--text-muted)', 'Audio and frames extracted'],
      speech_analysis_complete: ['var(--text-muted)', 'Speech analyzed'],
      visual_analysis_complete: ['var(--text-muted)', 'Video analyzed'],
      ready_for_fusion: ['var(--text-muted)', 'Speech and video analyzed'],
      fusion_complete: ['var(--good)', 'Report ready'],
      failed: ['var(--bad)', 'Processing failed'],
    };
    const [color, label] = map[status] || ['var(--text-muted)', status];
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--text-secondary)' }}>
        {status === 'processing'
          ? <RefreshCw size={14} strokeWidth={1.5} className="animate-spin" color={color} />
          : <span className="dot" style={{ background: color }} />}
        {label}
      </span>
    );
  };  // Retention: media (video/audio/frames) may have been cleaned up while the
  // analytics record survived — never render broken media elements.
  const mediaDeleted = Boolean(statusData?.media_deleted);
  const hasAudio = Boolean(statusData?.audio_path);

  const totalFrames = statusData?.frame_count || 0;
  const displayedCount = showAllFrames ? totalFrames : Math.min(totalFrames, 12);
  const frameList = totalFrames > 0 && !mediaDeleted
    ? Array.from({ length: displayedCount }, (_, i) => {
      const frameNum = String(i + 1).padStart(4, '0');
      return `/data/processed/${sessionId}/frames/frame_${frameNum}.jpg`;

    })
    : [];

  const isProcessedOrAnalyzed = statusData?.status === 'processed' || statusData?.status === 'speech_analysis_complete' || statusData?.status === 'visual_analysis_complete' || statusData?.status === 'ready_for_fusion' || statusData?.status === 'fusion_complete' || statusData?.has_speech_analysis || statusData?.has_visual_analysis || statusData?.has_fusion_report || Boolean(fusionReport);

  // Server-computed score breakdown — the single source of truth for weights,
  // inputs, formulas and gating. The frontend only renders these values.
  const breakdown = fusionReport?.score_breakdown || null;
  const fusionComponents = breakdown?.fusion?.components || [];
  const componentByKey = (key) => fusionComponents.find((c) => c.key === key) || null;
  const weightLabel = (key, fallbackPct) => {
    const comp = componentByKey(key);
    if (!comp) return fallbackPct; // legacy report without a breakdown yet
    if (!comp.included) return 'Excluded';
    return `${Math.round(comp.effective_weight * 100)}%`;
  };
  const confidenceGated = breakdown?.confidence?.status === 'gated';

  const fileSizeLabel = statusData?.file_size
    ? (statusData.file_size >= 1024 * 1024
        ? `${(statusData.file_size / (1024 * 1024)).toFixed(1)} MB`
        : `${(statusData.file_size / 1024).toFixed(0)} KB`)
    : null;
  const uploadedLabel = statusData?.upload_timestamp
    ? new Date(statusData.upload_timestamp).toLocaleString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
      })
    : null;

  const sessionDetails = (
    <section className="panel no-print" aria-label="Session details" style={{ padding: '16px 20px' }}>
      <dl className="detail-list">
        <div><dt>Recorded</dt><dd className="num">{uploadedLabel || '…'}</dd></div>
        <div><dt>Size</dt><dd className="num">{fileSizeLabel || '…'}</dd></div>
        <div>
          <dt>Session ID</dt>
          <dd style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <code style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
              {sessionId}
            </code>
            <button
              onClick={copySessionId}
              className="btn-light"
              aria-label={copied ? 'Session ID copied' : 'Copy session ID'}
              style={{ height: 24, padding: '0 8px', fontSize: 12, flexShrink: 0 }}
            >
              {copied ? <Check size={14} strokeWidth={1.5} color="var(--good)" /> : <Copy size={14} strokeWidth={1.5} />}
              <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </dd>
        </div>
      </dl>
    </section>
  );

  return (
    <div className="report">
      {/* Hidden print-only report header */}
      <div className="print-show" style={{ display: 'none', padding: '0 0 16px', borderBottom: '1px solid #e3e6ea', marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>SmartSpeak coaching report</h1>
        <p style={{ fontSize: 13, color: '#4a4f57', margin: '4px 0 0' }}>
          {statusData?.original_filename || 'Session'}, generated {new Date().toLocaleString()}
        </p>
      </div>

      <div className="page-head no-print">
        <div style={{ minWidth: 0 }}>
          <h1 className="page-title" style={{ overflowWrap: 'anywhere' }}>
            {statusData?.original_filename || 'Session report'}
          </h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
            {statusData && getStatusBadge(statusData.status)}
            {uploadedLabel && <span className="num" style={{ fontSize: 14, color: 'var(--text-muted)' }}>{uploadedLabel}</span>}
          </div>
        </div>

        <div className="page-actions">
          {fusionReport && onCompareWithPrevious && (
            <button onClick={onCompareWithPrevious} className="btn-light" style={{ height: 40 }}>
              <GitCompare size={16} strokeWidth={1.5} />
              <span>Compare with previous</span>
            </button>
          )}
          {fusionReport && (
            <button onClick={() => window.print()} className="btn-light" style={{ height: 40 }}>
              <Download size={16} strokeWidth={1.5} />
              <span>Download PDF</span>
            </button>
          )}
          <button onClick={onReset} className="btn-primary">
            <Upload size={16} strokeWidth={1.5} />
            <span>Upload Another Video</span>
          </button>
        </div>
      </div>

        <ReportVideoProvider sessionId={sessionId}>
        {/* "vs your previous session" strip (profile-scoped compare) */}
        {fusionReport && <PreviousSessionStrip sessionId={sessionId} />}

        {/* Loading Skeleton */}
        {loading && !statusData && (
          <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
            <RefreshCw size={32} className="animate-spin" style={{ color: 'var(--accent)', marginBottom: '12px' }} />
            <p style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>Loading your report…</p>
            <p style={{ fontSize: '0.82rem' }}>Fetching the latest session state.</p>
          </div>
        )}

        {error && !statusData && (
          <div role="alert" style={{
            background: '#fbefee', border: '1px solid #efcfcb', color: '#b3261e',
            borderRadius: 'var(--radius-lg)', padding: '14px 18px', fontSize: '0.88rem',
            display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16,
            flexWrap: 'wrap'
          }}>
            <AlertTriangle size={17} style={{ flexShrink: 0 }} />
            {sessionMissing ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span><strong>Session not found:</strong> {error}</span>
                <button onClick={onReset} className="btn-light" style={{ background: '#ffffff', borderColor: '#efcfcb' }}>
                  <span>Upload Another Video</span>
                </button>
              </span>
            ) : (
              <span><strong>Couldn't load this session:</strong> {error} — retrying automatically.</span>
            )}
          </div>
        )}

        {statusData && (
          <div>
            {/* Session banner stays visible while processing; metadata only once done */}
            {statusData.status === 'processing' && (() => {
              const stageLabels = {
                processing: 'Extracting audio and video frames',
                analyzing: 'Analyzing speech and body language',
                fusion: 'Building your report',
              };
              const bars = [
                { key: 'speech_progress', label: 'Speech', data: statusData.speech_progress },
                { key: 'visual_progress', label: 'Visual', data: statusData.visual_progress },
              ].filter((b) => b.data && typeof b.data.percent === 'number');
              return (
                <div className="panel" style={{ padding: '16px 20px', marginBottom: 24 }}>
                  <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8, marginBottom: bars.length ? 12 : 0 }}>
                    <RefreshCw size={16} strokeWidth={1.5} className="animate-spin" color="var(--text-muted)" />
                    <span>{stageLabels[statusData.progress_stage] || 'Processing your video'}</span>
                  </div>
                  {bars.map(({ key, label, data }) => (
                    <div key={key} style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)', width: '52px' }}>{label}</span>
                      <div style={{ flex: 1, height: '6px', background: 'var(--border-subtle)', borderRadius: '3px', overflow: 'hidden' }}>
                        <div style={{
                          width: `${Math.min(100, Math.max(2, data.percent))}%`,
                          height: '100%',
                          background: 'var(--accent)',
                          borderRadius: '3px',
                          transition: 'width 0.6s ease',
                        }} />
                      </div>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', minWidth: '110px' }}>
                        {Math.round(data.percent)}%{data.detail ? ` — ${data.detail}` : ''}
                      </span>
                    </div>
                  ))}
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '6px' }}>
                    Keep this tab open; the report appears here when it is ready.
                  </div>
                </div>
              );
            })()}

            {/* Error Banner */}
            {statusData.status === 'failed' && (
              <div style={{
                padding: '18px',
                background: '#fbefee',
                border: '1px solid #efcfcb',
                borderRadius: 'var(--radius-lg)',
                color: '#b3261e',
                marginBottom: '24px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 15, marginBottom: 4 }}>
                  <AlertTriangle size={16} strokeWidth={1.5} />
                  <span>Processing failed</span>
                </div>
                <p style={{ fontSize: '0.875rem', color: '#b3261e', marginBottom: '12px' }}>
                  Reason: {statusData.error_reason || 'Unknown decoding or speech analysis error.'}
                </p>
                <button onClick={onReset} className="btn-light" style={{ background: '#ffffff', borderColor: '#efcfcb' }}>
                  <span>Try uploading again</span>
                </button>
              </div>
            )}

            <ReportWorkspace>
              <aside className="report-aside" aria-label="Session video and details">
                <div className="aside-video"><ReportVideoPlayer /></div>
                <div className="aside-after">
            {/* Retention notice — media gone, analytics preserved */}
            {mediaDeleted && (
              <div className="panel" style={{
                background: 'var(--bg-surface-hover)',
                padding: '16px 20px',
                fontSize: 14,
                color: 'var(--text-secondary)',
              }} role="status">
                <strong style={{ color: 'var(--text-primary)' }}>
                  {statusData?.retention_days
                    ? `Media removed after the ${statusData.retention_days}-day retention period.`
                    : 'Media removed after the retention period.'}
                </strong>{' '}
                The video, audio and frame previews for this session were deleted. Your transcript,
                scores, report and progress history are preserved.
              </div>
            )}

                {sessionDetails}
                </div>
              </aside>

              <div className="report-main">

            {/* Overall Performance & SmartSpeak Index Hero Card */}
            {fusionReport && (
              <>
              <div className="pro-card print-break-avoid">
                <div className="pro-card-body">
                {/* Score: the figure leads, grade beside it */}
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 24, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                    <span className="score-figure">{Math.round(fusionReport.smartspeak_index)}</span>
                    <span className="num" style={{ fontSize: 18, color: 'var(--text-muted)' }}>/100</span>
                  </div>
                  <div style={{ paddingBottom: 6 }}>
                    <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>
                      Overall Performance Score
                    </h2>
                    <p style={{ margin: '2px 0 0', fontSize: 14, color: 'var(--text-secondary)' }}>
                      Grade <span style={{ color: 'var(--accent)', fontWeight: 500 }}>{fusionReport.grade}</span>
                      <span style={{ color: 'var(--text-muted)' }}> on the SmartSpeak Index</span>
                    </p>
                  </div>
                </div>

                {/* Component scores — aligned compact cards with their actual
                    contribution to the index (server-computed effective weight
                    × score). Responsive wrap; no fixed-width rows. */}
                <div className="component-row">
                  {[
                    { key: 'verbal', label: 'Verbal', value: fusionReport.verbal_score },
                    { key: 'non_verbal', label: 'Non-Verbal', value: fusionReport.non_verbal_score },
                    { key: 'ml_confidence', label: 'Confidence', value: fusionReport.ml_confidence_score },
                  ].map((comp) => {
                    const compData = componentByKey(comp.key);
                    const excluded = compData ? !compData.included : (comp.key === 'ml_confidence' && confidenceGated);
                    const effWeight = compData?.effective_weight ?? null;
                    const contribution = (!excluded && effWeight != null && typeof comp.value === 'number')
                      ? Math.round(effWeight * comp.value * 10) / 10
                      : null;
                    return (
                      <div key={comp.key} className="component-cell">
                        <span style={{ display: 'block', fontSize: 13, color: 'var(--text-muted)' }}>
                          {comp.label} ({weightLabel(comp.key, comp.key === 'ml_confidence' ? '20%' : '40%')})
                        </span>
                        <strong className="num" style={{ display: 'block', fontSize: 22, fontWeight: 500, color: excluded ? 'var(--text-muted)' : 'var(--text-primary)', marginTop: 2 }}>
                          {excluded ? 'Excluded' : `${comp.value}%`}
                        </strong>
                        {contribution != null && (
                          <span className="num" style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                            adds {contribution} pts to the index
                          </span>
                        )}
                        {excluded && compData?.excluded_reason && (
                          <span style={{ display: 'block', fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                            {compData.excluded_reason}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Confidence gating notice (approved criteria) */}
                {confidenceGated && (
                  <div style={{
                    marginTop: 16,
                    padding: '12px 16px',
                    background: 'var(--warn-bg)',
                    border: '1px solid var(--warn-border)',
                    borderRadius: 'var(--radius-md)',
                    display: 'flex',
                    gap: '8px',
                    alignItems: 'flex-start',
                  }} role="status">
                    <AlertTriangle size={16} color="#9a5a06" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ fontSize: '0.85rem', color: '#9a5a06' }}>
                        Confidence not reliable for this framing.
                      </strong>
                      <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Excluded from this session's index — its 20% weight was re-weighted across the remaining components.
                      </p>
                    </div>
                  </div>
                )}

                {/* "How is this calculated?" — directly below the score and
                    component breakdown, same section, rendered once. */}
                <ScoreBreakdownPanel breakdown={breakdown} />

                </div>
              </div>

            {/* Session timeline — where in the take each moment happened */}
            {speechAnalysis && visualAnalysis && (
              <div className="print-break-avoid">
                <TimelineWithSeek
                  speechAnalysis={speechAnalysis}
                  visualAnalysis={visualAnalysis}
                  fusionReport={fusionReport}
                />
              </div>
            )}

            {/* Improvement Plan — prescriptive actions right under the score */}
            <ImprovementPlan fusionReport={fusionReport} />

            {((fusionReport.mistakes && fusionReport.mistakes.length > 0) ||
              (fusionReport.speech_gesture_correlation && fusionReport.speech_gesture_correlation.length > 0)) && (
              <section className="panel print-break-avoid" aria-labelledby="notes-heading">
                <div className="pro-card-header">
                  <div>
                    <h2 id="notes-heading" className="section-title">Notes on this take</h2>
                    <p className="section-sub">Click a timecode to watch that moment.</p>
                  </div>
                </div>
                <div className="pro-card-body" style={{ paddingTop: 8 }}>
                {/* Behavioral Cues & Feedback */}
                {fusionReport.mistakes && fusionReport.mistakes.length > 0 && (() => {
                  const groupedMistakes = groupFeedbackItems(fusionReport.mistakes);
                  const displayedMistakes = showAllMistakes ? groupedMistakes : groupedMistakes.slice(0, 6);
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                        Key Behavioral Feedback ({groupedMistakes.length} {groupedMistakes.length === 1 ? 'group' : 'groups'})
                      </span>
                      <ul className="note-list">
                        {displayedMistakes.map((item, idx) => (
                          <li key={idx}>
                            <Seekable t={item.timestamp} as="div" className="note-row">
                              <span className="timecode">{item.timeLabel}</span>
                              <span className="dot" style={{ background: item.severity === 'high' ? 'var(--bad)' : item.severity === 'medium' ? 'var(--warn)' : 'var(--text-muted)' }} />
                              <span style={{ flex: 1, minWidth: 0 }}>{item.description}</span>
                              {item.count > 1 && <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>x{item.count}</span>}
                            </Seekable>
                          </li>
                        ))}
                      </ul>
                      {groupedMistakes.length > 6 && (
                        <button type="button" className="btn-quiet" onClick={() => setShowAllMistakes((v) => !v)} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                          {showAllMistakes ? 'Show less' : `Show all ${groupedMistakes.length}`}
                        </button>
                      )}
                      {/* AI suggested rewrites for the flagged speech moments
                          above (filler words / repetitions only). */}
                      {fusionReport.rewrites?.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                          {displayedMistakes.map((item, idx) => {
                            const rewrite = rewriteFor(fusionReport.rewrites, item.raw);
                            return rewrite ? <RewriteCallout key={`rewrite-${idx}`} rewrite={rewrite} /> : null;
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Gesture ↔ Speech Correlation Insights */}
                {fusionReport.speech_gesture_correlation && fusionReport.speech_gesture_correlation.length > 0 && (() => {
                  const groupedCorrelations = groupFeedbackItems(fusionReport.speech_gesture_correlation);
                  const displayedCorrelations = showAllCorrelations ? groupedCorrelations : groupedCorrelations.slice(0, 6);
                  return (
                    <div style={{ marginTop: 24, paddingTop: 16, borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                        Gesture ↔ Speech Correlation ({groupedCorrelations.length} {groupedCorrelations.length === 1 ? 'group' : 'groups'})
                      </span>
                      <ul className="note-list">
                        {displayedCorrelations.map((c, i) => (
                          <li key={i}>
                            <Seekable t={c.timestamp} as="div" className="note-row">
                              <span className="timecode">{c.timeLabel}</span>
                              <span className="dot" style={{ background: c.events?.includes('fluent') ? 'var(--good)' : (c.severity === 'medium' ? 'var(--warn)' : 'var(--text-muted)') }} />
                              <span style={{ flex: 1, minWidth: 0 }}>{c.description}</span>
                              {c.count > 1 && <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>x{c.count}</span>}
                            </Seekable>
                          </li>
                        ))}
                      </ul>
                      {groupedCorrelations.length > 6 && (
                        <button type="button" className="btn-quiet" onClick={() => setShowAllCorrelations((v) => !v)} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                          {showAllCorrelations ? 'Show less' : `Show all ${groupedCorrelations.length}`}
                        </button>
                      )}
                    </div>
                  );
                })()}
                </div>
              </section>
            )}

            {/* Vocal tension: informational, never part of the index. */}
            <VocalTensionCard stress={fusionReport.stress_analysis} />
              </>
            )}

            {/* Processed Audio & Frame Cards */}
            {isProcessedOrAnalyzed && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
                {/* Lightbox Modal for Enlarged Frame */}
                {selectedFrameSrc && (
                  <div
                    onClick={() => setSelectedFrameSrc(null)}
                    style={{
                      position: 'fixed',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      backgroundColor: 'rgba(15, 23, 42, 0.88)',
                      backdropFilter: 'blur(4px)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: 9999,
                      padding: '24px',
                      cursor: 'pointer'
                    }}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        position: 'relative',
                        maxWidth: '92vw',
                        maxHeight: '88vh',
                        background: '#000000',
                        borderRadius: '12px',
                        overflow: 'hidden',
                        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)',
                        border: '1px solid #16181c'
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedFrameSrc(null)}
                        style={{
                          position: 'absolute',
                          top: '10px',
                          right: '10px',
                          background: 'rgba(15, 23, 42, 0.8)',
                          color: '#ffffff',
                          border: '1px solid rgba(255, 255, 255, 0.2)',
                          borderRadius: '50%',
                          width: '32px',
                          height: '32px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '18px',
                          cursor: 'pointer',
                          lineHeight: 1,
                          zIndex: 10
                        }}
                      >
                        <X size={16} strokeWidth={1.5} />
                      </button>
                      <img
                        src={selectedFrameSrc}
                        alt="Enlarged preview"
                        style={{
                          display: 'block',
                          maxWidth: '90vw',
                          maxHeight: '82vh',
                          objectFit: 'contain'
                        }}
                      />
                    </div>
                  </div>
                )}


                {/* SPEECH ANALYSIS DASHBOARD RESULTS */}
                {speechAnalysis && (
                  <section aria-labelledby="speech-heading" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <h2 id="speech-heading" className="section-title">Speech</h2>
                      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                        {speechAnalysis.average_transcription_confidence !== undefined && speechAnalysis.average_transcription_confidence !== null && (
                          <span className="num" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, color: 'var(--text-muted)' }}>
                            Transcript confidence {(speechAnalysis.average_transcription_confidence * 100).toFixed(1)}%
                            <MetricInfoTip
                              title="STT confidence"
                              formula="mean of Whisper's per-word probabilities"
                              limitation="This is the model's own average per-word probability — not a calibrated measure of transcription accuracy."
                            >
                              The average confidence score assigned to each transcribed word.
                            </MetricInfoTip>
                          </span>
                        )}
                        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{`Whisper ${speechAnalysis.whisper_model || 'base'}`}</span>
                      </div>
                    </div>

                    {/* Transcript Card */}
                    <div className="metric-card">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: 6 }}>
                        <h3 className="metric-title">
                          <span>Transcript</span>
                        </h3>
                        <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                          {speechAnalysis.wpm_data?.total_words || 0} words
                        </span>
                      </div>

                      <InteractiveTranscript speechAnalysis={speechAnalysis} />
                    </div>

                    {/* Metrics Grid: Filler Words, WPM, Long Pauses, Repetitions */}
                    <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      {/* Filler Words Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h3 className="metric-title">
                            <span>Filler Words</span>
                            <MetricInfoTip
                              title="Filler words"
                              formula={`vocabulary: ${(speechAnalysis.filler_vocabulary || ['um', 'uh', 'like', 'you know', 'actually', 'basically']).join(', ')}; denominator: ${speechAnalysis.wpm_data?.total_words || 0} total words`}
                              limitation="Detected from the word-level transcript, not the audio. 'um'/'uh' always flag; 'like', 'actually', 'basically', 'you know' flag only in non-grammatical (filler) context via POS tagging."
                            >
                              Filler words detected using context so normal grammatical uses are not flagged.
                            </MetricInfoTip>
                          </h3>
                          <span className="num metric-count">
                            {speechAnalysis.filler_word_count} Detected
                          </span>
                        </div>

                        {(speechAnalysis.wpm_data?.total_words || 0) === 0 ? (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            Analysis unavailable — no words were transcribed from this recording, so no filler rate can be computed.
                          </p>
                        ) : speechAnalysis.filler_words && speechAnalysis.filler_words.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', maxHeight: '140px', overflowY: 'auto' }}>
                            {speechAnalysis.filler_words.map((item, idx) => (
                              <Seekable key={idx} t={item.timestamp} className="tag-row">
                                <span className="timecode">{formatTimeMSS(item.timestamp)}</span>
                                “{item.word}”
                              </Seekable>
                            ))}
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            None detected in {speechAnalysis.wpm_data?.total_words || 0} transcribed words —
                            {' '}({(speechAnalysis.filler_vocabulary || ['um', 'uh', 'like', 'you know', 'actually', 'basically']).map((w) => `"${w}"`).join(', ')}).
                          </p>
                        )}
                      </div>

                      {/* Speaking Speed WPM Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h3 className="metric-title">
                            <span>Speaking Speed (WPM)</span>
                            <MetricInfoTip
                              title="Speaking speed (WPM)"
                              formula={`WPM = words ÷ (speaking duration ÷ 60); speaking duration excludes ${speechAnalysis.long_pause_threshold_seconds ?? 'long'}s+ silent gaps; rolling windows: ${speechAnalysis.wpm_window_seconds ?? 15}s wide, step ${speechAnalysis.wpm_window_step_seconds ?? 5}s`}
                              limitation="Word boundaries come from the speech model's timestamps; the final partial window divides by the full window length and reads low."
                            >
                              Words per minute of actual speaking time, excluding long silent pauses.
                            </MetricInfoTip>
                          </h3>
                          <strong className="num metric-figure">
                            {speechAnalysis.wpm_data?.overall_wpm || 0} WPM
                          </strong>
                        </div>

                        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                          <span>Speaking Duration: <strong>{speechAnalysis.wpm_data?.total_speaking_duration_seconds || 0}s</strong> (excludes long pauses)</span>
                        </div>

                        {/* Windowed WPM Timeline Bars */}
                        {speechAnalysis.wpm_data?.windowed_wpm && speechAnalysis.wpm_data.windowed_wpm.length > 0 && (
                          <div>
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', marginBottom: '6px', fontWeight: 600 }}>
                              Rolling {speechAnalysis.wpm_window_seconds ?? 15}s WPM Pacing
                            </span>
                            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
                              {speechAnalysis.wpm_data.windowed_wpm.map((win, idx) => (
                                <div key={idx} style={{
                                  background: 'var(--bg-subtle)',
                                  border: '1px solid var(--border-subtle)',
                                  padding: '4px 8px',
                                  borderRadius: '6px',
                                  fontSize: '0.72rem',
                                  textAlign: 'center',
                                  flexShrink: 0
                                }}>
                                  <div className="num" style={{ fontWeight: 500, color: win.wpm >= 110 && win.wpm <= 160 ? 'var(--text-primary)' : (win.wpm > 0 ? 'var(--warn)' : 'var(--text-muted)') }}>{win.wpm}</div>
                                  <div style={{ color: 'var(--text-muted)', fontSize: '0.65rem' }}>{win.window_start}s-{win.window_end}s</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Long Pauses Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h3 className="metric-title">
                            <span>Long Pauses</span>
                            <MetricInfoTip
                              title="Long pauses"
                              formula={`silent gap between consecutive words ≥ ${speechAnalysis.long_pause_threshold_seconds ?? '?'}s`}
                              limitation="Computed from word timestamps, so leading/trailing silence at the start and end of the recording is not counted as a pause."
                            >
                              Silence between consecutive words that meets or exceeds the pause threshold.
                            </MetricInfoTip>
                          </h3>
                          <span className="num metric-count">
                            {speechAnalysis.long_pauses?.length || 0} Pauses
                          </span>
                        </div>

                        {speechAnalysis.long_pauses && speechAnalysis.long_pauses.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                            {speechAnalysis.long_pauses.map((pause, idx) => (
                              <Seekable key={idx} t={pause.start_time} as="div" className="note-row">
                                <span className="timecode">{formatTimeMSS(pause.start_time)}</span>
                                <span style={{ flex: 1 }}>Silent until {formatTimeMSS(pause.end_time)}</span>
                                <span className="num" style={{ color: 'var(--text-secondary)' }}>{pause.duration}s pause</span>
                              </Seekable>
                            ))}
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            No pauses of {speechAnalysis.long_pause_threshold_seconds ?? '≥2.0'}s or longer between words.
                          </p>
                        )}
                      </div>

                      {/* Repetitions Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h3 className="metric-title">
                            <span>Repetitions</span>
                            <MetricInfoTip
                              title="Repetitions"
                              formula="exact repeated words, and 2-4 word phrases re-occurring within a 10s window; overlapping matches deduplicated"
                              limitation="Exact matches only — common expressions and normal grammatical repetition are not flagged."
                            >
                              Repeated words or phrases spoken again within a ten-second window.
                            </MetricInfoTip>
                          </h3>
                          <span className="num metric-count">
                            {speechAnalysis.repetitions?.length || 0} Detected
                          </span>
                        </div>

                        {speechAnalysis.repetitions && speechAnalysis.repetitions.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                            {speechAnalysis.repetitions.map((rep, idx) => (
                              <Seekable key={idx} t={rep.timestamp} as="div" className="note-row">
                                <span className="timecode">{formatTimeMSS(rep.timestamp)}</span>
                                <span style={{ flex: 1, minWidth: 0 }}>"{rep.phrase}"</span>
                                <span className="num" style={{ color: 'var(--text-secondary)' }}>{rep.count}x</span>
                              </Seekable>
                            ))}
                          </div>
                        ) : (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            No word or phrase repetitions detected.
                          </p>
                        )}
                      </div>
                    </div>
                  </section>
                )}

                {/* VISUAL ANALYSIS DASHBOARD RESULTS */}
                {visualAnalysis && (
                  <section aria-labelledby="visual-heading" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                      <h2 id="visual-heading" className="section-title">Body language</h2>
                      <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                        {visualAnalysis.face_sampling_fps != null || visualAnalysis.body_sampling_fps != null
                          ? `Sampled: ${visualAnalysis.face_sampling_fps ?? '?'} FPS face · ${visualAnalysis.body_sampling_fps ?? '?'} FPS body`
                          : 'MediaPipe 2.5 FPS Face & 1 FPS Body'}
                      </span>
                    </div>

                    <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      {/* Eye Contact Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h3 className="metric-title">
                            Eye Contact Rate
                            <MetricInfoTip
                              title="Eye contact rate"
                              formula="looking frames ÷ frames with a visible face"
                              limitation="Frames with no visible face are skipped. Quick glances under ~0.4s can be missed. Measures camera framing, not attention."
                            >
                              Share of face-visible frames where you looked at the camera.
                            </MetricInfoTip>
                          </h3>
                          <strong className="num metric-figure">
                            {visualAnalysis.eye_contact?.eye_contact_percentage}%
                          </strong>
                        </div>
                        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', margin: 0, flexWrap: 'wrap', gap: 4 }}>
                          <span>
                            {(() => {
                              const awayCount = visualAnalysis.eye_contact?.looking_away_count ?? 0;
                              const missed = visualAnalysis.eye_contact?.no_detection_frame_count ?? 0;
                              const cov = visualAnalysis.head_movement?.pose_coverage_pct != null
                                ? `${visualAnalysis.head_movement.pose_coverage_pct}% face coverage`
                                : (missed > 0 ? `face missed in ${missed} frame${missed === 1 ? '' : 's'}` : null);
                              return `${awayCount} looking-away event${awayCount === 1 ? '' : 's'}${cov ? ` — ${cov}` : ''}`;
                            })()}
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            Detection conf: {visualAnalysis.eye_contact?.average_detection_confidence != null
                              ? `${(visualAnalysis.eye_contact.average_detection_confidence * 100).toFixed(0)}%`
                              : '— (No face-detection confidence recorded)'}
                          </span>
                        </p>
                        <MetricBar value={visualAnalysis.eye_contact?.eye_contact_percentage} />
                      </div>

                      {/* Posture Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h3 className="metric-title">
                            Posture Score
                            <MetricInfoTip
                              title="Posture score"
                              formula="good-posture frames ÷ body frames with a detectable pose (trained 4-feature classifier on shoulder/spine geometry; falls back to shoulder-tilt ≥10° / spine-angle ≥15° thresholds if the model is missing)"
                              limitation="Frames without a detectable body pose are excluded, not counted as good. Sampling is at the body frame rate — posture changes between samples are invisible."
                            >
                              Share of body frames classified as upright.
                            </MetricInfoTip>
                          </h3>
                          <strong className="num metric-figure">
                            {visualAnalysis.posture?.total_frames_analyzed
                              ? `${visualAnalysis.posture.posture_score}%`
                              : 'Insufficient data'}
                          </strong>
                        </div>
                        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', margin: 0, flexWrap: 'wrap', gap: 4 }}>
                          <span>
                            {visualAnalysis.posture?.good_posture_count ?? 0} of {visualAnalysis.posture?.total_frames_analyzed ?? 0} frames upright
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            Landmark conf: {visualAnalysis.posture?.average_detection_confidence != null
                              ? `${(visualAnalysis.posture.average_detection_confidence * 100).toFixed(0)}%`
                              : '— (No landmark confidence recorded)'}
                          </span>
                        </p>
                        {(visualAnalysis.posture?.total_frames_analyzed || 0) === 0 && (
                          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                            No body pose was detectable in any sampled frame — posture could not be measured.
                          </p>
                        )}
                        <MetricBar value={visualAnalysis.posture?.total_frames_analyzed ? visualAnalysis.posture.posture_score : 0} />
                      </div>

                      {/* Gesture Usage Card */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h3 className="metric-title">
                            Hand Gestures
                            <MetricInfoTip
                              title="Active hand share"
                              formula="frames with ≥1 hand detected ÷ body frames analysed; classification: <15% too few, 15-60% average, >60% too many"
                              limitation="A visible hand counts as active — hand visibility, not deliberate gesturing. Frames with no pose/hand detection are excluded."
                            >
                              Share of frames with at least one hand detected.
                            </MetricInfoTip>
                          </h3>
                          <span className="metric-figure" style={{ fontSize: 15, textTransform: 'capitalize' }}>
                            {visualAnalysis.gesture?.gesture_usage_classification?.replace('_', ' ')}
                          </span>
                        </div>
                        <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', margin: 0, flexWrap: 'wrap', gap: 4 }}>
                          <span>
                            {visualAnalysis.gesture?.gesture_frequency_count ?? 0} active hand frame{(visualAnalysis.gesture?.gesture_frequency_count ?? 0) === 1 ? '' : 's'} ({visualAnalysis.gesture?.active_hand_percentage ?? 0}%)
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                            Hand det. conf: {visualAnalysis.gesture?.average_detection_confidence != null
                              ? `${(visualAnalysis.gesture.average_detection_confidence * 100).toFixed(0)}%`
                              : '— (No hand-detection confidence recorded)'}
                          </span>
                        </p>
                        <MetricBar value={visualAnalysis.gesture?.active_hand_percentage} />
                      </div>

                      {/* Head Stability Card (share of frames WITHOUT rapid head movement) */}
                      <div className="metric-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h3 className="metric-title">
                            Head Stability
                            <MetricInfoTip
                              title="Head stability"
                              formula="100 × (1 − rapid samples ÷ landmark samples); a sample is rapid when angular velocity between consecutive landmark samples > 45°/s (single-sample spikes rejected, events merged within 1s)"
                              limitation="Requires ≥8 landmark samples and ≥10% coverage of sampled frames, else shown as unavailable. Stability and rapid-movement counts measure the same series at different granularity — a mostly-steady talk can still contain a few events. This is not a measure of confidence."
                            >
                              Share of landmark samples below the rapid-movement threshold.
                            </MetricInfoTip>
                          </h3>
                          {visualAnalysis.head_movement?.head_movement_score != null ? (
                            <strong className="num metric-figure">
                              {visualAnalysis.head_movement.head_movement_score}%
                            </strong>
                          ) : (
                            <span className="metric-count">
                              Unavailable
                            </span>
                          )}
                        </div>
                        {visualAnalysis.head_movement?.head_movement_score != null ? (
                          <>
                            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                              Rapid Movement Events: <strong>{visualAnalysis.head_movement?.excessive_movement_count}</strong>
                            </p>
                            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
                              {(() => {
                                const hm = visualAnalysis.head_movement;
                                // The API model defaults landmark_frame_count to 0 when a
                                // legacy stored document lacks it, so count-based wording is
                                // only shown for landmark-sourced measurements; older
                                // sessions carry measurement_source "unknown"/"position_proxy".
                                if (hm?.measurement_source === 'landmarks' || (hm?.landmark_frame_count || 0) > 0) {
                                  return `Measured from face landmarks in ${hm.landmark_frame_count} frames${
                                    hm.pose_coverage_pct != null ? ` (${hm.pose_coverage_pct}% of sampled frames)` : ''
                                  }`;
                                }
                                if (hm?.measurement_source === 'position_proxy') {
                                  return 'Measured with the older position-based method (no landmark head pose recorded).';
                                }
                                return 'Measurement provenance not recorded for this session (legacy analysis).';
                              })()}.
                            </p>
                            <MetricBar value={visualAnalysis.head_movement?.head_movement_score} />
                          </>
                        ) : (
                          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                            Not enough clear face tracking to measure head stillness — try a brighter, closer take.
                          </p>
                        )}
                      </div>
                    </div>
                  </section>
                )}
                {(hasAudio || !mediaDeleted) && (
                  <section aria-labelledby="media-heading" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <h2 id="media-heading" className="section-title">Source media</h2>
                <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: hasAudio ? '1fr 1fr' : '1fr', gap: '16px' }}>
                  {/* Audio Card — only when the extracted audio still exists */}
                  {hasAudio && (
                  <div className="metric-card">
                    <h3 className="metric-title">Audio track</h3>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 12px' }}>Mono, 16 kHz, as sent to Whisper</p>
                    <audio controls style={{ width: '100%', height: 36 }} src={`/data/${statusData.audio_path}`} />
                  </div>
                  )}
                  {/* Frames Card — stats kept after media deletion; thumbnails hidden */}
                  {!mediaDeleted && (
                  <div className="metric-card">
                    <h3 className="metric-title">Video Frames Extracted</h3>
                    <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '2px 0 12px' }}>Sampled for posture and gestures</p>
                    <p className="num metric-figure">{statusData.frame_count || 0} frames</p>
                  </div>
                  )}
                </div>

                {/* Frame Thumbnails Grid */}
                {frameList.length > 0 && (
                  <div className="metric-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                      <h3 className="metric-title">
                        Frame previews <span className="num" style={{ fontWeight: 400, color: 'var(--text-muted)' }}>{displayedCount} of {totalFrames}</span>
                      </h3>
                      {totalFrames > 12 && (
                        <button
                          type="button"
                          onClick={() => setShowAllFrames(!showAllFrames)}
                          className="btn-quiet"
                        >
                          {showAllFrames ? 'Show first 12' : `Show all ${totalFrames}`}
                        </button>
                      )}
                    </div>

                    <div className="frames-grid" style={{ maxHeight: showAllFrames ? '480px' : 'none', overflowY: showAllFrames ? 'auto' : 'visible', paddingRight: showAllFrames ? '6px' : '0' }}>
                      {frameList.map((src, idx) => (
                        <div
                          key={idx}
                          className="frame-thumb"
                          onClick={() => setSelectedFrameSrc(src)}
                          title={`Click to enlarge frame #${idx + 1}`}
                          style={{ cursor: 'pointer' }}
                        >
                          <img
                            src={src}
                            alt={`Frame ${idx + 1}`}
                            loading="lazy"
                            onError={(e) => { e.target.style.display = 'none'; }}
                          />
                          <span className="frame-badge">#{String(idx + 1).padStart(4, '0')}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                  </section>
                )}
              </div>
            )}
              </div>
            </ReportWorkspace>
          </div>
        )}
        </ReportVideoProvider>
    </div>
  );
}
