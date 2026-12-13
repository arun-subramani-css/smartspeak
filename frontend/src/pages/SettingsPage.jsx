import React, { useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { getTheme, setTheme } from '../theme';

/**
 * SettingsPage — /settings: the analysis configuration currently in effect,
 * read live from /api/v1/config and grouped by what it affects.
 */
export function SettingsPage() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [theme, setThemeState] = useState(getTheme);

  const fetchConfig = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch('/api/v1/config');
      setConfig(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch('/api/v1/config');
        if (!cancelled) setConfig(data);
      } catch (e) {
        if (!cancelled) setError(e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const rows = config
    ? [
        {
          group: 'Speech',
          label: 'Speech model',
          value: `Whisper ${config.whisper_model} (${config.whisper_engine})`,
        },
        {
          group: 'Speech',
          label: 'Filler vocabulary',
          value: (config.filler_vocabulary || []).map((w) => `"${w}"`).join(', '),
        },
        {
          group: 'Speech',
          label: 'Always-flagged fillers',
          value: (config.always_fillers || []).map((w) => `"${w}"`).join(', '),
        },
        {
          group: 'Speech',
          label: 'Context-checked fillers',
          value: (config.contextual_fillers || []).map((w) => `"${w}"`).join(', '),
        },
        {
          group: 'Speech',
          label: 'Long-pause threshold',
          value: `${config.long_pause_threshold_seconds}s silent gap between words`,
        },
        {
          group: 'Speech',
          label: 'Pacing window',
          value: `${config.wpm_window_seconds}s rolling windows, ${config.wpm_window_step_seconds}s step`,
        },
        {
          group: 'Video',
          label: 'Face/head sampling',
          value: `${config.eye_contact_sampling_fps} fps`,
        },
        {
          group: 'Video',
          label: 'Body sampling',
          value: `${config.body_frame_sample_rate_fps} fps (extracted frames)`,
        },
        {
          group: 'Video',
          label: 'Looking-away minimum',
          value: `${config.looking_away_min_duration_seconds}s continuous range`,
        },
        {
          group: 'Video',
          label: 'Rapid-head threshold',
          value: `${config.head_movement_velocity_threshold_deg_s}°/s angular velocity`,
        },
        {
          group: 'Storage and uploads',
          label: 'Media retention',
          value: `${config.retention_days} days (analytics preserved after cleanup)`,
        },
        {
          group: 'Storage and uploads',
          label: 'Max upload size',
          value: `${config.max_upload_size_mb} MB`,
        },
        {
          group: 'Storage and uploads',
          label: 'Accepted formats',
          value: (config.allowed_extensions || []).join(', '),
        },
      ]
    : [];

  const groupNames = ['Speech', 'Video', 'Storage and uploads'];

  return (
    <div className="animate-fade-in">
      <div className="page-head">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-sub">
            The analysis configuration currently in effect. Profiles are managed from the profile picker in the header.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn-light" onClick={fetchConfig} disabled={loading} style={{ height: 40 }}>
            <RefreshCw size={16} strokeWidth={1.5} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="settings-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          {loading && !config && (
            <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>Loading configuration…</p>
          )}

          {error && (
            <div role="alert" style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px',
              background: 'var(--bad-bg)', border: '1px solid var(--bad-border)',
              borderRadius: 'var(--radius-md)', color: 'var(--bad)', fontSize: 14,
            }}>
              <AlertTriangle size={16} strokeWidth={1.5} />
              <span>Couldn't load configuration: {error}</span>
            </div>
          )}

          {config && groupNames.map((g) => (
            <section key={g} className="panel" aria-labelledby={`settings-${g}`}>
              <div className="pro-card-header" style={{ padding: '12px 24px' }}>
                <h2 id={`settings-${g}`} className="section-title" style={{ fontSize: 15 }}>{g}</h2>
              </div>
              <dl className="settings-list">
                {rows.filter((r) => r.group === g).map((r) => (
                  <div key={r.label} className="settings-row">
                    <dt>{r.label}</dt>
                    <dd>{r.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <aside style={{ display: 'flex', flexDirection: 'column', gap: 24, fontSize: 14, color: 'var(--text-secondary)' }}>
          <section aria-labelledby="appearance-heading">
            <h2 id="appearance-heading" className="section-title" style={{ fontSize: 15, marginBottom: 8 }}>Appearance</h2>
            <div role="radiogroup" aria-label="Theme" style={{ display: 'inline-flex', gap: 2, padding: 2, borderRadius: 8, background: 'var(--bg-subtle)' }}>
              {[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([value, label]) => {
                const active = theme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setThemeState(setTheme(value))}
                    style={{
                      height: 32, padding: '0 12px', borderRadius: 6, border: 'none', cursor: 'pointer',
                      fontSize: 14, fontWeight: 500,
                      background: active ? 'var(--bg-surface)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      boxShadow: active ? '0 0 0 1px var(--border-subtle)' : 'none',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <p style={{ marginTop: 8 }}>System follows your computer's light or dark setting. Saved in this browser.</p>
          </section>
          <div>
            <h2 className="section-title" style={{ fontSize: 15, marginBottom: 8 }}>Improve the models</h2>
            <p>
              Label posture frames and confidence clips, and rate your takes, so the models can be
              retrained and checked on more people.{' '}
              <Link to="/label" style={{ color: 'var(--accent)' }}>Open the labeling page</Link>
            </p>
          </div>
          <div>
            <h2 className="section-title" style={{ fontSize: 15, marginBottom: 8 }}>What these values mean</h2>
            <p>
              These are the thresholds each analysis actually uses; the same numbers appear in the
              info tips throughout your reports. Changing them means updating the backend
              configuration. Sessions that were already analyzed keep the values recorded at the
              time, so old reports never quietly change.
            </p>
          </div>
          <div>
            <h2 className="section-title" style={{ fontSize: 15, marginBottom: 8 }}>Vocal tension</h2>
            <p>
              Reports include a vocal tension reading taken from the unfiltered audio: pitch and
              loudness wobble, pitch climbing over the talk, a flat pitch range and pace swings.
              It is a coaching cue, not a medical measure, and it never changes the SmartSpeak Index.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default SettingsPage;
