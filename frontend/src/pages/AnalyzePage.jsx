import React from 'react';
import { useNavigate } from 'react-router-dom';
import { VideoUploader } from '../components/VideoUploader';
import { useProfiles } from '../ProfileContext';

/**
 * AnalyzePage — /analyze: Video Ingestion.
 *
 * Recreates the Video Ingestion page using Reference Screenshot 2.
 */
export function AnalyzePage() {
  const { activeProfileId } = useProfiles();
  const navigate = useNavigate();

  return (
    <div className="animate-fade-in" style={{ maxWidth: '820px', margin: '0 auto' }}>
      <h1 className="sr-only" style={{ position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', border: 0 }}>
        Analyze a video
      </h1>
      <VideoUploader
        onUploadSuccess={(sessionId) => navigate(`/analysis/${sessionId}`)}
        profileId={activeProfileId}
      />
    </div>
  );
}

export default AnalyzePage;

