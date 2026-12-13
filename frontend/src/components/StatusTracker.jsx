import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  RefreshCw, CheckCircle2, Clock, AlertTriangle, Music, Image as ImageIcon,
  Copy, Check, ArrowLeft, Film, MessageSquare, Gauge, AlertOctagon, Repeat, Sparkles, Download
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
      padding: '8px 12px',
      borderRadius: '8px',
      background: '#f0fdf4',
      border: '1px solid #bbf7d0',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700, color: '#15803d' }}>
        <Sparkles size={12} />
        <span>Suggested rewrite</span>
      </div>
      <div style={{ fontSize: '0.8rem', marginTop: '4px', color: 'var(--text-muted)', textDecoration: 'line-through' }}>
        “{rewrite.original_segment}”
      </div>
      <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#166534' }}>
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
    let timeLabel = `@${Number(entry.timestamp).toFixed(1)}s`;
    if (entry.end > entry.start) {
      timeLabel = `— ${formatTimeMSS(entry.start)}-${formatTimeMSS(entry.end)}`;
    } else if (entry.timestamps.length > 1) {
      const minT = Math.min(...entry.timestamps);
      const maxT = Math.max(...entry.timestamps);
      if (maxT > minT) {
        timeLabel = `— ${formatTimeMSS(minT)}-${formatTimeMSS(maxT)}`;
      } else {
        timeLabel = `@${formatTimeMSS(minT)}`;
      }
    } else {
      timeLabel = `@${formatTimeMSS(entry.timestamp)}`;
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

function scoreColor(v) {
  if (v >= 70) return '#10b981';
  if (v >= 40) return '#f59e0b';
  return '#ef4444';
}

/** Thin colored progress bar under a metric value. */
function MetricBar({ value, color }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  const c = color || scoreColor(v);
  return (
    <div style={{ height: '5px', background: 'var(--border-subtle)', borderRadius: '3px', overflow: 'hidden', marginTop: '10px' }}>
      <div style={{
        width: `${v}%`,
        height: '100%',
        background: `linear-gradient(90deg, ${c}, ${c}aa)`,
        borderRadius: '3px',
        transition: 'width 0.6s ease',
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
      title={hasVideo ? 'Click to watch this moment' : undefined}
      style={{ ...style, ...(hasVideo ? { cursor: 'pointer' } : {}) }}
      {...rest}
    >
      {children}
    </El>
  );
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
    switch (status) {
      case 'uploaded':
        return <span className="badge-pill" style={{ background: '#eff6ff', color: '#2563eb' }}>Staged & Queued</span>;
      case 'processing':
        return (
          <span className="badge-pill" style={{ background: '#fef3c7', color: '#d97706' }}>
            <RefreshCw size={12} className="animate-spin" /> Processing
          </span>
        );
      case 'processed':
        return (
          <span className="badge-pill" style={{ background: '#ecfdf5', color: '#059669' }}>
            <CheckCircle2 size={12} /> Audio & Frames Processed
          </span>
        );
      case 'speech_analysis_complete':
        return (
          <span className="badge-pill" style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe' }}>
            <Sparkles size={12} /> Speech Analysis Complete
          </span>
        );
      case 'visual_analysis_complete':
        return (
          <span className="badge-pill" style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd' }}>
            <ImageIcon size={12} /> Visual Analysis Complete
          </span>
        );
      case 'ready_for_fusion':
        return (
          <span className="badge-pill" style={{ background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' }}>
            <CheckCircle2 size={12} /> Speech & Visual Complete (Ready for Fusion)
          </span>
        );
      case 'fusion_complete':
        return (
          <span className="badge-pill" style={{ background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CheckCircle2 size={12} /> Complete Coaching Analysis Ready
          </span>
        );
      case 'failed':
        return (
          <span className="badge-pill" style={{ background: '#fef2f2', color: '#dc2626' }}>
            <AlertTriangle size={12} /> Processing Failed
          </span>
        );
      default:
        return <span className="badge-pill">{status}</span>;
    }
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

  return (
    <div className="pro-card">
      {/* Hidden print-only report header */}
      <div className="print-show" style={{ display: 'none', padding: '4px 0 18px', borderBottom: '2px solid #e2e8f0', marginBottom: '8px' }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 800, margin: 0 }}>SmartSpeak Coaching Report</h1>
        <p style={{ fontSize: '0.85rem', color: '#475569', margin: '4px 0 0' }}>
          {statusData?.original_filename || 'Session'} · generated {new Date().toLocaleString()}
        </p>
      </div>

      <div className="pro-card-header">
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            Processing Status & Metrics
          </h2>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            Real-time pipeline monitoring & speech analysis report
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {fusionReport && onCompareWithPrevious && (
            <button onClick={onCompareWithPrevious} className="btn-light no-print" style={{ padding: '8px 16px', fontSize: '0.875rem' }}>
              <GitCompare size={15} />
              <span>Compare with previous</span>
            </button>
          )}
          {fusionReport && (
            <button onClick={() => window.print()} className="btn-primary no-print" style={{ padding: '8px 16px', fontSize: '0.875rem' }}>
              <Download size={16} />
              <span>Download PDF</span>
            </button>
          )}
          <button onClick={onReset} className="btn-light no-print">
            <ArrowLeft size={16} />
            <span>Upload Another Video</span>
          </button>
        </div>
      </div>

      <div className="pro-card-body">
        <ReportVideoProvider sessionId={sessionId}>
        {/* "vs your previous session" strip (profile-scoped compare) */}
        {fusionReport && <PreviousSessionStrip sessionId={sessionId} />}
        {/* Session Metadata Banner — compact while processing */}
        <div className="no-print" style={{
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-lg)',
          padding: '14px 20px',
          marginBottom: '24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px'
        }}>
          <div>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700 }}>
              Session Identifier (UUID)
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px', flexWrap: 'wrap' }}>
              <code style={{ fontFamily: 'var(--font-mono)', fontSize: '0.95rem', fontWeight: 700, color: 'var(--accent)', overflowWrap: 'anywhere' }}>
                {sessionId}
              </code>
              <button
                onClick={copySessionId}
                className="btn-light"
                aria-label={copied ? 'Session ID copied' : 'Copy session ID'}
                style={{ padding: '3px 8px', fontSize: '0.75rem' }}
              >
                {copied ? <Check size={14} color="#15803d" /> : <Copy size={14} />}
                <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '20px', fontSize: '0.85rem', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
            <div>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', textTransform: 'uppercase', fontWeight: 700 }}>
                File
              </span>
              <strong style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{statusData?.original_filename || '...'}</strong>
            </div>

            <div>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', textTransform: 'uppercase', fontWeight: 700 }}>
                Size
              </span>
              <strong style={{ color: 'var(--text-primary)' }}>
                {statusData?.file_size
                  ? (statusData.file_size >= 1024 * 1024
                      ? `${(statusData.file_size / (1024 * 1024)).toFixed(2)} MB`
                      : `${(statusData.file_size / 1024).toFixed(0)} KB`)
                  : '...'}
              </strong>
            </div>

            <div>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', textTransform: 'uppercase', fontWeight: 700 }}>
                Timestamp
              </span>
              <span>
                {statusData?.upload_timestamp
                  ? new Date(statusData.upload_timestamp).toLocaleString(undefined, {
                      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
                    })
                  : '...'}
              </span>
            </div>
          </div>
        </div>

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
            background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c',
            borderRadius: 'var(--radius-lg)', padding: '14px 18px', fontSize: '0.88rem',
            display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16,
            flexWrap: 'wrap'
          }}>
            <AlertTriangle size={17} style={{ flexShrink: 0 }} />
            {sessionMissing ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span><strong>Session not found:</strong> {error}</span>
                <button onClick={onReset} className="btn-light" style={{ background: '#ffffff', borderColor: '#fca5a5' }}>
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
                processing: 'Extracting audio & video frames...',
                analyzing: 'Running speech & visual analysis...',
                fusion: 'Building your fusion report...',
              };
              const bars = [
                { key: 'speech_progress', label: 'Speech', data: statusData.speech_progress },
                { key: 'visual_progress', label: 'Visual', data: statusData.visual_progress },
              ].filter((b) => b.data && typeof b.data.percent === 'number');
              return (
                <div style={{
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '18px 20px',
                  marginBottom: '24px'
                }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: bars.length ? '12px' : '0' }}>
                    <RefreshCw size={16} className="animate-spin" color="var(--accent)" />
                    <span>{stageLabels[statusData.progress_stage] || 'Processing your video...'}</span>
                  </div>
                  {bars.map(({ key, label, data }) => (
                    <div key={key} style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', width: '52px' }}>{label}</span>
                      <div style={{ flex: 1, height: '6px', background: 'var(--border-subtle)', borderRadius: '3px', overflow: 'hidden' }}>
                        <div style={{
                          width: `${Math.min(100, Math.max(2, data.percent))}%`,
                          height: '100%',
                          background: 'linear-gradient(90deg, var(--accent), #60a5fa)',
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
                    You can keep this tab open — the report will appear here automatically.
                  </div>
                </div>
              );
            })()}

            {/* Status Bar */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              padding: '14px 18px',
              background: '#ffffff',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              marginBottom: '24px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Status:</span>
                {getStatusBadge(statusData.status)}
              </div>
            </div>

            {/* Session Video — hidden entirely when the file is gone */}
            <ReportVideoPlayer />

            {/* Error Banner */}
            {statusData.status === 'failed' && (
              <div style={{
                padding: '18px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 'var(--radius-lg)',
                color: '#dc2626',
                marginBottom: '24px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '0.95rem', marginBottom: '4px' }}>
                  <AlertTriangle size={20} />
                  <span>Processing Failed</span>
                </div>
                <p style={{ fontSize: '0.875rem', color: '#991b1b', marginBottom: '12px' }}>
                  Reason: {statusData.error_reason || 'Unknown decoding or speech analysis error.'}
                </p>
                <button onClick={onReset} className="btn-light" style={{ background: '#ffffff', borderColor: '#fca5a5' }}>
                  <span>Try Uploading Again</span>
                </button>
              </div>
            )}

            {/* Improvement Plan — prescriptive actions, above the score */}
            <ImprovementPlan fusionReport={fusionReport} />

            {/* Overall Performance & SmartSpeak Index Hero Card */}
            {fusionReport && (
              <div className="pro-card print-break-avoid" style={{ marginBottom: '24px' }}>
                <div className="pro-card-body" style={{ padding: '24px 28px' }}>
                {/* Score header: score prominent, grade secondary */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '20px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '22px', flexWrap: 'wrap' }}>
                    <div style={{
                      width: '88px',
                      height: '88px',
                      borderRadius: '50%',
                      background: 'var(--accent-light)',
                      border: '3px solid var(--accent)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}>
                      <span style={{ fontSize: '1.9rem', fontWeight: 800, lineHeight: 1, color: 'var(--accent-contrast)' }}>
                        {Math.round(fusionReport.smartspeak_index)}
                      </span>
                      <span style={{ fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--accent)', marginTop: '2px' }}>
                        Score / 100
                      </span>
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <h3 style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0, letterSpacing: '-0.01em', color: 'var(--text-primary)' }}>
                          Overall Performance Score
                        </h3>
                        {/* Grade badge — visually secondary to the score */}
                        <span className="badge-pill" style={{
                          padding: '3px 10px',
                          borderRadius: 'var(--radius-full)',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          letterSpacing: '0.03em',
                          textTransform: 'uppercase',
                          background: fusionReport.grade === 'Executive' ? '#ecfdf5' :
                                      fusionReport.grade === 'Polished' ? '#eff6ff' :
                                      fusionReport.grade === 'Competent' ? '#f0fdfa' : '#fffbeb',
                          border: `1px solid ${fusionReport.grade === 'Executive' ? '#a7f3d0' :
                                      fusionReport.grade === 'Polished' ? '#bfdbfe' :
                                      fusionReport.grade === 'Competent' ? '#99f6e4' : '#fde68a'}`,
                          color: fusionReport.grade === 'Executive' ? '#15803d' :
                                 fusionReport.grade === 'Polished' ? '#1d4ed8' :
                                 fusionReport.grade === 'Competent' ? '#0f766e' : '#b45309',
                        }}>
                          {fusionReport.grade}
                        </span>
                      </div>
                      <p style={{ margin: '6px 0 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                        Composite SmartSpeak Index evaluating verbal pacing, physical presence & confidence
                      </p>
                    </div>
                  </div>
                </div>

                {/* Component scores — aligned compact cards with their actual
                    contribution to the index (server-computed effective weight
                    × score). Responsive wrap; no fixed-width rows. */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                  gap: '12px',
                  marginTop: '20px',
                }}>
                  {[
                    { key: 'verbal', label: 'Verbal', value: fusionReport.verbal_score, color: '#15803d', tint: '#f0fdf4', border: '#bbf7d0' },
                    { key: 'non_verbal', label: 'Non-Verbal', value: fusionReport.non_verbal_score, color: '#1d4ed8', tint: '#eff6ff', border: '#bfdbfe' },
                    { key: 'ml_confidence', label: 'Confidence', value: fusionReport.ml_confidence_score, color: '#0f766e', tint: '#f0fdfa', border: '#99f6e4' },
                  ].map((comp) => {
                    const compData = componentByKey(comp.key);
                    const excluded = compData ? !compData.included : (comp.key === 'ml_confidence' && confidenceGated);
                    const effWeight = compData?.effective_weight ?? null;
                    const contribution = (!excluded && effWeight != null && typeof comp.value === 'number')
                      ? Math.round(effWeight * comp.value * 10) / 10
                      : null;
                    return (
                      <div key={comp.key} style={{
                        background: excluded ? 'var(--bg-subtle)' : comp.tint,
                        border: `1px solid ${excluded ? 'var(--border-subtle)' : comp.border}`,
                        borderRadius: 'var(--radius-lg)',
                        padding: '12px 14px',
                        minWidth: 0,
                      }}>
                        <span style={{ display: 'block', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', fontWeight: 700 }}>
                          {comp.label} ({weightLabel(comp.key, comp.key === 'ml_confidence' ? '20%' : '40%')})
                        </span>
                        <strong style={{ display: 'block', fontSize: '1.3rem', fontWeight: 800, color: excluded ? 'var(--text-muted)' : comp.color, marginTop: '2px' }}>
                          {excluded ? 'Excluded' : `${comp.value}%`}
                        </strong>
                        {contribution != null && (
                          <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            adds {contribution} pts to the index
                          </span>
                        )}
                        {excluded && compData?.excluded_reason && (
                          <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>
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
                    marginTop: '14px',
                    padding: '10px 14px',
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    borderRadius: '10px',
                    display: 'flex',
                    gap: '8px',
                    alignItems: 'flex-start',
                  }} role="status">
                    <AlertTriangle size={16} color="#b45309" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ fontSize: '0.85rem', color: '#92400e' }}>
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

                {/* Vocal tension: informational, never part of the index. */}
                <VocalTensionCard stress={fusionReport.stress_analysis} />

                {/* Behavioral Cues & Feedback */}
                {fusionReport.mistakes && fusionReport.mistakes.length > 0 && (() => {
                  const groupedMistakes = groupFeedbackItems(fusionReport.mistakes);
                  const displayedMistakes = showAllMistakes ? groupedMistakes : groupedMistakes.slice(0, 6);
                  return (
                    <div style={{
                      marginTop: '18px',
                      paddingTop: '16px',
                      borderTop: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}>
                      <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', fontWeight: 700 }}>
                        Key Behavioral Feedback ({groupedMistakes.length} {groupedMistakes.length === 1 ? 'group' : 'groups'})
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        {displayedMistakes.map((item, idx) => (
                          <Seekable key={idx} t={item.timestamp} as="div" style={{
                            background: 'var(--bg-subtle)',
                            borderRadius: '8px',
                            padding: '6px 12px',
                            fontSize: '0.8rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--text-primary)',
                            transition: 'background 0.15s ease'
                          }}>
                            <span style={{
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              background: item.severity === 'high' ? '#dc2626' : item.severity === 'medium' ? '#b45309' : '#1d4ed8',
                              flexShrink: 0
                            }} />
                            <span>{item.description}</span>
                            {item.count > 1 && (
                              <span style={{
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '10px',
                                background: 'rgba(0, 0, 0, 0.06)',
                                color: 'var(--text-secondary)'
                              }}>
                                x{item.count}
                              </span>
                            )}
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>{item.timeLabel}</span>
                          </Seekable>
                        ))}
                        {groupedMistakes.length > 6 && (
                          <button
                            type="button"
                            onClick={() => setShowAllMistakes((s) => !s)}
                            style={{
                              background: 'none',
                              border: '1px solid var(--border-subtle)',
                              borderRadius: '8px',
                              padding: '6px 12px',
                              fontSize: '0.8rem',
                              fontWeight: 600,
                              color: 'var(--accent)',
                              cursor: 'pointer'
                            }}
                          >
                            {showAllMistakes ? 'Show less' : `Show all ${groupedMistakes.length}`}
                          </button>
                        )}
                      </div>
                      {/* AI suggested rewrites for the flagged speech moments
                          above (filler words / repetitions only). */}
                      {fusionReport.rewrites?.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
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
                    <div style={{
                      marginTop: '14px',
                      paddingTop: '14px',
                      borderTop: '1px solid rgba(255, 255, 255, 0.15)'
                    }}>
                      <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', fontWeight: 700 }}>
                        Gesture ↔ Speech Correlation ({groupedCorrelations.length} {groupedCorrelations.length === 1 ? 'group' : 'groups'})
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                        {displayedCorrelations.map((c, i) => (
                          <Seekable key={i} t={c.timestamp} as="div" style={{
                            background: 'var(--bg-subtle)',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: '8px',
                            padding: '6px 12px',
                            fontSize: '0.8rem',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            color: 'var(--text-primary)',
                            transition: 'background 0.15s ease'
                          }}>
                            <span style={{
                              width: '8px',
                              height: '8px',
                              borderRadius: '50%',
                              flexShrink: 0,
                              background: c.events?.includes('fluent') ? '#15803d' : (c.severity === 'medium' ? '#b45309' : '#1d4ed8')
                            }} />
                            <span>{c.description}</span>
                            {c.count > 1 && (
                              <span style={{
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: '10px',
                                background: 'rgba(0, 0, 0, 0.06)',
                                color: 'var(--text-secondary)'
                              }}>
                                x{c.count}
                              </span>
                            )}
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>{c.timeLabel}</span>
                          </Seekable>
                        ))}
                        {groupedCorrelations.length > 6 && (
                          <button
                            type="button"
                            onClick={() => setShowAllCorrelations((s) => !s)}
                            style={{
                              background: 'none',
                              border: '1px solid var(--border-subtle)',
                              borderRadius: '8px',
                              padding: '6px 12px',
                              fontSize: '0.8rem',
                              fontWeight: 600,
                              color: 'var(--accent)',
                              cursor: 'pointer'
                            }}
                          >
                            {showAllCorrelations ? 'Show less' : `Show all ${groupedCorrelations.length}`}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}
                </div>
              </div>
            )}

            {/* Retention notice — media gone, analytics preserved */}
            {mediaDeleted && (
              <div style={{
                background: 'var(--bg-subtle)',
                border: '1px dashed var(--border-subtle)',
                borderRadius: 'var(--radius-lg)',
                padding: '14px 18px',
                marginBottom: '24px',
                fontSize: '0.85rem',
                color: 'var(--text-secondary)',
              }} role="status">
                <strong style={{ color: 'var(--text-primary)' }}>Media removed after the 30-day retention period.</strong>{' '}
                The video, audio and frame previews for this session were deleted. Your transcript,
                scores, report and progress history are preserved.
              </div>
            )}

            {/* Processed Audio & Frame Cards */}
            {isProcessedOrAnalyzed && (
              <div className="stagger" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: hasAudio ? '1fr 1fr' : '1fr', gap: '16px' }}>
                  {/* Audio Card — only when the extracted audio still exists */}
                  {hasAudio && (
                  <div style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '20px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                      <div style={{ background: 'var(--accent-light)', padding: '8px', borderRadius: '8px', color: 'var(--accent)' }}>
                        <Music size={20} />
                      </div>
                      <div>
                        <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>Audio Track Extracted</h4>
                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Whisper Compliant • 16kHz Mono</p>
                      </div>
                    </div>

                    <div style={{ background: '#ffffff', padding: '10px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-subtle)' }}>
                      <audio controls style={{ width: '100%', height: '36px' }} src={`/data/${statusData.audio_path}`} />
                    </div>
                  </div>
                  )}
                  {/* Frames Card — stats kept after media deletion; thumbnails hidden */}
                  {!mediaDeleted && (
                  <div style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '20px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                      <div style={{ background: 'var(--accent-light)', padding: '8px', borderRadius: '8px', color: 'var(--accent)' }}>
                        <ImageIcon size={20} />
                      </div>
                      <div>
                        <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>Video Frames Extracted</h4>
                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>1 FPS Sampling • Posture Analysis</p>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      <p>• Total Frames Extracted: <strong style={{ color: 'var(--accent)' }}>{statusData.frame_count || 0} frames</strong></p>
                      <p>• Output Quality: JPEG format</p>
                    </div>
                  </div>
                  )}
                </div>

                {/* Frame Thumbnails Grid */}
                {frameList.length > 0 && (
                  <div style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '18px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
                      <h4 style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px', margin: 0 }}>
                        <Film size={16} color="var(--accent)" />
                        <span>Extracted Frame Previews ({displayedCount} of {totalFrames} frames)</span>
                      </h4>
                      {totalFrames > 12 && (
                        <button
                          type="button"
                          onClick={() => setShowAllFrames(!showAllFrames)}
                          style={{
                            background: showAllFrames ? 'var(--accent)' : 'rgba(29, 78, 216, 0.08)',
                            color: showAllFrames ? '#ffffff' : 'var(--accent)',
                            border: '1px solid var(--accent)',
                            borderRadius: '6px',
                            padding: '4px 12px',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            transition: 'all 0.2s ease',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          {showAllFrames ? `Show Preview (12 Frames)` : `View All ${totalFrames} Frames`}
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
                        border: '1px solid #334155'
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
                        ✕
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

                {/* SESSION TIMELINE OVERVIEW */}
                {speechAnalysis && visualAnalysis && (
                  <div className="print-break-avoid">
                    <TimelineWithSeek
                      speechAnalysis={speechAnalysis}
                      visualAnalysis={visualAnalysis}
                      fusionReport={fusionReport}
                    />
                  </div>
                )}

                {/* SPEECH ANALYSIS DASHBOARD RESULTS */}
                {speechAnalysis && (
                  <div style={{
                    borderTop: '2px dashed #e2e8f0',
                    paddingTop: '28px',
                    marginTop: '8px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '20px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Sparkles size={20} color="var(--accent)" />
                        <span>Speech Analysis Insights</span>
                      </h3>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {speechAnalysis.average_transcription_confidence !== undefined && speechAnalysis.average_transcription_confidence !== null && (
                          <span className="badge-pill" style={{ background: '#f0fdf4', color: '#166534', border: '1px solid #bbf7d0', fontSize: '0.75rem', fontWeight: 600 }}>
                            STT Conf: {(speechAnalysis.average_transcription_confidence * 100).toFixed(1)}%
                            <MetricInfoTip
                              title="STT confidence"
                              formula="mean of Whisper's per-word probabilities"
                              limitation="This is the model's own average per-word probability — not a calibrated measure of transcription accuracy."
                            >
                              The average confidence score assigned to each transcribed word.
                            </MetricInfoTip>
                          </span>
                        )}
                        <span className="badge-hero">{`Whisper ${speechAnalysis.whisper_model || 'base'} STT`}</span>
                      </div>
                    </div>

                    {/* Transcript Card */}
                    <div style={{
                      background: '#ffffff',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-lg)',
                      padding: '20px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: 6 }}>
                        <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <MessageSquare size={18} color="var(--accent)" />
                          <span>Speech Transcript</span>
                        </h4>
                        <span className="badge-pill">
                          {speechAnalysis.wpm_data?.total_words || 0} Total Words
                        </span>
                      </div>

                      <InteractiveTranscript speechAnalysis={speechAnalysis} />
                    </div>

                    {/* Metrics Grid: Filler Words, WPM, Long Pauses, Repetitions */}
                    <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      {/* Filler Words Card */}
                      <div style={{
                        background: '#ffffff',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '20px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <AlertOctagon size={18} color="#b45309" />
                            <span>Filler Words</span>
                            <MetricInfoTip
                              title="Filler words"
                              formula={`vocabulary: ${(speechAnalysis.filler_vocabulary || ['um', 'uh', 'like', 'you know', 'actually', 'basically']).join(', ')}; denominator: ${speechAnalysis.wpm_data?.total_words || 0} total words`}
                              limitation="Detected from the word-level transcript, not the audio. 'um'/'uh' always flag; 'like', 'actually', 'basically', 'you know' flag only in non-grammatical (filler) context via POS tagging."
                            >
                              Filler words detected using context so normal grammatical uses are not flagged.
                            </MetricInfoTip>
                          </h4>
                          <span className="badge-pill" style={{ background: speechAnalysis.filler_word_count > 0 ? '#fffbeb' : '#ecfdf5', color: speechAnalysis.filler_word_count > 0 ? '#b45309' : '#0f766e' }}>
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
                              <Seekable key={idx} t={item.timestamp} style={{
                                background: '#fef3c7',
                                color: '#92400e',
                                border: '1px solid #fde68a',
                                padding: '4px 10px',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '0.78rem',
                                fontWeight: 600
                              }}>
                                "{item.word}" @ {item.timestamp}s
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
                      <div style={{
                        background: '#ffffff',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '20px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Gauge size={18} color="var(--accent)" />
                            <span>Speaking Speed (WPM)</span>
                            <MetricInfoTip
                              title="Speaking speed (WPM)"
                              formula={`WPM = words ÷ (speaking duration ÷ 60); speaking duration excludes ${speechAnalysis.long_pause_threshold_seconds ?? 'long'}s+ silent gaps; rolling windows: ${speechAnalysis.wpm_window_seconds ?? 15}s wide, step ${speechAnalysis.wpm_window_step_seconds ?? 5}s`}
                              limitation="Word boundaries come from the speech model's timestamps; the final partial window divides by the full window length and reads low."
                            >
                              Words per minute of actual speaking time, excluding long silent pauses.
                            </MetricInfoTip>
                          </h4>
                          <strong style={{ fontSize: '1.1rem', color: 'var(--accent)' }}>
                            {speechAnalysis.wpm_data?.overall_wpm || 0} WPM
                          </strong>
                        </div>

                        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                          <span>Speaking Duration: <strong>{speechAnalysis.wpm_data?.total_speaking_duration_seconds || 0}s</strong> (excludes long pauses)</span>
                        </div>

                        {/* Windowed WPM Timeline Bars */}
                        {speechAnalysis.wpm_data?.windowed_wpm && speechAnalysis.wpm_data.windowed_wpm.length > 0 && (
                          <div>
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block', marginBottom: '6px', fontWeight: 700, textTransform: 'uppercase' }}>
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
                                  <div style={{ fontWeight: 700, color: win.wpm >= 110 && win.wpm <= 160 ? '#059669' : (win.wpm > 0 ? '#d97706' : 'var(--text-muted)') }}>{win.wpm}</div>
                                  <div style={{ color: 'var(--text-muted)', fontSize: '0.65rem' }}>{win.window_start}s-{win.window_end}s</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Long Pauses Card */}
                      <div style={{
                        background: '#ffffff',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '20px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Clock size={18} color="#1d4ed8" />
                            <span>Long Pauses</span>
                            <MetricInfoTip
                              title="Long pauses"
                              formula={`silent gap between consecutive words ≥ ${speechAnalysis.long_pause_threshold_seconds ?? '?'}s`}
                              limitation="Computed from word timestamps, so leading/trailing silence at the start and end of the recording is not counted as a pause."
                            >
                              Silence between consecutive words that meets or exceeds the pause threshold.
                            </MetricInfoTip>
                          </h4>
                          <span className="badge-pill">
                            {speechAnalysis.long_pauses?.length || 0} Pauses
                          </span>
                        </div>

                        {speechAnalysis.long_pauses && speechAnalysis.long_pauses.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                            {speechAnalysis.long_pauses.map((pause, idx) => (
                              <Seekable key={idx} t={pause.start_time} as="div" style={{
                                background: '#eff6ff',
                                border: '1px solid #bfdbfe',
                                color: '#1e3a8a',
                                padding: '6px 12px',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '0.8rem',
                                display: 'flex',
                                justifyContent: 'space-between'
                              }}>
                                <span>Gap: {pause.start_time}s ➔ {pause.end_time}s</span>
                                <strong>{pause.duration}s pause</strong>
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
                      <div style={{
                        background: '#ffffff',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '20px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Repeat size={18} color="#1d4ed8" />
                            <span>Repetitions</span>
                            <MetricInfoTip
                              title="Repetitions"
                              formula="exact repeated words, and 2-4 word phrases re-occurring within a 10s window; overlapping matches deduplicated"
                              limitation="Exact matches only — common expressions and normal grammatical repetition are not flagged."
                            >
                              Repeated words or phrases spoken again within a ten-second window.
                            </MetricInfoTip>
                          </h4>
                          <span className="badge-pill">
                            {speechAnalysis.repetitions?.length || 0} Detected
                          </span>
                        </div>

                        {speechAnalysis.repetitions && speechAnalysis.repetitions.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '140px', overflowY: 'auto' }}>
                            {speechAnalysis.repetitions.map((rep, idx) => (
                              <Seekable key={idx} t={rep.timestamp} as="div" style={{
                                background: '#eff6ff',
                                border: '1px solid #bfdbfe',
                                color: '#1e3a8a',
                                padding: '6px 12px',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '0.8rem',
                                display: 'flex',
                                justifyContent: 'space-between'
                              }}>
                                <span>"{rep.phrase}"</span>
                                <span>@{rep.timestamp}s ({rep.count}x)</span>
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
                  </div>
                )}

                {/* VISUAL ANALYSIS DASHBOARD RESULTS */}
                {visualAnalysis && (
                  <div style={{
                    borderTop: '2px dashed #e2e8f0',
                    paddingTop: '28px',
                    marginTop: '8px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '20px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <ImageIcon size={20} color="#0369a1" />
                        <span>Visual Analysis Insights</span>
                      </h3>
                      <span className="badge-pill" style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd' }}>
                        {visualAnalysis.face_sampling_fps != null || visualAnalysis.body_sampling_fps != null
                          ? `Sampled: ${visualAnalysis.face_sampling_fps ?? '?'} FPS face · ${visualAnalysis.body_sampling_fps ?? '?'} FPS body`
                          : 'MediaPipe 2.5 FPS Face & 1 FPS Body'}
                      </span>
                    </div>

                    <div className="metrics-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      {/* Eye Contact Card */}
                      <div style={{ background: '#ffffff', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            Eye Contact Rate
                            <MetricInfoTip
                              title="Eye contact rate"
                              formula="looking frames ÷ frames with a visible face"
                              limitation="Frames with no visible face are skipped. Quick glances under ~0.4s can be missed. Measures camera framing, not attention."
                            >
                              Share of face-visible frames where you looked at the camera.
                            </MetricInfoTip>
                          </h4>
                          <strong style={{ fontSize: '1.1rem', color: '#0369a1' }}>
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
                        <MetricBar value={visualAnalysis.eye_contact?.eye_contact_percentage} color="#0369a1" />
                      </div>

                      {/* Posture Card */}
                      <div style={{ background: '#ffffff', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            Posture Score
                            <MetricInfoTip
                              title="Posture score"
                              formula="good-posture frames ÷ body frames with a detectable pose (trained 4-feature classifier on shoulder/spine geometry; falls back to shoulder-tilt ≥10° / spine-angle ≥15° thresholds if the model is missing)"
                              limitation="Frames without a detectable body pose are excluded, not counted as good. Sampling is at the body frame rate — posture changes between samples are invisible."
                            >
                              Share of body frames classified as upright.
                            </MetricInfoTip>
                          </h4>
                          <strong style={{ fontSize: '1.1rem', color: '#15803d' }}>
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
                        <MetricBar value={visualAnalysis.posture?.total_frames_analyzed ? visualAnalysis.posture.posture_score : 0} color="#15803d" />
                      </div>

                      {/* Gesture Usage Card */}
                      <div style={{ background: '#ffffff', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            Hand Gestures
                            <MetricInfoTip
                              title="Active hand share"
                              formula="frames with ≥1 hand detected ÷ body frames analysed; classification: <15% too few, 15-60% average, >60% too many"
                              limitation="A visible hand counts as active — hand visibility, not deliberate gesturing. Frames with no pose/hand detection are excluded."
                            >
                              Share of frames with at least one hand detected.
                            </MetricInfoTip>
                          </h4>
                          <span className="badge-pill" style={{ textTransform: 'capitalize' }}>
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
                        <MetricBar
                          value={visualAnalysis.gesture?.active_hand_percentage}
                          color={visualAnalysis.gesture?.gesture_usage_classification === 'average' ? '#15803d' : '#b45309'}
                        />
                      </div>

                      {/* Head Stability Card (share of frames WITHOUT rapid head movement) */}
                      <div style={{ background: '#ffffff', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-lg)', padding: '20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            Head Stability
                            <MetricInfoTip
                              title="Head stability"
                              formula="100 × (1 − rapid samples ÷ landmark samples); a sample is rapid when angular velocity between consecutive landmark samples > 45°/s (single-sample spikes rejected, events merged within 1s)"
                              limitation="Requires ≥8 landmark samples and ≥10% coverage of sampled frames, else shown as unavailable. Stability and rapid-movement counts measure the same series at different granularity — a mostly-steady talk can still contain a few events. This is not a measure of confidence."
                            >
                              Share of landmark samples below the rapid-movement threshold.
                            </MetricInfoTip>
                          </h4>
                          {visualAnalysis.head_movement?.head_movement_score != null ? (
                            <strong style={{ fontSize: '1.1rem', color: '#1d4ed8' }}>
                              {visualAnalysis.head_movement.head_movement_score}%
                            </strong>
                          ) : (
                            <span className="badge-pill" style={{ background: '#f1f5f9', color: '#64748b', border: '1px solid #e2e8f0' }}>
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
                            <MetricBar value={visualAnalysis.head_movement?.head_movement_score} color="#1d4ed8" />
                          </>
                        ) : (
                          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: 0 }}>
                            Not enough clear face tracking to measure head stillness — try a brighter, closer take.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        </ReportVideoProvider>
      </div>
    </div>
  );
}
