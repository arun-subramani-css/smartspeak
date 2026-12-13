import React, { useEffect, useRef, useState } from 'react';
import { Upload, FileVideo, AlertCircle, X, Loader2, ArrowRight, Video, Smartphone, Radio } from 'lucide-react';
import { PracticeRecorder } from './PracticeRecorder';
import { LivePractice } from './LivePractice';
import { PhonePairPanel } from './PhonePairPanel';
import { ProfileSelector } from './ProfileSelector';
import { useProfiles } from '../ProfileContext';

const MAX_SIZE_MB = 500;
const ALLOWED_EXTENSIONS = ['.mp4', '.avi', '.mov', '.webm'];

export function VideoUploader({ onUploadSuccess, profileId }) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [mode, setMode] = useState('upload'); // 'upload' | 'practice'
  // 'Use phone camera' panel — also auto-shown when this machine has no
  // usable webcam (none detected, insecure origin, or permission denied).
  const [pairMode, setPairMode] = useState(false);
  const autoPhoneRef = useRef(false); // one-shot: manual return must stick
  const fileInputRef = useRef(null);

  // Required profile for every ingest flow (Part 1). The active profile
  // (last-used, from ProfileContext) is the only assignable choice;
  // "Unassigned" and "nothing selected" both count as not chosen, and the
  // submit paths below are blocked until a real profile is selected. The
  // profileId prop (passed by App) wins; without it the component falls
  // back to the context's active profile so it also works standalone.
  const profilesCtx = useProfiles();
  const activeName = profilesCtx?.activeProfile?.name;
  const resolvedProfileId = profileId ?? profilesCtx?.activeProfileId ?? null;
  const assignableProfileId =
    activeName && activeName.toLowerCase() === 'unassigned' ? null : resolvedProfileId;
  const needsProfile = !assignableProfileId;

  // Auto-switch to the phone panel when no camera can possibly work here.
  useEffect(() => {
    if (mode !== 'practice' || autoPhoneRef.current) return undefined;
    let cancelled = false;
    const maybeAutoSwitch = () => {
      if (cancelled || autoPhoneRef.current) return;
      autoPhoneRef.current = true;
      setPairMode(true);
    };
    const check = async () => {
      // Insecure origins (plain-HTTP over the LAN) expose no mediaDevices
      // at all — in-browser recording is impossible there.
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        maybeAutoSwitch();
        return;
      }
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled && !devices.some((d) => d.kind === 'videoinput')) {
          maybeAutoSwitch();
        }
      } catch {
        /* can't enumerate — leave the recorder visible */
      }
    };
    check();
    return () => { cancelled = true; };
  }, [mode]);

  const handleCameraUnavailable = () => {
    // Fires from PracticeRecorder on unsupported/denied/missing camera.
    if (autoPhoneRef.current) return;
    autoPhoneRef.current = true;
    setPairMode(true);
  };

  const validateFile = (file) => {
    if (!file) return 'No file selected.';

    const ext = '.' + file.name.split('.').pop().toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return `Unsupported file format '${ext}'. Please upload an .MP4, .AVI, .MOV, or .WEBM video file.`;
    }

    const sizeMB = file.size / (1024 * 1024);
    if (sizeMB > MAX_SIZE_MB) {
      return `File size (${sizeMB.toFixed(1)} MB) exceeds maximum allowed limit of ${MAX_SIZE_MB} MB.`;
    }

    return null;
  };

  const handleFileChange = (e) => {
    setErrorMessage('');
    const file = e.target.files[0];
    if (file) {
      const err = validateFile(file);
      if (err) {
        setErrorMessage(err);
        setSelectedFile(null);
      } else {
        setSelectedFile(file);
      }
    }
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    setErrorMessage('');

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      const err = validateFile(file);
      if (err) {
        setErrorMessage(err);
        setSelectedFile(null);
      } else {
        setSelectedFile(file);
      }
    }
  };

  const handleUpload = (fileOverride, liveEstimate = null) => {
    const fileToUpload = fileOverride || selectedFile;
    if (!fileToUpload) return;

    // Every submit path (dropzone CTA and the practice recorder) must carry
    // a real profile — "Unassigned" is not a normal choice.
    if (needsProfile) {
      setErrorMessage('Choose a profile for this recording before starting the analysis.');
      return;
    }

    const validationError = validateFile(fileToUpload);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setErrorMessage('');

    const formData = new FormData();
    formData.append('video', fileToUpload);
    // Scope the new session to the chosen person profile (guaranteed
    // assignable by the needsProfile guard above).
    if (assignableProfileId) formData.append('profile_id', assignableProfileId);
    // Live takes carry their last live snapshot (the server keeps only the
    // fields the report compares).
    if (liveEstimate && typeof liveEstimate.smartspeak_index === 'number') {
      const { smartspeak_index, grade, verbal_score, non_verbal_score, elapsed, metrics } = liveEstimate;
      formData.append('live_estimate', JSON.stringify({
        smartspeak_index, grade, verbal_score, non_verbal_score, elapsed, metrics,
      }));
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/v1/upload', true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const percent = Math.round((event.loaded / event.total) * 100);
        setUploadProgress(percent);
      }
    };

    xhr.onload = () => {
      setIsUploading(false);
      if (xhr.status === 201 || xhr.status === 200) {
        try {
          const response = JSON.parse(xhr.responseText);
          if (onUploadSuccess) {
            onUploadSuccess(response.session_id);
          }
        } catch (_e) {
          setErrorMessage('Upload completed, but server returned an invalid response.');
        }
      } else {
        try {
          const res = JSON.parse(xhr.responseText);
          setErrorMessage(res.detail || `Upload rejected (HTTP ${xhr.status})`);
        } catch (_e) {
          setErrorMessage(`Upload failed with status code ${xhr.status}`);
        }
      }
    };

    xhr.onerror = () => {
      setIsUploading(false);
      setErrorMessage('Network communication error. Please ensure the backend server is running.');
    };

    xhr.send(formData);
  };

  const clearSelection = () => {
    setSelectedFile(null);
    setErrorMessage('');
    setUploadProgress(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const segBtn = (active) => ({
    display: 'inline-flex', alignItems: 'center', gap: 8,
    height: 32, padding: '0 12px', borderRadius: 6, fontSize: 14, fontWeight: 500,
    cursor: 'pointer', border: 'none',
    transition: 'background-color 120ms ease, color 120ms ease',
    background: active ? 'var(--bg-surface)' : 'transparent',
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
    boxShadow: active ? '0 0 0 1px var(--border-subtle), var(--shadow-xs)' : 'none',
  });

  return (
    <div className={`analyze-layout${mode === 'live' ? ' live-mode' : ''}`}>
    <div className="pro-card">
      {/* Error Message — shown at top so it's never missed */}
      {errorMessage && (
        <div role="alert" style={{
          margin: '16px 16px 0',
          padding: '12px 16px',
          background: 'var(--bad-bg)',
          border: '1px solid var(--bad-border)',
          borderRadius: 'var(--radius-md)',
          color: 'var(--bad)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: 8,
          fontSize: 14
        }}>
          <AlertCircle size={16} strokeWidth={1.5} style={{ flexShrink: 0, marginTop: 3 }} />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="pro-card-body">
        {/* Required profile — visible for upload, practice and phone pairing */}
        <div style={{ marginBottom: 16 }}>
          <ProfileSelector />
        </div>

        {/* Mode toggle */}
        {!selectedFile && !isUploading && (
          <div role="group" aria-label="How to add a video" style={{ display: 'inline-flex', gap: 2, padding: 2, marginBottom: 16, borderRadius: 8, background: 'var(--bg-subtle)' }}>
            <button type="button" onClick={() => setMode('upload')} aria-pressed={mode === 'upload'} style={segBtn(mode === 'upload')}>
              <Upload size={16} strokeWidth={1.5} />
              Upload a file
            </button>
            <button type="button" onClick={() => setMode('practice')} aria-pressed={mode === 'practice'} style={segBtn(mode === 'practice')}>
              <Video size={16} strokeWidth={1.5} />
              Practice now
            </button>
            <button type="button" onClick={() => setMode('live')} aria-pressed={mode === 'live'} style={segBtn(mode === 'live')}>
              <Radio size={16} strokeWidth={1.5} />
              Live practice
            </button>
          </div>
        )}

        {/* Hidden File Input */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept=".mp4,.avi,.mov,.webm"
          style={{ display: 'none' }}
        />

        {/* Practice without a chosen profile: point back at the selector
            instead of recording or minting a pairing token. */}
        {(mode === 'practice' || mode === 'live') && !selectedFile && needsProfile && (
          <div role="status" style={{
            padding: '14px 16px', background: 'var(--bg-subtle)',
            border: '1px dashed var(--border-strong)', borderRadius: 'var(--radius-md)',
            fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'center',
          }}>
            Choose a profile above to practice, record or pair your phone — every
            take is saved to that profile.
          </div>
        )}

        {/* Practice Mode — record in browser (or pair a phone), then reuse
            the exact upload flow */}
        {mode === 'practice' && !selectedFile && !needsProfile && (pairMode ? (
          <PhonePairPanel
            onSessionReady={onUploadSuccess}
            profileId={assignableProfileId}
            onCancel={() => setPairMode(false)}
          />
        ) : (
          <>
            <PracticeRecorder
              onRecordingReady={(file) => {
                setMode('upload');
                setSelectedFile(file);
                setErrorMessage('');
                handleUpload(file); // straight into the existing flow
              }}
              onCancel={() => setMode('upload')}
              onCameraUnavailable={handleCameraUnavailable}
            />
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
              <button
                type="button"
                className="btn-light"
                onClick={() => setPairMode(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Smartphone size={15} />
                <span>Use phone camera</span>
              </button>
            </div>
          </>
        ))}

        {/* Live practice — scored while recording, then the normal upload */}
        {mode === 'live' && !selectedFile && !needsProfile && (
          <LivePractice
            onRecordingReady={(file, liveEstimate) => {
              setMode('upload');
              setSelectedFile(file);
              setErrorMessage('');
              handleUpload(file, liveEstimate);
            }}
            onCancel={() => setMode('upload')}
          />
        )}

        {/* Dropzone */}
        {mode === 'upload' && !selectedFile && (
          <div
            className={`exact-dropzone ${dragActive ? 'active' : ''}`}
            onDragEnter={handleDrag}
            onDragOver={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            role="button"
            tabIndex={0}
            aria-label="Upload a video recording: drag and drop here, or press Enter to browse files"
          >
            <Upload size={24} strokeWidth={1.5} color="var(--text-muted)" style={{ marginBottom: 12 }} />

            <h3 style={{ fontSize: 16, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 4 }}>
              Drag and drop video recording here
            </h3>

            <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
              or <span style={{ color: 'var(--accent)', fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: '3px' }}>browse files</span>
            </p>
            <p className="num" style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 16 }}>
              MP4, MOV, AVI or WEBM, up to {MAX_SIZE_MB} MB
            </p>
          </div>
        )}

        {/* Selected file card (both modes — practice sets the recorded file here too) */}
        {selectedFile && (
          <div style={{
            background: 'var(--bg-surface-hover)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: 16
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <FileVideo size={20} strokeWidth={1.5} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <h4 style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {selectedFile.name}
                  </h4>
                  <p className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {(selectedFile.size / (1024 * 1024)).toFixed(1)} MB
                  </p>
                </div>
              </div>

              {!isUploading && (
                <button onClick={clearSelection} className="btn-light">
                  <X size={16} />
                  <span>Remove</span>
                </button>
              )}
            </div>

            {/* Upload Progress */}
            {isUploading && (
              <div style={{ marginTop: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: '6px', color: 'var(--text-secondary)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Loader2 size={16} className="animate-spin" color="var(--accent)" />
                    Uploading
                  </span>
                  <strong style={{ color: 'var(--text-primary)' }}>{uploadProgress}%</strong>
                </div>
                <div className="pro-progress-bg">
                  <div className="pro-progress-fill" style={{ width: `${uploadProgress}%` }} />
                </div>
              </div>
            )}
          </div>
        )}

        {/* CTA — stable so it never flashes */}
        <button
          className="btn-primary"
          onClick={() => handleUpload()}
          disabled={!selectedFile || isUploading || needsProfile}
          style={{ width: '100%', height: 44, marginTop: 20 }}
        >
          {isUploading ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>Uploading…</span>
            </>
          ) : (
            <>
              <span>Start Analysis</span>
              <ArrowRight size={16} strokeWidth={1.5} />
            </>
          )}
        </button>
      </div>
    </div>

    <aside className="analyze-aside" aria-label="Recording tips">
      <h2 className="section-title" style={{ fontSize: 15 }}>For a reliable report</h2>
      <ul className="tip-list">
        <li>Frame yourself from the waist up so hands and posture are visible.</li>
        <li>Face a window or lamp; a lit face keeps eye contact readable.</li>
        <li>Record in a quiet room. Background noise skews the voice measures.</li>
        <li>Speak for at least 30 seconds. Shorter takes skip some measures.</li>
      </ul>
      <h2 className="section-title" style={{ fontSize: 15, marginTop: 24 }}>What happens next</h2>
      <ol className="tip-list">
        <li>Your file is checked and stored on this computer.</li>
        <li>Speech is transcribed and every word is timed.</li>
        <li>Frames are sampled for eye contact, posture, gestures and head movement.</li>
        <li>Both are lined up into one report with timecodes you can jump to.</li>
      </ol>
    </aside>
    </div>
  );
}
