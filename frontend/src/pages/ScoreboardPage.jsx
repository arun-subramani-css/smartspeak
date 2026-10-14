import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Trophy, Minus } from 'lucide-react';
import { Scoreboard } from '../components/Scoreboard';
import { useProfiles } from '../ProfileContext';

/** ScoreboardPage — dedicated cross-profile ranking view (/scoreboard). */
export function ScoreboardPage() {
  const { activeProfileId } = useProfiles();
  const navigate = useNavigate();

  return (
    <div className="animate-fade-in" style={{ maxWidth: 960, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
        <Trophy size={22} color="var(--accent)" />
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            Scoreboard
          </h1>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
            How every reliable profile ranks across the last three sessions.
          </p>
        </div>
      </div>

      {activeProfileId ? (
        <div style={{ marginTop: 16 }}>
          <button
            type="button"
            className="btn-light"
            onClick={() => navigate('/dashboard')}
            style={{ marginBottom: 16 }}
          >
            <Minus size={15} />
            Back to dashboard
          </button>
        </div>
      ) : (
        <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginTop: 16 }}>
          Select a profile from the header to return to your own progress.
        </p>
      )}

      <Scoreboard />
    </div>
  );
}

export default ScoreboardPage;
