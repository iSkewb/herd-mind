import { makeStore } from './store.js';
import { PROMPTS } from './prompts.js';

const FAST = new URLSearchParams(location.search).has('fast');
const RANK_S = FAST ? 8 : 45, VOTE_S = FAST ? 8 : 45, ROUNDS = FAST ? 2 : 5, MAXD = 12, MAXP = 10;
const BOTS = ['Mutton Mike', 'Baa-rbara', 'Woolfgang', 'Sir Shearsalot', 'Fluffernutter', 'Ramsey', 'Clover', 'Nibbles'];
const CODE_CH = 'BCDFGHJKLMNPQRSTVWXZ';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rnd = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

let S = null, code = null, unsub = null, room = null, loaded = false, G = null, players = [];
let tv = false, pick = [], pickKey = '', reveal = false, busy = '', sending = false, errMsg = '', note = '';
const sentBot = new Set();

/* ---------- drawing ---------- */
function sheep(x, y, s, dark, flip) {
  const w = dark ? '#2b2726' : 'var(--wool)', f = dark ? '#141110' : '#3a3330';
  return `<g transform="translate(${x} ${y}) scale(${flip ? -s : s} ${s})">
  <ellipse cx="0" cy="34" rx="30" ry="5" fill="#000" opacity=".12"/>
  <rect x="-16" y="10" width="6" height="22" rx="3" fill="${f}"/><rect x="8" y="10" width="6" height="22" rx="3" fill="${f}"/>
  <g fill="${w}"><circle cx="-16" cy="0" r="14"/><circle cx="0" cy="-8" r="16"/><circle cx="16" cy="-2" r="14"/><circle cx="-4" cy="8" r="15"/><circle cx="12" cy="10" r="12"/></g>
  <circle cx="-2" cy="-14" r="7" fill="#fff" opacity="${dark ? .08 : .7}"/>
  <ellipse cx="26" cy="-4" rx="10" ry="12" fill="${f}"/><ellipse cx="20" cy="-14" rx="6" ry="3" fill="${f}" transform="rotate(-25 20 -14)"/>
  <circle cx="29" cy="-7" r="2" fill="#fff"/></g>`;
}
const chip = dark => `<svg viewBox="-34 -26 70 64">${sheep(0, 0, 1, dark)}</svg>`;
$('#scene').innerHTML = `<circle cx="1060" cy="60" r="38" fill="var(--sun)"/>
  <path d="M0 150 C200 100 380 120 560 140 S900 90 1200 130 V260 H0Z" fill="var(--hill)"/>
  <path d="M0 200 C260 160 520 190 760 175 S1060 160 1200 185 V260 H0Z" fill="var(--hill2)"/>
  ${[140, 280, 420, 560, 720, 860, 1000, 1110].map((x, i) => `<g class="bob">${sheep(x, i % 2 ? 205 : 190, i === 5 ? 1.15 : 1, i === 5, i % 3 === 0)}</g>`).join('')}`;

/* ---------- helpers ---------- */
const me = () => S.uid;
const RP = p => `rooms/${code}/${p}`;
const nameOf = id => players.find(p => p.id === id)?.name || G?.names?.[id] || 'Someone';
const isBot = id => !!players.find(p => p.id === id)?.bot;
const isHost = () => G && G.hostId === me();
const joined = () => players.some(p => p.id === me());
const items = () => PROMPTS[G.prompts[G.round]].slice(1);
const arr = v => Array.isArray(v) ? v : (v ? Object.values(v) : []);
const roundRanks = () => Object.entries(room?.ranks?.['r' + G.round] || {}).map(([uid, order]) => ({ uid, order: arr(order) }));
const gameVotes = () => Object.entries(room?.votes || {}).map(([uid, target]) => ({ uid, target }));
const left = () => Math.max(0, Math.ceil(((G?.deadline || 0) - S.now()) / 1000));
let gq = Promise.resolve();
function saveGame(next) { gq = gq.then(() => S.set(RP('game'), next)).catch(e => { errMsg = 'Could not save: ' + (e?.message || e); render(); }); return gq; }

