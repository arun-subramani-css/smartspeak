import React from 'react';
import { useNavigate } from 'react-router-dom';
import { VideoUploader } from '../components/VideoUploader';
import { useProfiles } from '../ProfileContext';

/**
 * AnalyzePage — /analyze: upload, record in the browser, or pair a phone.
 */
export function AnalyzePage() {
  const { activeProfileId } = useProfiles();
  const navigate = useNavigate();

  return (
    <div className="animate-fade-in">
      <div className="page-head">
        <div>
          <h1 className="page-title">Analyze a video</h1>
          <p className="page-sub">
            Upload a recording or record a take here. The report marks every filler,
            pause and glance away on the timeline of your talk.
          </p>
        </div>
      </div>
      <VideoUploader
        onUploadSuccess={(sessionId) => navigate(`/analysis/${sessionId}`)}
        profileId={activeProfileId}
      />
    </div>
  );
}

export default AnalyzePage;
