import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from './api/client';

/**
 * ProfileContext — the active person profile and its CRUD operations.
 *
 * Profiles are the scoping container for every person-specific view
 * (recent reports, trends, compare, uploads). The active profile id is
 * persisted in localStorage and validated against the server on load: an
 * invalid/stale id is cleared rather than silently reassigned to an
 * arbitrary profile — the user picks explicitly.
 */
const ProfileContext = createContext(null);

const ACTIVE_PROFILE_KEY = 'smartspeak.activeProfile';

export function ProfileProvider({ children }) {
  const [profiles, setProfiles] = useState(null); // null = loading, [] = none yet
  const [activeProfileId, setActiveProfileId] = useState(
    () => localStorage.getItem(ACTIVE_PROFILE_KEY) || null
  );
  const [loadFailed, setLoadFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await apiFetch('/api/v1/profiles');
      const list = Array.isArray(data.profiles) ? data.profiles : [];
      setProfiles(list);
      setLoadFailed(false);
      setActiveProfileId((current) => {
        if (!current) return null;
        if (list.some((p) => p.profile_id === current)) return current;
        // Persisted id no longer exists — clear it instead of guessing.
        try { localStorage.removeItem(ACTIVE_PROFILE_KEY); } catch { /* private mode */ }
        return null;
      });
    } catch (e) {
      console.error('Failed to load profiles:', e);
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const selectProfile = useCallback((id) => {
    setActiveProfileId(id || null);
    try {
      if (id) localStorage.setItem(ACTIVE_PROFILE_KEY, id);
      else localStorage.removeItem(ACTIVE_PROFILE_KEY);
    } catch { /* private mode */ }
  }, []);

  const createProfile = useCallback(async (name) => {
    const created = await apiFetch('/api/v1/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    await refresh();
    selectProfile(created.profile_id);
    return created;
  }, [refresh, selectProfile]);

  const renameProfile = useCallback(async (profileId, name) => {
    const updated = await apiFetch(`/api/v1/profiles/${profileId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    await refresh();
    return updated;
  }, [refresh]);

  const deleteProfile = useCallback(async (profileId) => {
    // Approved deletion policy B: sessions move to Unassigned (never deleted).
    const result = await apiFetch(`/api/v1/profiles/${profileId}`, { method: 'DELETE' });
    await refresh();
    if (profileId === activeProfileId) {
      // The deleted profile's sessions now live in Unassigned — follow them.
      selectProfile(result?.unassigned_profile_id || null);
    }
    return result;
  }, [refresh, selectProfile, activeProfileId]);

  const activeProfile = useMemo(
    () => (profiles || []).find((p) => p.profile_id === activeProfileId) || null,
    [profiles, activeProfileId]
  );

  const value = useMemo(() => ({
    profiles,
    activeProfileId,
    activeProfile,
    loadFailed,
    selectProfile,
    createProfile,
    renameProfile,
    deleteProfile,
    refresh,
  }), [profiles, activeProfileId, activeProfile, loadFailed, selectProfile,
       createProfile, renameProfile, deleteProfile, refresh]);

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfiles() {
  return useContext(ProfileContext);
}

export default ProfileProvider;