/* ---------- rooms ---------- */
async function createRoom(name, asTv) {
  let c = '';
  for (let i = 0; i < 8; i++) { c = Array.from({ length: 4 }, () => CODE_CH[Math.floor(Math.random() * CODE_CH.length)]).join(''); if (!(await S.get(`rooms/${c}/meta`))) break; }
  const data = { meta: { created: S.now() }, game: { phase: 'lobby', hostId: me() } };
  if (!asTv) data.players = { [me()]: { name, joined: S.now() } };
  await S.set(`rooms/${c}`, data);
  tv = asTv; ls.set('hm_tv', asTv ? '1' : '0');
  enter(c);
}
async function joinRoom(c, name) {
  if (!(await S.get(`rooms/${c}/meta`))) { errMsg = `No room with code ${c}. Check the code on the TV.`; render(); return; }
  if (name) await S.set(`rooms/${c}/players/${me()}`, { name, joined: S.now() });
  enter(c);
}
function enter(c) {
  code = c; loaded = false; room = null; G = null; players = []; errMsg = '';
  history.replaceState(null, '', location.pathname + '?' + new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(location.search)), room: c }));
  if (unsub) unsub();
  unsub = S.on(`rooms/${c}`, v => {
    room = v; loaded = true; G = v?.game || null;
    players = Object.entries(v?.players || {}).map(([id, p]) => ({ id, ...p })).sort((a, b) => a.joined - b.joined);
    render(); hostTick();
  }, e => { errMsg = 'Connection problem: ' + (e?.message || e); render(); });
  render();
}
function exitRoom() {
  if (unsub) unsub(); unsub = null; code = null; room = null; G = null; players = [];
  const q = new URLSearchParams(location.search); q.delete('room');
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
  render();
}

/* ---------- host actions ---------- */
async function startGame() {
  if (players.length < 3) return;
  const ids = players.map(p => p.id);
  await S.update(`rooms/${code}`, {
    ranks: null, votes: null,
    game: {
      gid: Math.random().toString(36).slice(2, 8), phase: 'rank', hostId: me(),
      contrarian: ids[Math.floor(Math.random() * ids.length)], round: 0, rounds: ROUNDS,
      prompts: shuffle(PROMPTS.map((_, i) => i)).slice(0, ROUNDS), deadline: S.now() + RANK_S * 1000,
      names: Object.fromEntries(players.map(p => [p.id, p.name])),
    }
  });
}
async function addBot() {
  const used = players.map(p => p.name), name = BOTS.find(n => !used.includes(n)) || ('Bot ' + (players.length + 1));
  await S.set(RP('players/bot' + Math.random().toString(36).slice(2, 8)), { name, joined: S.now(), bot: true });
}
function doReveal() {
  const its = items(), sub = roundRanks().filter(r => r.order.length === its.length);
  const avg = {};
  its.forEach(it => { const ps = sub.map(r => r.order.indexOf(it)).filter(n => n >= 0); avg[it] = ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 2; });
  const herd = its.slice().sort((a, b) => avg[a] - avg[b]);
  const scores = { ...(G.scores || {}) };
  const rows = sub.map(r => {
    const d = its.reduce((s, it) => s + Math.abs(r.order.indexOf(it) - herd.indexOf(it)), 0);
    scores[r.uid] = (scores[r.uid] || 0) + (r.uid === G.contrarian ? d : MAXD - d);
    return { uid: r.uid, order: r.order, d };
  }).sort((a, b) => a.d - b.d);
  const close = rows.length ? rows[0].uid : '', far = rows.length > 1 ? rows[rows.length - 1].uid : '';
  const R = { p: PROMPTS[G.prompts[G.round]][0], herd, rows, close, far };
  return saveGame({ ...G, phase: 'reveal', scores, farHist: [...arr(G.farHist), far || '-'], history: [...arr(G.history), R], reveal: R });
}
function nextRound() {
  if (G.round + 1 < G.rounds) return saveGame({ ...G, phase: 'rank', round: G.round + 1, deadline: S.now() + RANK_S * 1000, reveal: null });
  return saveGame({ ...G, phase: 'vote', deadline: S.now() + VOTE_S * 1000, reveal: null });
}
function doFinal() {
  const vs = gameVotes(), tally = {}, bonus = {}, scores = { ...(G.scores || {}) };
  let fooled = 0;
  vs.forEach(v => {
    tally[v.target] = (tally[v.target] || 0) + 1;
    if (v.uid === G.contrarian) return;
    if (v.target === G.contrarian) bonus[v.uid] = 4; else fooled++;
  });
  if (fooled) bonus[G.contrarian] = fooled * 3;
  for (const k in bonus) scores[k] = (scores[k] || 0) + bonus[k];
  return saveGame({ ...G, phase: 'final', scores, final: { tally, bonus, voters: vs.length } });
}

