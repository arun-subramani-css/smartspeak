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

  return (
    <header className="app-header no-print" style={{
      background: 'rgba(255, 255, 255, 0.85)',
      backdropFilter: 'blur(10px)',
      borderBottom: '1px solid #f1f5f9',
      padding: '16px 0',
      position: 'sticky',
      top: 0,
      zIndex: 100
    }}>
      <div className="max-w-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '24px', minWidth: 0 }}>
          {/* Brand */}
          <Link to="/dashboard"
            style={{ display: 'flex', alignItems: 'center', gap: '10px', textDecoration: 'none', cursor: 'pointer', flexShrink: 0 }}
            aria-label="SmartSpeak dashboard">
            <div style={{
              background: 'linear-gradient(135deg, #970f22 0%, #7e0c1b 100%)',
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              boxShadow: '0 4px 12px rgba(151, 15, 34, 0.25)'
            }}>
              <Mic size={20} />
            </div>
            <span style={{ fontSize: '1.25rem', fontWeight: 800, letterSpacing: '-0.03em' }}>
              <span style={{ color: 'var(--text-primary)' }}>Smart</span>
              <span style={{ color: 'var(--accent)' }}>Speak</span>
            </span>
          </Link>

          {/* Primary navigation — active page is announced via aria-current */}
          <nav aria-label="Main navigation" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            {[
              { to: '/dashboard', label: 'Dashboard' },
              { to: '/analyze', label: 'Analyze' },
              { to: '/history', label: 'History' },
              { to: '/settings', label: 'Settings' },
            ].map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                style={({ isActive }) => ({
                  padding: '7px 14px',
                  borderRadius: 'var(--radius-full)',
                  fontSize: '0.84rem',
                  fontWeight: isActive ? 700 : 500,
                  color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                  background: isActive ? 'var(--accent-light)' : 'transparent',
                  border: `1px solid ${isActive ? 'var(--accent-border)' : 'transparent'}`,
                  textDecoration: 'none',
                  transition: 'all 0.15s ease',
                })}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Profile picker + status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }} ref={panelRef}>
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              aria-label="Switch profile"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => { setOpen((o) => !o); setMode(null); setError(''); }}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 8,
                padding: '7px 12px', borderRadius: 999,
                background: 'var(--accent-light)',
                border: '1px solid var(--accent-border)',
                color: 'var(--accent)',
                fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
              }}
            >
              <Users size={15} />
              <span>{activeProfile?.name || (profiles === null ? 'Loading profiles…' : 'Select profile')}</span>
              <ChevronDown size={14} />
            </button>

            {open && (
              <div
                role="menu"
                aria-label="Profiles"
                style={{
                  position: 'absolute', right: 0, top: 'calc(100% + 8px)',
                  width: 280, background: '#ffffff',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-lg)',
                  boxShadow: '0 12px 30px rgba(15, 23, 42, 0.15)',
                  padding: 10, zIndex: 120,
                }}
              >
                {!activeProfileId && profiles !== null && (
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '2px 4px 8px' }}>
                    Select a profile — reports, trends and uploads are scoped to it.
                  </p>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 220, overflowY: 'auto' }}>
                  {profiles === null && (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '6px 8px' }}>Loading…</span>
                  )}
                  {profiles !== null && list.length === 0 && mode !== 'create' && (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '6px 8px' }}>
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
                          padding: '8px 10px', borderRadius: 8, textAlign: 'left',
                          background: isActive ? 'var(--accent-light)' : '#ffffff',
                          border: `1px solid ${isActive ? 'var(--accent-border)' : 'var(--border-subtle)'}`,
                          color: isActive ? 'var(--accent)' : 'var(--text-primary)',
                          fontSize: '0.85rem', fontWeight: isActive ? 700 : 500, cursor: 'pointer',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                        {isActive && <Check size={15} style={{ flexShrink: 0 }} />}
                      </button>
                    );
                  })}
                </div>

                <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 8, paddingTop: 8 }}>
                  {mode === null && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" onClick={() => begin('create')} aria-label="New profile"
                        style={{ flex: 1, display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 6,
                          padding: '7px 8px', borderRadius: 8, border: '1px solid var(--border-subtle)',
                          background: '#ffffff', color: 'var(--text-primary)', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                        <Plus size={14} /> New
                      </button>
                      <button type="button" onClick={() => begin('rename')} aria-label="Rename profile"
                        disabled={!activeProfileId || (activeProfile && isReserved(activeProfile))}
                        title={activeProfile && isReserved(activeProfile) ? 'The default Unassigned profile cannot be renamed' : undefined}
                        style={{ flex: 1, display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 6,
                          padding: '7px 8px', borderRadius: 8, border: '1px solid var(--border-subtle)',
                          background: '#ffffff', color: 'var(--text-primary)', fontSize: '0.78rem', fontWeight: 700,
                          cursor: activeProfileId ? 'pointer' : 'not-allowed', opacity: activeProfileId ? 1 : 0.5 }}>
                        <Pencil size={14} /> Rename
                      </button>
                      <button type="button" onClick={() => begin('delete')} aria-label="Delete profile"
                        disabled={!activeProfileId || (activeProfile && isReserved(activeProfile))}
                        title={activeProfile && isReserved(activeProfile) ? 'The default Unassigned profile cannot be deleted' : undefined}
                        style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center',
                          padding: '7px 9px', borderRadius: 8, border: '1px solid #fecaca',
                          background: '#ffffff', color: '#dc2626', fontSize: '0.78rem', fontWeight: 700,
                          cursor: activeProfileId ? 'pointer' : 'not-allowed', opacity: activeProfileId ? 1 : 0.5 }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}

                  {(mode === 'create' || mode === 'rename') && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                        {mode === 'create' ? 'New profile name' : `Rename "${activeProfile?.name || ''}"`}
                        <input
                          ref={inputRef}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') closePanel(); }}
                          placeholder="e.g. Priya"
                          maxLength={50}
                          style={{
                            display: 'block', width: '100%', marginTop: 4,
                            padding: '8px 10px', borderRadius: 8,
                            border: '1px solid var(--border-subtle)', fontSize: '0.85rem',
                          }}
                        />
                      </label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn-primary" onClick={submit} disabled={busy}
                          style={{ flex: 1, padding: '7px 10px', fontSize: '0.8rem' }}>
                          {busy ? 'Saving…' : mode === 'create' ? 'Create profile' : 'Save name'}
                        </button>
                        <button type="button" className="btn-light" onClick={() => { setMode(null); setError(''); }}
                          style={{ padding: '7px 10px', fontSize: '0.8rem' }}>
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  )}

                  {mode === 'delete' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <p style={{ fontSize: '0.78rem', color: 'var(--text-primary)', margin: 0 }} role="alertdialog" aria-label="Confirm profile deletion">
                        Delete <strong>“{activeProfile?.name}”</strong>? Its sessions move to
                        the <strong>Unassigned</strong> profile — reports and history are kept.
                      </p>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" onClick={submit} disabled={busy}
                          style={{ flex: 1, padding: '7px 10px', fontSize: '0.8rem', fontWeight: 700, borderRadius: 8,
                            background: '#dc2626', color: '#ffffff', border: '1px solid #dc2626', cursor: 'pointer' }}>
                          {busy ? 'Deleting…' : 'Delete anyway'}
                        </button>
                        <button type="button" className="btn-light" onClick={() => { setMode(null); setError(''); }}
                          style={{ padding: '7px 10px', fontSize: '0.8rem' }}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {error && (
                    <p style={{ fontSize: '0.74rem', color: '#dc2626', margin: '6px 2px 0' }}>{error}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Active Status Badge */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.8rem',
            fontWeight: 600,
            padding: '4px 10px',
            borderRadius: 'var(--radius-full)',
            background: 'var(--green-light)',
            color: 'var(--green)',
            border: '1px solid var(--green-border)',
          }}>
            <span className="animate-pulse-soft" style={{ width: '7px', height: '7px', borderRadius: '50%', background: 'var(--green)' }}></span>
            <span>Active</span>
          </div>
        </div>
      </div>
    </header>
  );
}

export default Header;
