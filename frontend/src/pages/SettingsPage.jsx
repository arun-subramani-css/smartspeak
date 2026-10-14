import React, { useEffect, useState } from 'react';
import {
  Settings,
  RefreshCw,
  AlertTriangle,
  Sliders,
  Cpu,
  MessageSquare,
  Volume2,
  Clock,
  Eye,
  Camera,
  Activity,
  HardDrive,
  FileCheck,
  CheckCircle,
} from 'lucide-react';
import { apiFetch } from '../api/client';

/**
 * SettingsPage — /settings: Analysis configuration view matching Reference Image 4.
 *
 * Hero section:
 * - Small "Settings" pill
 * - Large title "Settings", with "Settings" in burgundy
 * - Description explaining active configuration & profile management
 * - Decorative gear/settings SVG illustration
 *
 * Analysis configuration card:
 * - Title "Analysis configuration"
 * - Subtitle "These values are used for all new analysis in the platform."
 * - Refresh button
 * - Two-column rows with icons and values live from /api/v1/config
 *
 * Explanation card:
 * - "What these values mean"
 */
export function SettingsPage() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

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
          icon: <Cpu size={16} color="var(--accent)" />,
          label: 'Speech model',
          value: `Whisper ${config.whisper_model} (${config.whisper_engine})`,
        },
        {
          icon: <MessageSquare size={16} color="var(--secondary-accent)" />,
          label: 'Filler vocabulary',
          value: (config.filler_vocabulary || []).map((w) => `"${w}"`).join(', '),
        },
        {
          icon: <Volume2 size={16} color="var(--amber)" />,
          label: 'Always-flagged fillers',
          value: (config.always_fillers || []).map((w) => `"${w}"`).join(', '),
        },
        {
          icon: <MessageSquare size={16} color="var(--blue)" />,
          label: 'Context-checked fillers',
          value: (config.contextual_fillers || []).map((w) => `"${w}"`).join(', '),
        },
        {
          icon: <Clock size={16} color="var(--accent)" />,
          label: 'Long-pause threshold',
          value: `${config.long_pause_threshold_seconds}s silent gap between words`,
        },
        {
          icon: <Activity size={16} color="var(--secondary-accent)" />,
          label: 'Pacing window',
          value: `${config.wpm_window_seconds}s rolling windows, ${config.wpm_window_step_seconds}s step`,
        },
        {
          icon: <Eye size={16} color="var(--blue)" />,
          label: 'Face/head sampling',
          value: `${config.eye_contact_sampling_fps} fps`,
        },
        {
          icon: <Camera size={16} color="var(--accent)" />,
          label: 'Body sampling',
          value: `${config.body_frame_sample_rate_fps} fps (extracted frames)`,
        },
        {
          icon: <Eye size={16} color="var(--amber)" />,
          label: 'Looking-away minimum',
          value: `${config.looking_away_min_duration_seconds}s continuous range`,
        },
        {
          icon: <Activity size={16} color="var(--secondary-accent)" />,
          label: 'Rapid-head threshold',
          value: `${config.head_movement_velocity_threshold_deg_s}°/s angular velocity`,
        },
        {
          icon: <HardDrive size={16} color="var(--accent)" />,
          label: 'Media retention',
          value: `${config.retention_days} days (analytics preserved after cleanup)`,
        },
        {
          icon: <FileCheck size={16} color="var(--blue)" />,
          label: 'Max upload size',
          value: `${config.max_upload_size_mb} MB`,
        },
        {
          icon: <CheckCircle size={16} color="var(--green)" />,
          label: 'Accepted formats',
          value: (config.allowed_extensions || []).join(', '),
        },
      ]
    : [];

  return (
    <div className="animate-fade-in" style={{ maxWidth: 880, margin: '0 auto' }}>
      {/* Hero Section */}
      <div
        style={{
          background: 'linear-gradient(135deg, #ffffff 0%, #fdfcfb 100%)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-xl)',
          padding: '32px 36px',
          boxShadow: 'var(--shadow-card)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 20,
          flexWrap: 'wrap',
          marginBottom: 24,
        }}
      >
        <div style={{ maxWidth: 540 }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 12px',
              background: 'var(--accent-light)',
              border: '1px solid var(--accent-border)',
              borderRadius: 'var(--radius-full)',
              fontSize: '0.75rem',
              color: 'var(--accent)',
              fontWeight: 700,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              marginBottom: 10,
            }}
          >
            System Settings
          </div>

          <h1
            style={{
              fontSize: 'clamp(1.75rem, 3.5vw, 2.2rem)',
              fontWeight: 800,
              color: 'var(--text-primary)',
              letterSpacing: '-0.02em',
              lineHeight: 1.2,
              margin: '0 0 8px',
            }}
          >
            Platform <span style={{ color: 'var(--accent)' }}>Settings</span>
          </h1>

          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: 1.5 }}>
            Analysis configuration currently in effect. Profiles are managed from the header profile picker.
          </p>
        </div>

        {/* Decorative illustration */}
        <div
          style={{
            flexShrink: 0,
            width: 100,
            height: 100,
            borderRadius: '50%',
            background: 'radial-gradient(circle, #fbedee 0%, #ffffff 80%)',
            border: '1px solid var(--accent-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 6px 20px rgba(151, 15, 34, 0.06)',
          }}
        >
          <Settings size={42} color="var(--accent)" />
        </div>
      </div>

      {/* Analysis Configuration Card */}
      <div className="pro-card">
        <div className="pro-card-header" style={{ padding: '22px 28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: '8px',
                background: 'var(--accent-light)',
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Sliders size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                Analysis configuration
              </h2>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '2px 0 0' }}>
                These values are used for all new analysis in the platform.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn-light"
            onClick={fetchConfig}
            disabled={loading}
            style={{ fontWeight: 700 }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="pro-card-body" style={{ padding: '26px 28px' }}>
          {loading && !config && (
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', margin: 0 }}>
              Loading configuration…
            </p>
          )}

          {error && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '12px 14px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 'var(--radius-md)',
                color: '#b91c1c',
                fontSize: '0.85rem',
              }}
            >
              <AlertTriangle size={16} />
              <span>Couldn't load configuration: {error}</span>
            </div>
          )}

          {config && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {rows.map((r) => (
                <div
                  key={r.label}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 16,
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 200 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {r.icon}
                    </div>
                    <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {r.label}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', textAlign: 'right', flex: 1, minWidth: 220 }}>
                    {r.value}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Explanation Card */}
      <div className="pro-card" style={{ marginTop: 20 }}>
        <div className="pro-card-body" style={{ padding: '24px 28px' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 6px' }}>
            What these values mean
          </h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.6 }}>
            These are the thresholds each analysis actually uses — the same parameters appear in the
            info tooltips throughout your reports. Changing them requires updating the backend
            configuration; results for already-analyzed sessions keep the values recorded at
            analysis time, so old reports never silently re-interpret themselves.
          </p>
        </div>
      </div>
    </div>
  );
}

export default SettingsPage;