/* ---------- computer players (run on the host's device) ---------- */
function botOrder(id) {
  const its = items(), hs = roundRanks().filter(r => !isBot(r.uid) && r.order.length === its.length);
  let base;
  if (hs.length) {
    const avg = {};
    its.forEach(it => { avg[it] = hs.reduce((s, r) => s + r.order.indexOf(it), 0) / hs.length + rnd(id + it) * .9; });
    base = its.slice().sort((a, b) => avg[a] - avg[b]);
  } else base = its.slice().sort((a, b) => rnd(G.gid + a) - rnd(G.gid + b));
  const swap = k => { const i = Math.floor(rnd(id + k + G.round) * 4); [base[i], base[i + 1]] = [base[i + 1], base[i]]; };
  if (id === G.contrarian) { base.reverse(); swap('c'); }
  else if (rnd(id + 's' + G.round) < .6) swap('h');
  return base;
}
function botVote(id) {
  const others = players.filter(p => p.id !== id); if (!others.length) return null;
  if (id === G.contrarian) return others[Math.floor(rnd(id + G.gid) * others.length)].id;
  const cnt = {}; arr(G.farHist).forEach(f => { if (f && f !== id) cnt[f] = (cnt[f] || 0) + 1; });
  return others.slice().sort((a, b) => (cnt[b.id] || 0) - (cnt[a.id] || 0) + (rnd(id + b.id) - rnd(id + a.id)) * .9)[0].id;
}
function botTick() {
  const bots = players.filter(p => p.bot); if (!bots.length) return;
  const el = S.now() - (G.deadline - (G.phase === 'rank' ? RANK_S : VOTE_S) * 1000);
  const humans = players.filter(p => !p.bot);
  bots.forEach(b => {
    const wait = (FAST ? 1500 : 6000) + rnd(b.id + G.round + G.phase) * (FAST ? 3000 : 14000);
    if (G.phase === 'rank') {
      const key = G.gid + 'r' + G.round + b.id, rr = roundRanks();
      const humansIn = rr.filter(r => humans.some(h => h.id === r.uid)).length;
      if (rr.some(r => r.uid === b.id) || sentBot.has(key) || el < wait || (humansIn === 0 && el < (FAST ? 4000 : 30000))) return;
      sentBot.add(key); S.set(RP(`ranks/r${G.round}/${b.id}`), botOrder(b.id)).catch(() => sentBot.delete(key));
    } else if (G.phase === 'vote') {
      const key = G.gid + 'v' + b.id, t = botVote(b.id);
      if (gameVotes().some(v => v.uid === b.id) || sentBot.has(key) || el < wait || !t) return;
      sentBot.add(key); S.set(RP(`votes/${b.id}`), t).catch(() => sentBot.delete(key));
    }
  });
}
function hostTick() {
  if (!G || !isHost()) return;
  if (G.phase === 'rank' || G.phase === 'vote') botTick();
  if (G.phase === 'rank') {
    const sub = roundRanks(), all = players.length > 0 && players.every(p => sub.some(r => r.uid === p.id));
    if (all || S.now() > G.deadline + 1500) advance('rv' + G.gid + G.round, doReveal);
  } else if (G.phase === 'vote') {
    const vs = gameVotes(), all = players.length > 0 && players.every(p => vs.some(v => v.uid === p.id));
    if (all || S.now() > G.deadline + 1500) advance('fn' + G.gid, doFinal);
  }
}
function advance(key, fn) { if (busy === key) return; busy = key; Promise.resolve(fn()).catch(() => { busy = ''; }); }

