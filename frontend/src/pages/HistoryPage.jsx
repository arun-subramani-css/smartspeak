import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mic } from 'lucide-react';
import { RecentReports } from '../components/RecentReports';
import { useProfiles } from '../ProfileContext';

/**
 * HistoryPage — /history: Session History matching Reference Image 3.
 *
 * Hero section:
 * - "Speaking History" pill
 * - Large title "Session History", with "History" in burgundy
 * - Description: "Every completed analysis for the active profile. Click one to reopen its report."
 * - Decorative microphone illustration
 * - Active profile scope indicator
 * - Completed sessions list with pagination and search filter
 */
export function HistoryPage() {
  const { activeProfileId, activeProfile } = useProfiles();
  const navigate = useNavigate();

  const [bump, setBump] = useState(0);
  useEffect(() => {
    setBump((b) => b + 1);
  }, [activeProfileId]);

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
          marginBottom: 20,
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
            Speaking History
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
            Session <span style={{ color: 'var(--accent)' }}>History</span>
          </h1>

          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: 1.5 }}>
            {activeProfileId
              ? 'Every completed analysis for the active profile. Click one to reopen its report.'
              : 'Select a profile to see its sessions.'}
          </p>

          {activeProfile && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                marginTop: 16,
                padding: '6px 14px',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.82rem',
              }}
            >
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>Viewing:</span>
              <strong style={{ color: 'var(--text-primary)' }}>{activeProfile.name}</strong>
            </div>
          )}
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
          <Mic size={42} color="var(--accent)" />
        </div>
      </div>

      {activeProfileId ? (
        <RecentReports
          key={`${activeProfileId}-${bump}`}
          profileId={activeProfileId}
          limit={10}
          heading="Completed sessions"
          onOpenSession={(id) => navigate(`/analysis/${id}`)}
          onCompareSession={(id, prevId) =>
            navigate(`/compare?newer=${encodeURIComponent(id)}&older=${encodeURIComponent(prevId)}`)
          }
        />
      ) : (
        <div
          style={{
            textAlign: 'center',
            padding: '48px 24px',
            background: '#ffffff',
            borderRadius: 'var(--radius-xl)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <p style={{ fontSize: '0.95rem', color: 'var(--text-muted)', margin: 0 }}>
            Use the profile picker in the header to choose whose history to view.
          </p>
        </div>
      )}
    </div>
  );
}

export default HistoryPage;

