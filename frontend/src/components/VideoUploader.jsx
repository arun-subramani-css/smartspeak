import React, { useEffect, useRef, useState } from 'react';
import { Upload, FileVideo, AlertCircle, Shield, Film, Waves, X, Loader2, ArrowRight, Video, Smartphone } from 'lucide-react';
import { PracticeRecorder } from './PracticeRecorder';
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

  const handleUpload = (fileOverride) => {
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

  return (
    <div className="pro-card">
      {/* Error Message — shown at top so it's never missed */}
      {errorMessage && (
        <div role="alert" style={{
          margin: '16px 16px 0',
          padding: '12px 16px',
          background: '#fef2f2',
          border: '1px solid #fecaca',
          borderRadius: 'var(--radius-md)',
          color: '#dc2626',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '10px',
          fontSize: '0.875rem'
        }}>
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Header Row */}
      <div className="pro-card-header" style={{ padding: '28px 32px 24px' }}>
        <div style={{ flex: 1, minWidth: 240 }}>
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
            Video Ingestion
          </div>
          <h2 style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
            Video <span style={{ color: 'var(--accent)' }}>Ingestion</span>
          </h2>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginTop: '4px' }}>
            Automated extraction & sampling pipeline
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-end' }}>
            <span className="badge-pill" style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>MAX 500 MB</span>
            <span className="badge-pill" style={{ fontWeight: 600, color: 'var(--text-muted)' }}>.MP4 / .AVI / .MOV / .WEBM</span>
          </div>

          {/* Clapperboard / Video illustration */}
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: '12px',
              background: 'var(--accent-light)',
              color: 'var(--accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid var(--accent-border)',
              flexShrink: 0,
            }}
          >
            <Film size={26} />
          </div>
        </div>
      </div>

      <div className="pro-card-body">
        {/* Required profile — visible for upload, practice and phone pairing */}
        <div style={{ marginBottom: 16 }}>
          <ProfileSelector />
        </div>

        {/* Mode toggle */}
        {!selectedFile && !isUploading && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setMode('upload')}
              aria-pressed={mode === 'upload'}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '7px 16px', borderRadius: 999, fontSize: '0.82rem', fontWeight: 700,
                cursor: 'pointer', transition: 'all 0.15s ease',
                border: `1px solid ${mode === 'upload' ? 'var(--accent)' : 'var(--border-subtle)'}`,
                background: mode === 'upload' ? 'var(--accent-light)' : '#ffffff',
                color: mode === 'upload' ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              <Upload size={14} />
              Upload a file
            </button>
            <button
              type="button"
              onClick={() => setMode('practice')}
              aria-pressed={mode === 'practice'}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '7px 16px', borderRadius: 999, fontSize: '0.82rem', fontWeight: 700,
                cursor: 'pointer', transition: 'all 0.15s ease',
                border: `1px solid ${mode === 'practice' ? 'var(--accent)' : 'var(--border-subtle)'}`,
                background: mode === 'practice' ? 'var(--accent-light)' : '#ffffff',
                color: mode === 'practice' ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              <Video size={14} />
              Practice now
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
        {mode === 'practice' && !selectedFile && needsProfile && (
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
            <div style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              background: 'var(--accent-light)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
              color: 'var(--accent)'
            }}>
              <Upload size={26} />
            </div>

            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '6px' }}>
              Drag and drop video recording here
            </h3>

            <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
              or <span style={{ color: 'var(--accent)', fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: '3px' }}>browse files</span> to select manually
            </p>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '14px' }}>
              Tip: frame yourself from the waist up, with good lighting and minimal background noise, for the most accurate analysis.
            </p>
          </div>
        )}

        {/* Selected file card (both modes — practice sets the recorded file here too) */}
        {selectedFile && (
          <div style={{
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '20px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '10px',
                  background: 'var(--accent-light)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--accent)'
                }}>
                  <FileVideo size={22} />
                </div>
                <div>
                  <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {selectedFile.name}
                  </h4>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB • {selectedFile.type || 'video'}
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
                    Uploading video stream...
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
          style={{ width: '100%', padding: '14px', marginTop: '20px' }}
        >
          {isUploading ? (
            <>
              <Loader2 size={18} className="animate-spin" />
              <span>Uploading…</span>
            </>
          ) : (
            <>
              <span>Start Analysis</span>
              <ArrowRight size={18} />
            </>
          )}
        </button>

        {/* 3 Info Boxes at Card Bottom */}
        <div style={{ display: 'flex', gap: '16px', marginTop: '20px' }}>
          <div className="info-box">
            <div className="info-box-icon">
              <Shield size={20} />
            </div>
            <div>
              <div className="info-box-title">Validated</div>
              <div className="info-box-sub">Security scanning</div>
            </div>
          </div>

          <div className="info-box">
            <div className="info-box-icon">
              <Film size={20} />
            </div>
            <div>
              <div className="info-box-title">1 FPS Sampling</div>
              <div className="info-box-sub">Posture analysis</div>
            </div>
          </div>

          <div className="info-box">
            <div className="info-box-icon">
              <Waves size={20} />
            </div>
            <div>
              <div className="info-box-title">16kHz Mono</div>
              <div className="info-box-sub">Whisper audio</div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
