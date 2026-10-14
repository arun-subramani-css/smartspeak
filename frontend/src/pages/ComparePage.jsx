import React, { useCallback, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SessionCompare } from '../components/SessionCompare';

/**
 * ComparePage — /compare?newer=<id>&older=<id>: side-by-side comparison of
 * two sessions. The pair lives in the URL, so comparisons survive refresh
 * and Back/Forward like every other view. Both ids are required; without
 * them we return to the dashboard instead of comparing garbage.
 */
export function ComparePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const newerId = params.get('newer');
  const olderId = params.get('older');
  const [closed, setClosed] = useState(false);

  const openSession = useCallback((id) => navigate(`/analysis/${id}`), [navigate]);

  if (!newerId || !olderId || closed) {
    return (
      <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-secondary)' }}>
        <p style={{ marginBottom: '12px' }}>
          {!newerId || !olderId
            ? 'A comparison needs two session links.'
            : 'Comparison closed.'}
        </p>
        <button type="button" className="btn-light" onClick={() => navigate(-1)}>
          Go back
        </button>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <SessionCompare
        olderId={olderId}
        newerId={newerId}
        onOpenSession={openSession}
        onClose={() => { setClosed(true); navigate('/'); }}
      />
    </div>
  );
}

export default ComparePage;
