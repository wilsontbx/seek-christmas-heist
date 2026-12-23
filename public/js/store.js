// State persistence (localStorage on the GM console) + live sync to displays via the server.
const KEY = 'christmas-heist-state-v1';

export function loadLocal() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export async function loadRemote() {
  try {
    const r = await fetch('/api/state');
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export function save(state) {
  state.rev = Math.max((state.rev || 0) + 1, Date.now());
  const json = JSON.stringify(state);
  localStorage.setItem(KEY, json);
  fetch('/api/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json }).catch(() => {});
}

// Display side: receive every state update.
export function subscribe(onState, onStatus = () => {}) {
  let rev = 0;
  const handle = (s) => {
    if (!s || (s.rev ?? 0) < rev) return;
    rev = s.rev ?? 0;
    onState(s);
  };
  loadRemote().then(handle);
  const es = new EventSource('/api/events');
  es.onopen = () => onStatus(true);
  es.onerror = () => onStatus(false);
  es.onmessage = (e) => handle(JSON.parse(e.data));
  // Same-browser fallback (works even if the server relay hiccups).
  addEventListener('storage', (e) => {
    if (e.key === KEY && e.newValue) handle(JSON.parse(e.newValue));
  });
}
