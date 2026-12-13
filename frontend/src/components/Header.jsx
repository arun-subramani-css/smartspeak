import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { Mic, Users, ChevronDown, Check, Plus, Pencil, Trash2, X } from 'lucide-react';
import { useProfiles } from '../ProfileContext';
import { APIError } from '../api/client';

const RESERVED_NAME = 'Unassigned';

export function Header() {
  const {
    profiles, activeProfileId, activeProfile,
    selectProfile, createProfile, renameProfile, deleteProfile,
  } = useProfiles();

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(null); // null | 'create' | 'rename' | 'delete'
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const panelRef = useRef(null);
  const inputRef = useRef(null);

  const list = profiles || [];
  const isReserved = (p) => String(p?.name || '').toLowerCase() === RESERVED_NAME.toLowerCase();

  // Close the picker on outside clicks.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        setOpen(false);
        setMode(null);
        setError('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (mode) inputRef.current?.focus();
  }, [mode]);

  const begin = (nextMode) => {
    setError('');
    setMode(nextMode);
    setDraft(nextMode === 'rename' ? (activeProfile?.name || '') : '');
  };

  const closePanel = () => {
    setOpen(false);
    setMode(null);
    setError('');
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'create') {
        await createProfile(draft);
        closePanel();
      } else if (mode === 'rename' && activeProfileId) {
        await renameProfile(activeProfileId, draft);
        closePanel();
      } else if (mode === 'delete' && activeProfileId) {
        await deleteProfile(activeProfileId);
        closePanel();
      }
    } catch (e) {
      setError(e instanceof APIError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const btnBase = {
    flex: 1, display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 6,
    height: 32, padding: '0 8px', borderRadius: 8, border: '1px solid var(--border-subtle)',
    background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 13, fontWeight: 500, cursor: 'pointer',
  };

  return (
    <header className="app-header no-print">
      <div className="app-shell app-header-row">
        <Link to="/dashboard" className="brand" aria-label="SmartSpeak dashboard">
          <span className="brand-mark" aria-hidden="true"><Mic size={14} strokeWidth={2} /></span>
          <span>SmartSpeak</span>
        </Link>

        {/* Primary navigation — active page is announced via aria-current */}
        <nav aria-label="Main navigation" className="main-nav">
          {[
            { to: '/dashboard', label: 'Dashboard' },
            { to: '/analyze', label: 'Analyze' },
            { to: '/practice', label: 'Practice' },
            { to: '/history', label: 'History' },
            { to: '/settings', label: 'Settings' },
          ].map((item) => (
            <NavLink key={item.to} to={item.to}>{item.label}</NavLink>
          ))}
        </nav>

        {/* Profile picker */}
        <div style={{ marginLeft: 'auto', position: 'relative' }} ref={panelRef}>
          <button
            type="button"
            aria-label="Switch profile"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => { setOpen((o) => !o); setMode(null); setError(''); }}
            className="btn-light"
            style={{ height: 32, paddingLeft: activeProfile ? 4 : 10 }}
          >
            {activeProfile ? (
              <span aria-hidden="true" style={{
                width: 24, height: 24, borderRadius: 6, background: 'var(--bg-subtle)',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)',
              }}>
                {activeProfile.name.charAt(0).toUpperCase()}
              </span>
            ) : (
              <Users size={16} strokeWidth={1.5} color="var(--text-muted)" />
            )}
            <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeProfile?.name || (profiles === null ? 'Loading profiles…' : 'Select profile')}
            </span>
            <ChevronDown size={16} strokeWidth={1.5} color="var(--text-muted)" />
          </button>

          {open && (
            <div
              role="menu"
              aria-label="Profiles"
              className="animate-fade-in"
              style={{
                position: 'absolute', right: 0, top: 'calc(100% + 8px)',
                width: 288, background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-lg)',
                boxShadow: 'var(--shadow-pop)',
                padding: 8, zIndex: 120,
              }}
            >
              {!activeProfileId && profiles !== null && (
                <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '4px 8px 8px' }}>
                  Select a profile — reports, trends and uploads are scoped to it.
                </p>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 240, overflowY: 'auto' }}>
                {profiles === null && (
                  <span style={{ fontSize: 13, color: 'var(--text-muted)', padding: '8px' }}>Loading…</span>
                )}
                {profiles !== null && list.length === 0 && mode !== 'create' && (
                  <span style={{ fontSize: 13, color: 'var(--text-muted)', padding: '8px' }}>
                    No profiles yet — create one below.
                  </span>
                )}
                {list.map((p) => {
                  const isActive = p.profile_id === activeProfileId;
                  return (
                    <button
                      key={p.profile_id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      onClick={() => { selectProfile(p.profile_id); closePanel(); }}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                        height: 34, padding: '0 8px', borderRadius: 6, textAlign: 'left',
                        background: isActive ? 'var(--bg-subtle)' : 'transparent',
                        border: 'none',
                        color: 'var(--text-primary)',
                        fontSize: 14, fontWeight: isActive ? 500 : 400, cursor: 'pointer',
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                      {isActive && <Check size={16} strokeWidth={1.5} color="var(--accent)" style={{ flexShrink: 0 }} />}
                    </button>
                  );
                })}
              </div>

              <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 8, paddingTop: 8 }}>
                {mode === null && (
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button type="button" onClick={() => begin('create')} aria-label="New profile" style={btnBase}>
                      <Plus size={16} strokeWidth={1.5} /> New
                    </button>
                    <button type="button" onClick={() => begin('rename')} aria-label="Rename profile"
                      disabled={!activeProfileId || (activeProfile && isReserved(activeProfile))}
                      title={activeProfile && isReserved(activeProfile) ? 'The default Unassigned profile cannot be renamed' : undefined}
                      style={{ ...btnBase, cursor: activeProfileId ? 'pointer' : 'not-allowed', opacity: activeProfileId ? 1 : 0.5 }}>
                      <Pencil size={16} strokeWidth={1.5} /> Rename
                    </button>
                    <button type="button" onClick={() => begin('delete')} aria-label="Delete profile"
                      disabled={!activeProfileId || (activeProfile && isReserved(activeProfile))}
                      title={activeProfile && isReserved(activeProfile) ? 'The default Unassigned profile cannot be deleted' : undefined}
                      style={{ ...btnBase, flex: '0 0 32px', padding: 0, color: 'var(--bad)',
                        cursor: activeProfileId ? 'pointer' : 'not-allowed', opacity: activeProfileId ? 1 : 0.5 }}>
                      <Trash2 size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                )}

                {(mode === 'create' || mode === 'rename') && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 4 }}>
                    <label style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>
                      {mode === 'create' ? 'New profile name' : `Rename "${activeProfile?.name || ''}"`}
                      <input
                        ref={inputRef}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') closePanel(); }}
                        placeholder="e.g. Priya"
                        maxLength={50}
                        style={{
                          display: 'block', width: '100%', marginTop: 4, height: 36,
                          padding: '0 12px', borderRadius: 8,
                          border: '1px solid var(--border-strong)', fontSize: 14,
                          color: 'var(--text-primary)', background: 'var(--bg-surface)',
                        }}
                      />
                    </label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn-primary" onClick={submit} disabled={busy}
                        style={{ flex: 1, height: 32 }}>
                        {busy ? 'Saving…' : mode === 'create' ? 'Create profile' : 'Save name'}
                      </button>
                      <button type="button" className="btn-light" aria-label="Cancel" onClick={() => { setMode(null); setError(''); }}
                        style={{ height: 32, width: 32, padding: 0 }}>
                        <X size={16} strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'delete' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 4 }}>
                    <p style={{ fontSize: 13, color: 'var(--text-primary)', margin: 0 }} role="alertdialog" aria-label="Confirm profile deletion">
                      Delete <strong style={{ fontWeight: 600 }}>“{activeProfile?.name}”</strong>? Its sessions move to
                      the <strong style={{ fontWeight: 600 }}>Unassigned</strong> profile — reports and history are kept.
                    </p>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" onClick={submit} disabled={busy}
                        className="btn-primary"
                        style={{ flex: 1, height: 32, background: 'var(--bad-solid)' }}>
                        {busy ? 'Deleting…' : 'Delete anyway'}
                      </button>
                      <button type="button" className="btn-light" onClick={() => { setMode(null); setError(''); }}
                        style={{ height: 32 }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {error && (
                  <p style={{ fontSize: 13, color: 'var(--bad)', margin: '8px 4px 0' }}>{error}</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default Header;
