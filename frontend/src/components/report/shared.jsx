import React from 'react';
import { useReportVideo } from '../ReportVideoPlayer';
import { humanizeMistakeDescription } from '../mistakeText';

/*
 * Shared report helpers: timecode formatting, feedback grouping, rewrite
 * matching and the small presentational pieces every section uses.
 */

/**
 * Suggested rewrite matching — pairs a fusion mistake with its AI rewrite by
 * timestamp (within tolerance) for speech/compound mistakes only. Returns
 * null for visual mistakes, long pauses, and when rewrites are absent.
 */
export const REWRITE_MATCH_TOLERANCE_S = 0.05;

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
export function RewriteCallout({ rewrite }) {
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

export function scoreColor() {
  // Metric bars are neutral; the number beside them carries the meaning.
  return 'var(--text-secondary)';
}

/** Thin colored progress bar under a metric value. */
export function MetricBar({ value, color }) {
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
export function Seekable({ t, children, style, as: El = 'span', ...rest }) {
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

