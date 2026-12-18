// A tiny data layer: Firebase Realtime Database online, or a local
// BroadcastChannel store for testing in one browser (?local or no config).
let firebaseConfig = {};

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

export async function makeStore() {
  firebaseConfig = (await import('./config.js?v=' + Date.now())).firebaseConfig;
  const forceLocal = new URLSearchParams(location.search).has('local');
  const configured = firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('PASTE') && firebaseConfig.databaseURL;
  return (forceLocal || !configured) ? localStore() : firebaseStore();
}

async function firebaseStore() {
  const { initializeApp } = await import(FB + 'firebase-app.js');
  const D = await import(FB + 'firebase-database.js');
  const A = await import(FB + 'firebase-auth.js');
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const user = await new Promise((res, rej) => {
    const stop = A.onAuthStateChanged(auth, u => { if (u) { stop(); res(u); } });
    A.signInAnonymously(auth).catch(rej);
  });
  const db = D.getDatabase(app);
  let offset = 0;
  D.onValue(D.ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  return {
    mode: 'firebase', uid: user.uid,
    now: () => Date.now() + offset,
    get: async p => (await D.get(D.ref(db, p))).val(),
    on: (p, cb, err) => D.onValue(D.ref(db, p), s => cb(s.val()), err),
    set: (p, v) => D.set(D.ref(db, p), v),
    update: (p, v) => D.update(D.ref(db, p), v),
    remove: p => D.remove(D.ref(db, p)),
  };
}

function localStore() {
  const K = 'hm_local_db';
  let uid = null;
  try { uid = sessionStorage.getItem('hm_uid'); } catch (e) {}
  if (!uid) { uid = 'L' + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('hm_uid', uid); } catch (e) {} }
  const read = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { return {}; } };
  const bc = new BroadcastChannel('hm_local');
  const subs = new Set();
  const segs = p => p.split('/').filter(Boolean);
  const getAt = (t, p) => segs(p).reduce((o, k) => (o == null ? null : (o[k] ?? null)), t);
  const setAt = (t, p, v) => {
    const s = segs(p); let o = t;
    for (let i = 0; i < s.length - 1; i++) { if (typeof o[s[i]] !== 'object' || o[s[i]] === null) o[s[i]] = {}; o = o[s[i]]; }
    if (v == null) delete o[s[s.length - 1]]; else o[s[s.length - 1]] = JSON.parse(JSON.stringify(v));
  };
  const fire = () => {
    const t = read();
    subs.forEach(s => { const v = getAt(t, s.p), j = JSON.stringify(v); if (j !== s.last) { s.last = j; s.cb(v == null ? null : JSON.parse(j)); } });
  };
  const write = t => { localStorage.setItem(K, JSON.stringify(t)); bc.postMessage(1); fire(); };
  bc.onmessage = fire;
  return {
    mode: 'local', uid,
    now: () => Date.now(),
    get: async p => getAt(read(), p),
    on: (p, cb) => { const s = { p, cb, last: undefined }; subs.add(s); setTimeout(fire, 0); return () => subs.delete(s); },
    set: async (p, v) => { const t = read(); setAt(t, p, v); write(t); },
    update: async (p, obj) => { const t = read(); for (const k in obj) setAt(t, p + '/' + k, obj[k]); write(t); },
    remove: async p => { const t = read(); setAt(t, p, null); write(t); },
  };
}