/* ---------- views ---------- */
function flock(list, doneIds, showX) {
  return `<ul class="flock">${list.map(p => `<li class="${doneIds && doneIds.includes(p.id) ? 'done' : ''}">${chip(false)}<span>${esc(p.name)}${p.bot ? ' (bot)' : ''}${p.id === me() ? ' (you)' : ''}${G && G.hostId === p.id ? ' ★' : ''}</span>${showX && p.id !== me() ? `<button class="x" data-kick="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">✕</button>` : ''}</li>`).join('')}</ul>`;
}
function rowsHtml(R) {
  return `<div class="rows">${arr(R.rows).map(r => `<div class="prow"><div class="pn">${esc(nameOf(r.uid))}<small>${r.d} ${r.d === 1 ? 'step' : 'steps'} from the herd</small></div><ol>${arr(r.order).map((it, i) => `<li class="${arr(R.herd)[i] === it ? 'hit' : ''}">${esc(it)}</li>`).join('')}</ol></div>`).join('')}</div>`;
}
function recap(open) {
  const h = arr(G.history);
  if (!h.length) return '';
  return `<div class="card"><h3>Every round</h3><p class="note">Green means it matched the herd's spot.</p>${h.map((R, i) => `<details ${open === i ? 'open' : ''}><summary>Round ${i + 1}: ${esc(R.p)}</summary>${rowsHtml(R)}</details>`).join('')}</div>`;
}
function landing() {
  const nm = ls.get('hm_name') || '', pre = new URLSearchParams(location.search).get('room') || '';
  return `<div class="grid"><div class="card">
    <h2 class="prompt">Play with friends</h2>
    <p class="sub" style="margin:6px 0 14px">One screen hosts, everyone plays on their phone.</p>
    <label class="note" for="nm">Your name</label>
    <input id="nm" maxlength="16" placeholder="Your name" value="${esc(nm)}" autocomplete="nickname">
    <div class="row" style="margin-top:14px"><input id="cd" maxlength="4" placeholder="CODE" value="${esc(pre)}" autocomplete="off" aria-label="Room code"><button class="go" id="join">Join room</button></div>
    <div class="row" style="margin-top:18px"><button id="create">Create room and play</button><button id="createtv">Create room on this TV</button></div>
    <p class="note" style="margin-top:8px">Use "on this TV" for the shared screen everyone looks at. It hosts the game without playing.</p>
  </div>
  <div class="card"><h3>How to play</h3>
    <p>Every round, rank five things on your phone. Score points for matching the group's average ranking.</p>
    <p>One player is secretly the <b>black sheep</b>. They score for straying from the herd, without getting caught.</p>
    <p>After each round, everyone's ranking is shown. After ${ROUNDS} rounds, vote on who the black sheep was.</p>
    <p class="note">Only two of you? Add computer players in the lobby.</p></div></div>`;
}
function joinCard() {
  if (tv || joined()) return '';
  const nm = ls.get('hm_name') || '';
  return `<div class="card"><h3>Join the flock</h3>
  <div class="row" style="margin-top:10px"><input id="nm" maxlength="16" placeholder="Your name" value="${esc(nm)}" autocomplete="nickname"><button class="go" id="joinhere">Join</button></div></div>`;
}
function lobby() {
  const hostHere = G && G.hostId && (players.some(p => p.id === G.hostId));
  let ctl = '';
  if (isHost()) ctl = `<div class="row"><button class="go" id="start" ${players.length < 3 ? 'disabled' : ''}>Start game</button><button id="addbot" ${players.length >= MAXP ? 'disabled' : ''}>Add computer player</button></div><p class="note">${players.length < 3 ? 'Need at least 3 players. Short on people? Add computer players.' : 'Everyone in? Start when ready.'} Computer players run on this device, so keep it open.</p>`;
  else if (!hostHere && !tv && joined()) ctl = `<button class="go" id="claim">I'll host</button>`;
  else if (!tv) ctl = `<p class="sub">Waiting for the host to start…</p>`;
  const url = location.origin + location.pathname + '?room=' + code;
  return `<div class="grid"><div class="card"><h2 class="prompt">Join at this page with code <span class="code">${esc(code)}</span></h2>
    <p class="sub" style="margin-top:10px">${players.length} ${players.length === 1 ? 'player' : 'players'} in the pasture</p>${players.length ? flock(players, null, isHost()) : '<p class="note">Nobody here yet.</p>'}
    <div style="margin-top:16px">${ctl}</div></div>
    <div class="stackc">${joinCard()}<div class="card"><h3>Invite</h3><p class="note" style="word-break:break-all">${esc(url)}</p><button id="copy">Copy invite link</button>${note ? `<p class="note">${esc(note)}</p>` : ''}</div></div></div>`;
}
function rankView() {
  const its = items(), p = PROMPTS[G.prompts[G.round]][0], sub = roundRanks(), mine = sub.find(r => r.uid === me());
  const key = G.gid + G.round; if (pickKey !== key) { pickKey = key; pick = mine ? mine.order.slice() : []; reveal = false; }
  let phone = '';
  if (!tv && joined()) {
    const blk = G.contrarian === me();
    phone = `<div class="card ${reveal && blk ? 'secret' : ''}" style="margin-bottom:12px"><div class="row" style="justify-content:space-between">
      <span>${reveal ? (blk ? '<b>You are the black sheep.</b> Stray from the herd, but blend in.' : '<b>You are part of the herd.</b> Match the group.') : 'Your secret role'}</span>
      <button id="role">${reveal ? 'Hide' : 'Reveal'}</button></div></div>
    <div class="card"><h3>Rank them, best to worst</h3><p class="note">Tap in order. Tap again to undo.</p>
    <div class="items">${its.map(it => { const n = pick.indexOf(it); return `<button data-it="${esc(it)}" class="${n >= 0 ? 'on' : ''}"><span class="num">${n >= 0 ? n + 1 : ''}</span>${esc(it)}</button>`; }).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="go" id="send" ${pick.length < its.length || sending ? 'disabled' : ''}>${mine ? 'Update ranking' : 'Lock it in'}</button>${pick.length ? '<button id="clr">Clear</button>' : ''}</div>
    ${mine ? '<p class="note">Locked in. You can change it until time runs out.</p>' : ''}</div>`;
  }
  return `<div class="grid"><div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start">
    <div><span class="pill">Round ${G.round + 1} of ${G.rounds}</span><h2 class="prompt" style="margin-top:10px">Rank: ${esc(p)}</h2></div>
    <div class="timer" id="timer">${left()}</div></div>
    ${tv || !joined() ? `<div class="items">${its.map(it => `<button disabled style="opacity:1">${esc(it)}</button>`).join('')}</div>` : ''}
    <p class="sub" style="margin-top:14px">Locked in: ${sub.length} of ${players.length}</p>${flock(players, sub.map(r => r.uid))}</div>
    <div class="ctl">${phone || joinCard()}</div></div>`;
}
function revealView() {
  const R = G.reveal;
  let mine = '';
  const row = R && arr(R.rows).find(r => r.uid === me());
  if (!tv && row) mine = `<div class="card"><h3>Your round</h3><p class="big" style="font-size:40px;margin-top:8px">+${G.contrarian === me() ? row.d : MAXD - row.d}</p><p>You were ${row.d} ${row.d === 1 ? 'step' : 'steps'} from the herd${row.d === 0 ? '. Perfect match.' : '.'}</p><p class="note">The black sheep scores for steps away. Everyone else scores for staying close.</p></div>`;
  else if (!tv && joined()) mine = `<div class="card"><p>You didn't lock in this round.</p></div>`;
  const ctl = isHost() ? `<button class="go" id="next">${G.round + 1 < G.rounds ? 'Next round' : 'Find the black sheep'}</button>` : `<p class="sub">Waiting for the host…</p>`;
  return `<div class="grid"><div class="stackc"><div class="card"><span class="pill">Round ${G.round + 1} of ${G.rounds}</span>
    <h2 class="prompt" style="margin-top:10px">The herd's ${esc((R?.p || '').toLowerCase())}</h2>
    <div class="bars">${R ? arr(R.herd).map((it, i) => `<div class="bar"><span class="big">${i + 1}</span><span style="width:${100 - i * 12}%">${esc(it)}</span></div>`).join('') : ''}</div>
    ${R && arr(R.rows).length ? `<div class="row" style="margin-top:16px;gap:18px"><div><span class="note">Closest to the herd</span><div class="big" style="font-size:24px">${esc(nameOf(R.close))}</div></div>${R.far ? `<div><span class="note">Strayed the furthest</span><div class="big" style="font-size:24px">${esc(nameOf(R.far))}</div></div>` : ''}</div>` : '<p class="note">Nobody locked in this round.</p>'}
    <div style="margin-top:18px">${ctl}</div></div>
    ${R ? `<div class="card"><h3>How everyone ranked it</h3><p class="note">Green means it matched the herd's spot.</p>${rowsHtml(R)}</div>` : ''}</div>
    <div class="stackc">${mine}</div></div>`;
}
function voteView() {
  const vs = gameVotes(), myV = vs.find(v => v.uid === me());
  let phone = '';
  if (!tv && joined()) {
    phone = `<div class="card"><h3>Who's the black sheep?</h3><p class="note">${G.contrarian === me() ? 'You are. Vote for someone else to cover your tracks.' : 'Look back at the rankings: who kept straying?'}</p>
    <div class="items">${players.filter(p => p.id !== me()).map(p => `<button data-vote="${esc(p.id)}" class="${myV && myV.target === p.id ? 'on' : ''}"><span class="num">${myV && myV.target === p.id ? '✓' : ''}</span>${esc(p.name)}</button>`).join('')}</div>
    ${myV ? '<p class="note">Vote in. You can change it until time runs out.</p>' : ''}</div>`;
  }
  return `<div class="grid"><div class="stackc"><div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start">
    <h2 class="prompt">Find the black sheep</h2><div class="timer" id="timer">${left()}</div></div>
    <p class="sub" style="margin-top:12px">Voted: ${vs.length} of ${players.length}</p>${flock(players, vs.map(v => v.uid))}
    <p class="note" style="margin-top:12px">Catch them: +4 each. Every player they fool: +3 for the black sheep.</p></div>${recap()}</div>
    <div class="ctl">${phone || joinCard()}</div></div>`;
}
function finalView() {
  const F = G.final || {}, tally = F.tally || {}, bonus = F.bonus || {}, c = G.contrarian, scores = G.scores || {};
  const ids = [...new Set([...players.map(p => p.id), ...Object.keys(scores)])];
  const board = ids.map(id => ({ id, s: scores[id] || 0 })).sort((a, b) => b.s - a.s);
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  const ctl = isHost() ? `<div class="row"><button class="go" id="again">Play again</button><button id="tolobby">Back to lobby</button></div>` : `<p class="sub">Waiting for the host…</p>`;
  return `<div class="grid"><div class="stackc"><div class="card secret"><p>The black sheep was…</p>
    <div class="row" style="gap:14px;margin-top:6px"><svg viewBox="-34 -26 70 64" style="width:90px;height:80px">${sheep(0, 0, 1, true)}</svg><h2 class="prompt">${esc(nameOf(c))}</h2></div>
    <p style="margin-top:12px">${top && top[0] === c ? 'The flock caught them.' : 'They got away with it.'} ${tally[c] || 0} of ${F.voters || 0} votes found them.</p>
    <div style="margin-top:16px">${ctl}</div></div>${recap()}</div>
    <div class="card"><h3>Final scores</h3><div class="score">${board.map((b, i) => `<div class="${b.id === c ? 'blk' : ''}"><span>${i + 1}. ${esc(nameOf(b.id))}${b.id === me() ? ' (you)' : ''}</span><span>${b.s}${bonus[b.id] ? ` <span class="note" style="color:inherit">(+${bonus[b.id]} vote)</span>` : ''}</span></div>`).join('')}</div></div></div>`;
}
function render() {
  const keep = {}; document.querySelectorAll('#app input[id]').forEach(i => keep[i.id] = i.value);
  const focus = document.activeElement?.id;
  const inGame = G && G.phase && G.phase !== 'lobby';
  $('#hd').className = 'band' + (code ? ' small' : '');
  $('#hdr-btns').innerHTML = code ? `<span class="code">${esc(code)}</span>${!tv && joined() ? '<button class="link" id="leave">Leave</button>' : ''}<button id="tvb">${tv ? 'Play on this device' : 'Use as TV'}</button>${!joined() ? '<button class="link" id="exit">Exit room</button>' : ''}` : '';
  let h = S?.mode === 'local' ? `<div class="banner">Test mode: Firebase isn't set up yet, so this only works across tabs in one browser.</div>` : '';
  if (!S) h += `<p class="sub">Opening the pasture…</p>`;
  else if (!code) h += landing();
  else if (!loaded) h += `<p class="sub">Joining room ${esc(code)}…</p>`;
  else if (!room) h += `<div class="card"><h3>Room ${esc(code)} isn't here anymore</h3><button id="exit">Back</button></div>`;
  else if (!inGame) h += lobby();
  else if (G.phase === 'rank') h += rankView();
  else if (G.phase === 'reveal') h += revealView();
  else if (G.phase === 'vote') h += voteView();
  else h += finalView();
  const hostGone = inGame && !isHost() && !players.some(p => p.id === G.hostId) && joined();
  if (hostGone) h += `<p style="margin-top:16px"><button class="link" id="claim">Host left? Take over hosting</button></p>`;
  if (errMsg) h += `<p class="err">${esc(errMsg)}</p>`;
  $('#app').innerHTML = h;
  for (const id in keep) { const el = document.getElementById(id); if (el) el.value = keep[id]; }
  if (focus) document.getElementById(focus)?.focus();
}

