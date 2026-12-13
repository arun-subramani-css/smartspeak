import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Scoreboard } from '../components/Scoreboard';
import { useProfiles } from '../ProfileContext';

/** ScoreboardPage — dedicated cross-profile ranking view (/scoreboard). */
export function ScoreboardPage() {
  const { activeProfileId } = useProfiles();
  const navigate = useNavigate();

  return (
    <div className="animate-fade-in">
      <div className="page-head">
        <div>
          <h1 className="page-title">Scoreboard</h1>
          <p className="page-sub">
            Profiles ranked by the average of their last three reliable sessions.
          </p>
        </div>
        <div className="page-actions">
          {activeProfileId ? (
            <button type="button" className="btn-light" onClick={() => navigate('/dashboard')} style={{ height: 40 }}>
              <ArrowLeft size={16} strokeWidth={1.5} />
              Back to dashboard
            </button>
          ) : (
            <p style={{ fontSize: 14, color: 'var(--text-muted)' }}>
              Select a profile from the header to return to your own progress.
            </p>
          )}
        </div>
      </div>

      <Scoreboard />
    </div>
  );
}

export default ScoreboardPage;
