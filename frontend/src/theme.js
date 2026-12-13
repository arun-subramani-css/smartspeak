/**
 * Appearance preference: 'system' (follow the OS), 'light' or 'dark'.
 * Stored per browser. 'system' removes data-theme so the CSS
 * prefers-color-scheme rules decide.
 */
const KEY = 'smartspeak.theme';
export const THEMES = ['system', 'light', 'dark'];

export function getTheme() {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.includes(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
  else root.removeAttribute('data-theme');
}

export function setTheme(theme) {
  const next = THEMES.includes(theme) ? theme : 'system';
  try {
    if (next === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    /* storage unavailable: still apply for this page */
  }
  applyTheme(next);
  return next;
}