/* ---------- events ---------- */
const nameVal = () => { const n = ($('#nm')?.value || '').trim().slice(0, 16); if (n) ls.set('hm_name', n); return n; };
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'cd') $('#join')?.click(); if (e.key === 'Enter' && e.target.id === 'nm') ($('#joinhere') || $('#join'))?.click(); });
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    errMsg = '';
    if (b.id === 'create') { const n = nameVal(); if (!n) { errMsg = 'Enter your name first.'; return render(); } b.disabled = true; return await createRoom(n, false); }
    if (b.id === 'createtv') { b.disabled = true; return await createRoom('', true); }
    if (b.id === 'join') { const n = nameVal(), c = ($('#cd')?.value || '').trim().toUpperCase(); if (!n || c.length !== 4) { errMsg = 'Enter your name and the 4-letter code.'; return render(); } tv = false; ls.set('hm_tv', '0'); return await joinRoom(c, n); }
    if (b.id === 'joinhere') { const n = nameVal(); if (!n) return; tv = false; return await S.set(RP('players/' + me()), { name: n, joined: S.now() }); }
    if (b.id === 'tvb') { tv = !tv; ls.set('hm_tv', tv ? '1' : '0'); return render(); }
    if (b.id === 'leave') { await S.remove(RP('players/' + me())); return exitRoom(); }
    if (b.id === 'exit') return exitRoom();
    if (b.id === 'copy') { try { await navigator.clipboard.writeText(location.origin + location.pathname + '?room=' + code); note = 'Copied.'; } catch (x) { note = 'Copy failed. Share the code instead.'; } return render(); }
    if (b.dataset.kick) return await S.remove(RP('players/' + b.dataset.kick));
    if (b.id === 'claim') return await saveGame({ ...(G || {}), phase: G?.phase || 'lobby', hostId: me() });
    if (b.id === 'addbot') { b.disabled = true; return await addBot(); }
    if (b.id === 'start' || b.id === 'again') { b.disabled = true; return await startGame(); }
    if (b.id === 'tolobby') return await S.update(`rooms/${code}`, { game: { phase: 'lobby', hostId: me() }, ranks: null, votes: null });
    if (b.id === 'next') { b.disabled = true; return await nextRound(); }
    if (b.id === 'role') { reveal = !reveal; return render(); }
    if (b.dataset.it) { const it = b.dataset.it, i = pick.indexOf(it); if (i >= 0) pick.splice(i, 1); else pick.push(it); return render(); }
    if (b.id === 'clr') { pick = []; return render(); }
    if (b.id === 'send') { sending = true; render(); try { await S.set(RP(`ranks/r${G.round}/${me()}`), pick.slice()); } finally { sending = false; render(); } return; }
    if (b.dataset.vote) return await S.set(RP('votes/' + me()), b.dataset.vote);
  } catch (x) { errMsg = 'Something went wrong: ' + (x?.message || x); render(); }
});
setInterval(() => { const t = $('#timer'); if (t && G && S) { const s = left(); t.textContent = s; t.classList.toggle('low', s <= 10); } if (S) hostTick(); }, 500);

/* ---------- boot ---------- */
tv = ls.get('hm_tv') === '1';
render();
try {
  S = await makeStore();
  const c = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
  if (/^[A-Z]{4}$/.test(c) && (await S.get(`rooms/${c}/meta`))) enter(c); else render();
} catch (e) {
  $('#app').innerHTML = `<div class="card"><h3>Can't reach the game server</h3><p>${esc(e?.message || e)}</p><p class="note">If you set this up, check that Anonymous sign-in is turned on in Firebase and that this site is in the authorized domains.</p></div>`;
}
