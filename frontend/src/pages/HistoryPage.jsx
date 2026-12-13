import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RecentReports } from '../components/RecentReports';
import { useProfiles } from '../ProfileContext';

/**
 * HistoryPage — /history: completed sessions for the active profile.
 */
export function HistoryPage() {
  const { activeProfileId, activeProfile } = useProfiles();
  const navigate = useNavigate();

  const [bump, setBump] = useState(0);
  useEffect(() => {
    setBump((b) => b + 1);
  }, [activeProfileId]);

  return (
    <div className="animate-fade-in">
      <div className="page-head">
        <div>
          <h1 className="page-title">
            {activeProfile ? `${activeProfile.name}'s sessions` : 'Session history'}
          </h1>
          <p className="page-sub">
            {activeProfileId
              ? 'Every completed analysis for this profile, newest first. Open one to replay its report.'
              : 'Select a profile to see its sessions.'}
          </p>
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
        <div className="panel" style={{ padding: '40px 24px' }}>
          <p style={{ fontSize: 15, color: 'var(--text-secondary)', margin: 0 }}>
            Use the profile picker in the header to choose whose history to view.
          </p>
        </div>
      )}
    </div>
  );
}

export default HistoryPage;

