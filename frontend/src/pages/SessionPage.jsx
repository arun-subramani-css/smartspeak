import React, { useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { StatusTracker } from '../components/StatusTracker';
import { apiFetch } from '../api/client';
import { useProfiles } from '../ProfileContext';

/**
 * SessionPage — backs both /analysis/:sessionId (session overview and
 * processing status) and /analysis/:sessionId/report (detailed analysis
 * report). The session id comes from the URL, so deep links, refreshes and
 * browser Back/Forward all recover the exact session from the backend —
 * no client-side session store to go stale. StatusTracker fetches strictly
 * by this id and drops stale responses (A2/A4 isolation guards).
 *
 * "Compare with previous" loads the profile-scoped history to find the
 * predecessor, then navigates to /compare so the pair is URL-addressable
 * too. Profile switches land on /dashboard (App enforces that), so a
 * report for another profile is never reachable by accident.
 */
export function SessionPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const { activeProfileId } = useProfiles();

  const handleCompareWithPrevious = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: '25', completed_only: 'true' });
      if (activeProfileId) params.set('profile_id', activeProfileId);
      const data = await apiFetch(`/api/v1/sessions/history?${params.toString()}`);
      const list = data.sessions || [];
      const idx = list.findIndex((s) => s.session_id === sessionId);
      if (idx >= 0 && idx + 1 < list.length) {
        navigate(`/compare?newer=${encodeURIComponent(sessionId)}&older=${encodeURIComponent(list[idx + 1].session_id)}`);
      }
    } catch {
      /* history unavailable — silently skip, same as before */
    }
  }, [activeProfileId, navigate, sessionId]);

  return (
    <div className="animate-fade-in">
      <StatusTracker
        key={sessionId}
        sessionId={sessionId}
        onReset={() => navigate('/analyze')}
        onCompareWithPrevious={handleCompareWithPrevious}
      />
    </div>
  );
}

export default SessionPage;
