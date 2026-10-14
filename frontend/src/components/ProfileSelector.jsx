import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { useProfiles } from '../ProfileContext';
import { APIError } from '../api/client';

const RESERVED_NAME = 'Unassigned';

/**
 * ProfileSelector — the required profile chooser for every ingest flow
 * (Part 1). Lives inside the Video Ingestion card so the upload form, the
 * practice recorder and the phone-pairing panel all show it.
 *
 * It is bound to the active profile from ProfileContext: the default is the
 * last-used profile (persisted in localStorage) and any change here also
 * updates the header picker — one source of truth, no divergence.
 *
 * "Unassigned" is never offered as a choice, and "Create new profile" opens
 * an inline name field rather than a separate screen. Renders nothing when
 * no ProfileProvider is present (isolated component tests / old callers).
 */
export function ProfileSelector() {
  const ctx = useProfiles();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (creating) inputRef.current?.focus();
  }, [creating]);

  if (!ctx) return null;

  const { profiles, activeProfileId, activeProfile, selectProfile, createProfile } = ctx;
  const isReserved = (p) => String(p?.name || '').toLowerCase() === RESERVED_NAME.toLowerCase();
  const assignable = (profiles || []).filter((p) => !isReserved(p));
  // An active Unassigned profile counts as "not chosen" for ingest.
  const selectedId = activeProfile && isReserved(activeProfile) ? '' : (activeProfileId || '');

  const startCreate = () => { setError(''); setDraft(''); setCreating(true); };
  const cancelCreate = () => { setCreating(false); setError(''); setDraft(''); };

  const submitCreate = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await createProfile(draft); // server validates; also activates it
      cancelCreate();
    } catch (e) {
      setError(e instanceof APIError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="profile-selector">
      <label
        htmlFor="ingest-profile-select"
        style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}
      >
        Practice profile <span style={{ color: '#dc2626' }} aria-hidden="true">*</span>
        <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}> — uploads, practice and phone pairing are saved to this profile</span>
      </label>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <select
          id="ingest-profile-select"
          aria-label="Profile for this recording"
          required
          value={selectedId}
          onChange={(e) => selectProfile(e.target.value)}
          style={{
            minWidth: 200, padding: '8px 10px', borderRadius: 8,
            border: '1px solid var(--border-subtle)', fontSize: '0.85rem',
            fontWeight: selectedId ? 700 : 500,
            color: selectedId ? 'var(--text-primary)' : 'var(--text-muted)',
            background: '#ffffff',
          }}
        >
          <option value="">Choose a profile…</option>
          {assignable.map((p) => (
            <option key={p.profile_id} value={p.profile_id}>{p.name}</option>
          ))}
        </select>

        {!creating && (
          <button
            type="button"
            onClick={startCreate}
            className="btn-light"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}
          >
            <Plus size={14} />
            <span>Create new profile</span>
          </button>
        )}
      </div>

      {creating && (
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <input
            ref={inputRef}
            value={draft}
            maxLength={50}
            placeholder="Profile name"
            aria-label="New profile name"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitCreate();
              if (e.key === 'Escape') cancelCreate();
            }}
            style={{
              flex: '1 1 180px', minWidth: 160, padding: '8px 10px', borderRadius: 8,
              border: '1px solid var(--border-subtle)', fontSize: '0.85rem',
            }}
          />
          <button type="button" className="btn-primary" onClick={submitCreate} disabled={busy} style={{ fontSize: '0.8rem', padding: '7px 12px' }}>
            {busy ? 'Saving…' : 'Create profile'}
          </button>
          <button type="button" className="btn-light" onClick={cancelCreate} aria-label="Cancel profile creation" style={{ fontSize: '0.8rem', padding: '7px 12px' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <p role="alert" style={{ fontSize: '0.74rem', color: '#dc2626', margin: '6px 2px 0' }}>{error}</p>
      )}
    </div>
  );
}

export default ProfileSelector;
