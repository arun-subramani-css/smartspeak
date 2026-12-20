import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  RefreshCw, AlertTriangle, Copy, Check, Download, Upload,
} from 'lucide-react';
import { TimelineChart } from './TimelineChart';
import { ReportVideoProvider, ReportVideoPlayer, useReportVideo } from './ReportVideoPlayer';
import { ImprovementPlan } from './ImprovementPlan';
import { GitCompare } from 'lucide-react';
import { apiFetch, APIError } from '../api/client';
import { PreviousSessionStrip } from './PreviousSessionStrip';
import { VocalTensionCard } from './VocalTensionCard';
import { ScorePanel } from './report/ScorePanel';
import { NotesPanel } from './report/NotesPanel';
import { SpeechSection } from './report/SpeechSection';
import { VisualSection } from './report/VisualSection';
import { SourceMedia } from './report/SourceMedia';
import { DeliveryDynamics } from './report/DeliveryDynamics';
import { TakeRating } from './report/TakeRating';
import { LiveVsFinal } from './report/LiveVsFinal';
import { ConfidenceCard } from './report/ConfidenceCard';

// Helpers kept importable from here for existing callers and tests.
export { rewriteFor, formatTimeMSS, groupFeedbackItems } from './report/shared';

// Grace period before the client re-triggers fusion for a session that is
// stuck at ready_for_fusion (e.g. the server restarted mid-pipeline). The
// normal auto-chain gets this long before we assume it was lost.
const FUSION_RETRY_GRACE_MS = 5000;
// AI rewrites are generated in the background after the report itself is
// served; poll for at most ~2 min (a long take on a laptop CPU needs about one).
const REWRITE_POLL_MS = 2500;
const MAX_REWRITE_POLLS = 48;
// Every status before the report exists.
const UNFINISHED = new Set([
  'uploaded', 'processing', 'processed', 'speech_analysis_complete',
  'visual_analysis_complete', 'ready_for_fusion',
]);
// One analysis can fail while the other finishes and moves the status on, so
// a recorded error on an unfinished session also means it has failed.
const hasFailed = (s) => Boolean(s) && (s.status === 'failed' || (UNFINISHED.has(s.status) && Boolean(s.error_reason)));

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
  // Stop waiting for rewrites: the user chose to, or polling ran out.
  const [rewritesSkipped, setRewritesSkipped] = useState(false);
  const [watchedId, setWatchedId] = useState(null); // session seen while still being analyzed
  const [sessionMissing, setSessionMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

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
      if (UNFINISHED.has(data.status)) setWatchedId(sid);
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
    const s = statusData;
    doneRef.current = Boolean(
      sessionMissing ||
      hasFailed(s) ||
      (s && fusionReport &&
        (!s.has_speech_analysis || speechAnalysis) &&
        (!s.has_visual_analysis || visualAnalysis)),
    );
  }, [statusData, fusionReport, speechAnalysis, visualAnalysis, sessionMissing]);

  // Background rewrites: the report arrives without them (they run off the
  // GET path), so poll while the server flags them as pending.
  useEffect(() => {
    if (!rewritesPending || !fusionReport) return undefined;
    if (rewritePollsRef.current >= MAX_REWRITE_POLLS) {
      setRewritesSkipped(true);
      return undefined;
    }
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
    setRewritesSkipped(false);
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

  // The report appears in one piece: while a take is being analyzed only the
  // progress panel shows, until the score, both analyses and the AI rewrites
  // have all arrived. Opening a finished report never waits for rewrites.
  const unfinished = Boolean(statusData) && UNFINISHED.has(statusData.status) && !hasFailed(statusData);
  const partsMissing = Boolean(statusData) && !hasFailed(statusData) && (
    !fusionReport ||
    (statusData.has_speech_analysis && !speechAnalysis) ||
    (statusData.has_visual_analysis && !visualAnalysis)
  );
  const waitingForRewrites = !partsMissing && rewritesPending && !rewritesSkipped && watchedId === sessionId;
  const preparing = !hasFailed(statusData) && (unfinished || partsMissing || waitingForRewrites);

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
  };

  // Retention: media (video/audio/frames) may have been cleaned up while the
  // analytics record survived — never render broken media elements.
  const mediaDeleted = Boolean(statusData?.media_deleted);

  const isProcessedOrAnalyzed = statusData?.status === 'processed' || statusData?.status === 'speech_analysis_complete' || statusData?.status === 'visual_analysis_complete' || statusData?.status === 'ready_for_fusion' || statusData?.status === 'fusion_complete' || statusData?.has_speech_analysis || statusData?.has_visual_analysis || statusData?.has_fusion_report || Boolean(fusionReport);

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
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '4px 0 0' }}>
          {statusData?.original_filename || 'Session'}, generated {new Date().toLocaleString()}
        </p>
      </div>

      <div className="page-head no-print">
        <div style={{ minWidth: 0 }}>
          <h1 className="page-title" style={{ overflowWrap: 'anywhere' }}>
            {statusData?.original_filename || 'Session report'}
          </h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
            {statusData && getStatusBadge(hasFailed(statusData) ? 'failed' : statusData.status)}
            {uploadedLabel && <span className="num" style={{ fontSize: 14, color: 'var(--text-muted)' }}>{uploadedLabel}</span>}
          </div>
        </div>

        <div className="page-actions">
          {fusionReport && !preparing && onCompareWithPrevious && (
            <button onClick={onCompareWithPrevious} className="btn-light" style={{ height: 40 }}>
              <GitCompare size={16} strokeWidth={1.5} />
              <span>Compare with previous</span>
            </button>
          )}
          {fusionReport && !preparing && (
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
        {fusionReport && !preparing && <PreviousSessionStrip sessionId={sessionId} />}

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
            background: 'var(--bad-bg)', border: '1px solid var(--bad-border)', color: 'var(--bad)',
            borderRadius: 'var(--radius-lg)', padding: '14px 18px', fontSize: '0.88rem',
            display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16,
            flexWrap: 'wrap'
          }}>
            <AlertTriangle size={17} style={{ flexShrink: 0 }} />
            {sessionMissing ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span><strong>Session not found:</strong> {error}</span>
                <button onClick={onReset} className="btn-light" style={{ background: 'var(--bg-surface)', borderColor: 'var(--bad-border)' }}>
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
            {preparing && (() => {
              const scoring = !unfinished || statusData.status === 'ready_for_fusion';
              const stageLabels = {
                processing: 'Extracting audio and video frames',
                analyzing: 'Analyzing speech and body language',
                fusion: 'Calculating your score and notes',
              };
              const bars = [
                { key: 'speech_progress', label: 'Speech', data: statusData.speech_progress },
                { key: 'visual_progress', label: 'Visual', data: statusData.visual_progress },
              ].filter((b) => !scoring && b.data && typeof b.data.percent === 'number');
              return (
                <div className="panel" data-testid="report-progress" style={{ padding: '16px 20px', marginBottom: 24 }}>
                  <div role="status" style={{ fontSize: 15, fontWeight: 500, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8, marginBottom: bars.length ? 12 : 0 }}>
                    <RefreshCw size={16} strokeWidth={1.5} className="animate-spin" color="var(--text-muted)" />
                    <span>
                      {waitingForRewrites
                        ? 'Writing suggested rewrites'
                        : stageLabels[scoring ? 'fusion' : statusData.progress_stage] || 'Processing your video'}
                    </span>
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
                    Keep this tab open; the full report appears here when everything is ready.
                  </div>
                  {waitingForRewrites && (
                    <button type="button" className="btn-light" onClick={() => setRewritesSkipped(true)} style={{ marginTop: 12 }}>
                      Show the report now
                    </button>
                  )}
                </div>
              );
            })()}

            {/* Error Banner */}
            {hasFailed(statusData) && (
              <div style={{
                padding: '18px',
                background: 'var(--bad-bg)',
                border: '1px solid var(--bad-border)',
                borderRadius: 'var(--radius-lg)',
                color: 'var(--bad)',
                marginBottom: '24px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 15, marginBottom: 4 }}>
                  <AlertTriangle size={16} strokeWidth={1.5} />
                  <span>Processing failed</span>
                </div>
                <p style={{ fontSize: '0.875rem', color: 'var(--bad)', marginBottom: '12px' }}>
                  Reason: {statusData.error_reason || 'Unknown decoding or speech analysis error.'}
                </p>
                <button onClick={onReset} className="btn-light" style={{ background: 'var(--bg-surface)', borderColor: 'var(--bad-border)' }}>
                  <span>Try uploading again</span>
                </button>
              </div>
            )}

            {!preparing && <ReportWorkspace>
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
                {fusionReport && (
                  <>
                    <ScorePanel fusionReport={fusionReport} />

                    {/* Confidence: an estimate beside the index, never part of it. */}
                    <ConfidenceCard report={fusionReport.confidence_report} />

                    {/* Live takes only: how close the live estimate came. */}
                    <LiveVsFinal
                      estimate={statusData?.live_estimate}
                      fusionReport={fusionReport}
                      speechAnalysis={speechAnalysis}
                      visualAnalysis={visualAnalysis}
                    />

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

                    {/* Improvement plan — prescriptive actions right under the score */}
                    <ImprovementPlan fusionReport={fusionReport} />

                    <NotesPanel fusionReport={fusionReport} />

                    {/* Vocal tension: informational, never part of the index. */}
                    <VocalTensionCard stress={fusionReport.stress_analysis} />

                    {/* Delivery dynamics: informational, never part of the index. */}
                    <DeliveryDynamics fusionReport={fusionReport} />

                    {/* Optional self / observer rating: calibration data only. */}
                    <TakeRating sessionId={sessionId} />
                  </>
                )}

                {/* Detailed analysis and the source media */}
                {isProcessedOrAnalyzed && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
                    <SpeechSection speechAnalysis={speechAnalysis} />
                    <VisualSection visualAnalysis={visualAnalysis} />
                    <SourceMedia sessionId={sessionId} statusData={statusData} />
                  </div>
                )}
              </div>
            </ReportWorkspace>}
          </div>
        )}
        </ReportVideoProvider>
    </div>
  );
}
