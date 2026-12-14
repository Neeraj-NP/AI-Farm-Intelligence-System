// Working without internet, and installing the app on a phone.
//
// - keep(): remembers the server's last answer to a request on this device, and gives it
//   back (with the time it was saved) when the server can't be reached.
// - useOnline(): whether the browser has a connection.
// - useInstall(): the browser's "add to home screen" offer.
// - registerServiceWorker(): lets the app's own pages open without internet (public/sw.js).
import { useEffect, useState } from 'react';

const PREFIX = 'saved:';
export const MAX_SAVED = 40;          // answers kept; the oldest go first

export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** i18n key for a request that got no answer: "you're offline" or "server not reachable". */
export const downKey = () => (isOffline() ? 'common.offline' : 'common.backendDown');

/** The saved answer for key: { at, data } or null. */
export function readSaved(key) {
  try {
    const v = JSON.parse(localStorage.getItem(PREFIX + key));
    return v && typeof v.at === 'number' && 'data' in v ? v : null;
  } catch { return null; }
}

function savedKeys() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX)) out.push(k);
    }
  } catch { /* storage unavailable */ }
  return out;
}

function oldestFirst(keys) {
  const at = k => { try { return JSON.parse(localStorage.getItem(k)).at || 0; } catch { return 0; } };
  return keys.map(k => [k, at(k)]).sort((a, b) => a[1] - b[1]).map(([k]) => k);
}

export function writeSaved(key, data, at = Date.now()) {
  let value;
  try { value = JSON.stringify({ at, data }); } catch { return; }
  const full = PREFIX + key;
  // Make room: keep at most MAX_SAVED answers, and drop old ones if storage is full
  let others = oldestFirst(savedKeys().filter(k => k !== full));
  while (others.length >= MAX_SAVED) {
    try { localStorage.removeItem(others.shift()); } catch { break; }
  }
  for (;;) {
    try { localStorage.setItem(full, value); return; } catch {
      if (!others.length) return;          // too big, or storage unavailable
      try { localStorage.removeItem(others.shift()); } catch { return; }
    }
  }
}

/** Remove every saved answer. */
export function clearSaved() {
  savedKeys().forEach(k => { try { localStorage.removeItem(k); } catch { /* ignore */ } });
}

// No answer at all (offline, server asleep or down), or a gateway that couldn't reach it
const unreachable = err => !err?.response || [502, 503, 504].includes(err.response.status);

/**
 * Run request() (an axios call). A good answer is saved under key. When the server can't be
 * reached and an answer was saved before, that is returned instead: { data, savedAt }.
 */
export async function keep(key, request) {
  try {
    const res = await request();
    writeSaved(key, res.data);
    return res;
  } catch (err) {
    const s = unreachable(err) && readSaved(key);
    if (s) return { data: s.data, savedAt: s.at };
    throw err;
  }
}

/** true while the browser reports a connection. */
export function useOnline() {
  const [online, setOnline] = useState(() => !isOffline());
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return online;
}

/* ── Install ─────────────────────────────────────────────── */

let offer = null;                   // the browser's beforeinstallprompt event
let installed = false;
const listeners = new Set();
const notify = () => listeners.forEach(f => f());

/** Call once at start-up: the offer can arrive before any page has rendered. */
export function listenForInstall() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();             // show our own button instead of the browser's banner
    offer = e;
    notify();
  });
  window.addEventListener('appinstalled', () => { offer = null; installed = true; notify(); });
}

const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

// iPhone and iPad Safari have no install offer; people add the app from the Share menu.
const isIos = () => {
  const ua = window.navigator.userAgent || '';
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1);
};

/**
 * { canInstall, iosHint, installed, install() }: canInstall when the browser offers to install;
 * iosHint on iPhone/iPad Safari, where it is done from the Share menu; nothing once installed.
 */
export function useInstall() {
  const [, bump] = useState(0);
  useEffect(() => {
    const f = () => bump(n => n + 1);
    listeners.add(f);
    return () => listeners.delete(f);
  }, []);
  const running = typeof window !== 'undefined' && standalone();
  return {
    canInstall: !!offer && !running,
    iosHint: !offer && !running && !installed && typeof window !== 'undefined' && isIos(),
    installed: installed || running,
    install: async () => {
      if (!offer) return false;
      const e = offer;
      offer = null;                 // the offer can be used only once
      notify();
      e.prompt();
      const { outcome } = await e.userChoice;
      return outcome === 'accepted';
    },
  };
}

/* ── Service worker ──────────────────────────────────────── */

export function registerServiceWorker() {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${process.env.PUBLIC_URL}/sw.js`).catch(() => { /* app still works online */ });
  });
}
