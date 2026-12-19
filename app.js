import { makeStore } from './store.js';
import { PROMPTS } from './prompts.js';

const FAST = new URLSearchParams(location.search).has('fast');
const GUT_S = FAST ? 6 : 20, ARGUE_S = FAST ? 6 : 40, RANK_S = FAST ? 8 : 30, VOTE_S = FAST ? 8 : 45;
const ROUNDS = FAST ? 3 : 5, MID_AFTER = FAST ? 0 : 2; // accusation after this round index
const MAXD = 12, MISSION_PTS = 8, CATCH_PTS = 4, FOOL_PTS = 3, MAXP = 10;
const BOTS = ['Mutton Mike', 'Baa-rbara', 'Woolfgang', 'Sir Shearsalot', 'Fluffernutter', 'Ramsey', 'Clover', 'Nibbles'];
const CODE_CH = 'BCDFGHJKLMNPQRSTVWXZ';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rnd = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
const arr = v => Array.isArray(v) ? v : (v ? Object.values(v) : []);

// Room layout: meta, pub (everyone reads), sec/<uid> (only that player reads), hs/<host uid> (only the host reads)
let S = null, code = null, unsubs = [], pub = null, mySec = null, hostSec = null, loaded = false, G = null, players = [];
let tv = false, pick = [], pickKey = '', showRole = false, busy = '', sending = false, errMsg = '', note = '';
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
const isHost = () => G && G.hostId === me();
const joined = () => players.some(p => p.id === me());
const prompt = () => PROMPTS[G.prompts[G.round]];
const items = () => prompt().slice(2);
const gutRanks = () => Object.entries(pub?.gut?.['r' + G.round] || {}).map(([uid, order]) => ({ uid, order: arr(order) }));
const roundRanks = () => Object.entries(pub?.ranks?.['r' + G.round] || {}).map(([uid, order]) => ({ uid, order: arr(order) }));
const phaseVotes = () => Object.entries(pub?.votes?.[G.vtype || 'final'] || {}).map(([uid, target]) => ({ uid, target }));
const left = () => Math.max(0, Math.ceil(((G?.deadline || 0) - S.now()) / 1000));
const HS = () => (hostSec && G && hostSec.gid === G.gid) ? hostSec : null;
const myMission = () => (mySec && G && mySec.gid === G.gid && mySec.blk) ? mySec.m?.['r' + G.round] || null : null;
const amBlack = () => !!(mySec && G && mySec.gid === G.gid && mySec.blk);
const missionText = m => m ? `move <b>${esc(m.item)}</b> ${m.dir === 'up' ? 'up' : 'down'} from #${m.from + 1} to #${m.from + 1 + (m.dir === 'up' ? -1 : 1) * (m.n || 2)} or ${m.dir === 'up' ? 'higher' : 'lower'}` : '';
// The herd ranking: average position of everyone except the black sheep
function herdOf(rows, its, blk) {
  const sub = rows.filter(r => r.uid !== blk && r.order.length === its.length);
  if (!sub.length) return null;
  const avg = {}; its.forEach((it, i) => { avg[it] = sub.reduce((s, r) => s + r.order.indexOf(it), 0) / sub.length + i * 1e-6; });
  return its.slice().sort((a, b) => avg[a] - avg[b]);
}
const dist = (order, herd) => herd.reduce((s, it, i) => s + Math.abs(order.indexOf(it) - i), 0);
let wq = Promise.resolve();
function hostWrite(updates) { wq = wq.then(() => S.update(`rooms/${code}`, updates)).catch(e => { errMsg = 'Could not save: ' + (e?.message || e); render(); }); return wq; }
const setGame = g => hostWrite({ 'pub/game': g });

/* ---------- rooms ---------- */
async function createRoom(name, asTv) {
  let c = '';
  for (let i = 0; i < 8; i++) { c = Array.from({ length: 4 }, () => CODE_CH[Math.floor(Math.random() * CODE_CH.length)]).join(''); if (!(await S.get(`rooms/${c}/meta`))) break; }
  const data = { meta: { created: S.now() }, pub: { game: { phase: 'lobby', hostId: me() } } };
  if (!asTv) data.pub.players = { [me()]: { name, joined: S.now() } };
  await S.set(`rooms/${c}`, data);
  tv = asTv; ls.set('hm_tv', asTv ? '1' : '0');
  enter(c);
}
async function joinRoom(c, name) {
  if (!(await S.get(`rooms/${c}/meta`))) { errMsg = `No room with code ${c}. Check the code on the TV.`; render(); return; }
  if (name) await S.set(`rooms/${c}/pub/players/${me()}`, { name, joined: S.now() });
  enter(c);
}
function enter(c) {
  code = c; loaded = false; pub = null; G = null; players = []; mySec = null; hostSec = null; errMsg = '';
  const q = new URLSearchParams(location.search); q.set('room', c);
  history.replaceState(null, '', location.pathname + '?' + q);
  unsubs.forEach(u => u()); unsubs = [];
  const fail = e => { errMsg = 'Connection problem: ' + (e?.message || e); render(); };
  unsubs.push(S.on(RP('pub'), v => {
    pub = v; loaded = true; G = v?.game || null;
    players = Object.entries(v?.players || {}).map(([id, p]) => ({ id, ...p })).sort((a, b) => a.joined - b.joined);
    render(); hostTick();
  }, fail));
  unsubs.push(S.on(RP('sec/' + me()), v => { mySec = v; render(); }, fail));
  unsubs.push(S.on(RP('hs/' + me()), v => { hostSec = v; hostTick(); }, fail));
  render();
}
function exitRoom() {
  unsubs.forEach(u => u()); unsubs = []; code = null; pub = null; G = null; players = [];
  const q = new URLSearchParams(location.search); q.delete('room');
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
  render();
}

/* ---------- host: game flow ---------- */
async function startGame() {
  if (players.length < 3) return;
  const ids = players.map(p => p.id), blk = ids[Math.floor(Math.random() * ids.length)];
  const prompts = shuffle(PROMPTS.map((_, i) => i)).slice(0, ROUNDS);
  const gid = Math.random().toString(36).slice(2, 8);
  const sec = {}; ids.forEach(id => { sec[id] = { gid, blk: id === blk }; });
  await hostWrite({
    'pub/gut': null, 'pub/ranks': null, 'pub/votes': null, sec, hs: { [me()]: { gid, blk, scores: {} } },
    'pub/game': { gid, phase: 'gut', hostId: me(), round: 0, rounds: ROUNDS, prompts, deadline: S.now() + GUT_S * 1000, names: Object.fromEntries(players.map(p => [p.id, p.name])) },
  });
}
function doArgue() {
  const H = HS(); if (!H) return;
  const its = items(), gut = herdOf(gutRanks(), its, H.blk) || its.slice();
  const item = its[Math.floor(Math.random() * its.length)], from = gut.indexOf(item);
  const dir = from < 2 ? 'down' : from > 2 ? 'up' : (Math.random() < .5 ? 'up' : 'down');
  const m = { item, dir, from, n: Object.keys(G.names || {}).length >= 5 ? 1 : 2 }; // one spot in bigger groups, where one fake voice moves the average less
  return hostWrite({
    [`sec/${H.blk}/m/r${G.round}`]: m,
    [`hs/${me()}/r${G.round}`]: { gut, m },
    'pub/game': { ...G, phase: 'argue', deadline: S.now() + ARGUE_S * 1000 },
  });
}
const toRank = () => setGame({ ...G, phase: 'rank', deadline: S.now() + RANK_S * 1000 });
function doReveal() {
  const H = HS(), RD = H?.['r' + G.round]; if (!H || !RD) return;
  const its = items(), gut = arr(RD.gut), m = RD.m;
  const rows = roundRanks().filter(r => r.order.length === its.length);
  const fin = herdOf(rows, its, H.blk) || gut;
  const to = fin.indexOf(m.item), sh = m.n || 2, ok = m.dir === 'up' ? to <= m.from - sh : to >= m.from + sh;
  const scores = { ...(H.scores || {}) }, upd = {};
  rows.forEach(r => {
    if (r.uid === H.blk) return;
    const d = dist(r.order, gut), pts = MAXD - d;
    scores[r.uid] = (scores[r.uid] || 0) + pts;
    upd[`sec/${r.uid}/res/r${G.round}`] = { pts, d };
  });
  if (ok) scores[H.blk] = (scores[H.blk] || 0) + MISSION_PTS;
  upd[`sec/${H.blk}/res/r${G.round}`] = { pts: ok ? MISSION_PTS : 0, d: -1 };
  const R = { p: prompt()[0], dir: prompt()[1], gut, fin, mission: m, to, ok, n: rows.length };
  upd[`hs/${me()}/scores`] = scores;
  upd['pub/game'] = { ...G, phase: 'reveal', reveal: R, history: [...arr(G.history), R] };
  return hostWrite(upd);
}
function afterReveal() {
  if (G.round === MID_AFTER && !G.midDone) return setGame({ ...G, phase: 'vote', vtype: 'mid', deadline: S.now() + VOTE_S * 1000, reveal: null });
  if (G.round + 1 < G.rounds) return setGame({ ...G, phase: 'gut', round: G.round + 1, deadline: S.now() + GUT_S * 1000, reveal: null, accuse: null });
  return setGame({ ...G, phase: 'vote', vtype: 'final', deadline: S.now() + VOTE_S * 1000, reveal: null });
}
function doVote() {
  const H = HS(); if (!H) return;
  const vs = phaseVotes(), tally = {}, scores = { ...(H.scores || {}) };
  let fooled = 0;
  vs.forEach(v => {
    tally[v.target] = (tally[v.target] || 0) + 1;
    if (v.uid === H.blk) return;
    if (v.target === H.blk) scores[v.uid] = (scores[v.uid] || 0) + CATCH_PTS; else fooled++;
  });
  scores[H.blk] = (scores[H.blk] || 0) + fooled * FOOL_PTS;
  const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
  const top = sorted.length && (sorted.length === 1 || sorted[0][1] > sorted[1][1]) ? sorted[0][0] : '';
  const caught = top === H.blk;
  const accuse = { top, caught, tally, voters: vs.length, vtype: G.vtype };
  const upd = { [`hs/${me()}/scores`]: scores };
  if (caught || G.vtype === 'final') {
    upd['pub/game'] = { ...G, phase: 'final', accuse, final: { blk: H.blk, caught, when: G.vtype, scores } };
  } else {
    upd['pub/game'] = { ...G, phase: 'midres', accuse, midDone: true };
  }
  return hostWrite(upd);
}
const continueAfterMid = () => G.round + 1 < G.rounds
  ? setGame({ ...G, phase: 'gut', round: G.round + 1, deadline: S.now() + GUT_S * 1000, accuse: null })
  : setGame({ ...G, phase: 'vote', vtype: 'final', deadline: S.now() + VOTE_S * 1000, accuse: null });

/* ---------- computer players: for testing only, run on the host ---------- */
async function addBot() {
  const used = players.map(p => p.name), name = BOTS.find(n => !used.includes(n)) || ('Bot ' + (players.length + 1));
  await S.set(RP('pub/players/bot' + Math.random().toString(36).slice(2, 8)), { name, joined: S.now(), bot: true });
}
function botOrder(id, phase) {
  const H = HS(), its = items();
  const base = its.slice().sort((a, b) => (its.indexOf(a) + rnd(id + a + G.gid) * 2.5) - (its.indexOf(b) + rnd(id + b + G.gid) * 2.5));
  const m = H?.['r' + G.round]?.m;
  if (phase === 'rank' && H && id === H.blk && m) { const rest = base.filter(x => x !== m.item), t = Math.max(0, Math.min(4, m.from + (m.dir === 'up' ? -2 : 2))); rest.splice(t, 0, m.item); return rest; }
  return base;
}
function botTick() {
  const bots = players.filter(p => p.bot); if (!bots.length || !HS()) return;
  const len = { gut: GUT_S, rank: RANK_S, vote: VOTE_S }[G.phase];
  const el = S.now() - (G.deadline - len * 1000);
  bots.forEach(b => {
    const wait = (FAST ? 800 : 3000) + rnd(b.id + G.round + G.phase) * (FAST ? 2000 : 8000);
    if (el < wait) return;
    if (G.phase === 'gut' || G.phase === 'rank') {
      const key = G.gid + G.phase + G.round + b.id, list = G.phase === 'gut' ? gutRanks() : roundRanks();
      if (list.some(r => r.uid === b.id) || sentBot.has(key)) return;
      sentBot.add(key); S.set(RP(`pub/${G.phase === 'gut' ? 'gut' : 'ranks'}/r${G.round}/${b.id}`), botOrder(b.id, G.phase)).catch(() => sentBot.delete(key));
    } else if (G.phase === 'vote') {
      const key = G.gid + G.vtype + b.id, others = players.filter(p => p.id !== b.id);
      if (!others.length || phaseVotes().some(v => v.uid === b.id) || sentBot.has(key)) return;
      sentBot.add(key); S.set(RP(`pub/votes/${G.vtype}/${b.id}`), others[Math.floor(rnd(b.id + G.vtype + G.gid) * others.length)].id).catch(() => sentBot.delete(key));
    }
  });
}
function hostTick() {
  if (!G || !isHost() || !S) return;
  if (G.phase === 'gut' || G.phase === 'rank' || G.phase === 'vote') botTick();
  if (G.phase === 'gut') {
    const sub = gutRanks(), all = players.length > 0 && players.every(p => sub.some(r => r.uid === p.id));
    if ((all || S.now() > G.deadline + 1500) && HS()) advance('gt' + G.gid + G.round, doArgue);
  } else if (G.phase === 'argue' && S.now() > G.deadline + 500) advance('ar' + G.gid + G.round, toRank);
  else if (G.phase === 'rank') {
    const sub = roundRanks(), all = players.length > 0 && players.every(p => sub.some(r => r.uid === p.id));
    if ((all || S.now() > G.deadline + 1500) && HS()) advance('rv' + G.gid + G.round, doReveal);
  } else if (G.phase === 'vote') {
    const vs = phaseVotes(), all = players.length > 0 && players.every(p => vs.some(v => v.uid === p.id));
    if ((all || S.now() > G.deadline + 1500) && HS()) advance('vt' + G.gid + G.vtype, doVote);
  }
}
function advance(key, fn) { if (busy === key) return; busy = key; Promise.resolve(fn()).catch(() => { busy = ''; }); }

/* ---------- views ---------- */
function flock(list, doneIds, showX) {
  return `<ul class="flock">${list.map(p => `<li class="${doneIds && doneIds.includes(p.id) ? 'done' : ''}">${chip(false)}<span>${esc(p.name)}${p.bot ? ' (bot)' : ''}${p.id === me() ? ' (you)' : ''}${G && G.hostId === p.id ? ' ★' : ''}</span>${showX && p.id !== me() ? `<button class="x" data-kick="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">✕</button>` : ''}</li>`).join('')}</ul>`;
}
const timerHtml = () => `<div class="timer" id="timer">${left()}</div>`;
const pill = () => `<span class="pill">Round ${G.round + 1} of ${G.rounds}</span>`;
function roleCard() {
  if (tv || !joined()) return '';
  const blk = amBlack(), m = myMission();
  const inner = !showRole ? 'Your secret role'
    : blk ? (m ? `<b>You are the black sheep.</b> The herd's gut put <b>${esc(m.item)}</b> at #${m.from + 1}. Your mission: ${missionText(m)} in their final ranking. Talk them into it without getting caught.`
      : `<b>You are the black sheep.</b> Rank honestly for now. Your mission arrives when the arguing starts.`)
      : `<b>You are part of the herd.</b> Work out the group's honest taste, and watch for anyone dragging one item up or down.`;
  return `<div class="card ${showRole && blk ? 'secret' : ''}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span>${inner}</span><button id="role">${showRole ? 'Hide' : 'Reveal'}</button></div></div>`;
}
const rankList = (list, mark) => `<ol class="herdlist">${arr(list).map(it => `<li class="${it === mark ? 'mark' : ''}">${esc(it)}</li>`).join('')}</ol>`;
function recap() {
  const h = arr(G.history);
  if (!h.length) return '';
  return `<div class="card"><h3>Round by round</h3><p class="note">The herd's honest gut ranking, where the arguing moved it, and what the black sheep was after.</p>${h.map((R, i) => `<details><summary>Round ${i + 1}: ${esc(R.p)} <span class="note">${R.ok ? '· mission worked' : '· mission failed'}</span></summary>
    <div class="cols"><div><p class="note">Gut</p>${rankList(R.gut, R.mission?.item)}</div><div><p class="note">After arguing</p>${rankList(R.fin, R.mission?.item)}</div></div>
    <p class="note">Mission: ${missionText(R.mission)}.</p></details>`).join('')}</div>`;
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
  </div>${howTo()}</div>`;
}
const howTo = () => `<div class="card"><h3>How to play</h3>
    <p><b>Gut check.</b> Each round shows five things to rank, like "Pizza toppings, best to worst." Rank them honestly on your phone. Nobody sees it.</p>
    <p><b>Argue.</b> Talk it out. What does this group really think? <b>No reading out your whole ranking:</b> share opinions and make your case, but don't recite your list.</p>
    <p><b>Final rank.</b> Rank again, guessing the herd's honest gut ranking. The closer you get, the more you score.</p>
    <p><b>The black sheep</b> doesn't count toward the herd. It gets a secret mission, like dragging Pineapple from #2 down to #4, and scores if it talks the herd into it.</p>
    <p><b>Accuse.</b> After round ${MID_AFTER + 1}, the flock can accuse someone. Catch the black sheep and the game ends. There's a final vote after round ${ROUNDS}.</p>
    <p><a href="https://iskewb.github.io/game-night/guides/herd-mind.html" target="_blank" rel="noopener">Full how-to-play guide</a></p></div>`;
function joinCard() {
  if (tv || joined()) return '';
  const nm = ls.get('hm_name') || '';
  return `<div class="card"><h3>Join the flock</h3>
  <div class="row" style="margin-top:10px"><input id="nm" maxlength="16" placeholder="Your name" value="${esc(nm)}" autocomplete="nickname"><button class="go" id="joinhere">Join</button></div></div>`;
}
function lobby() {
  const hostHere = G && G.hostId && players.some(p => p.id === G.hostId);
  let ctl = '';
  if (isHost()) ctl = `<div class="row"><button class="go" id="start" ${players.length < 3 ? 'disabled' : ''}>Start game</button><button id="addbot" ${players.length >= MAXP ? 'disabled' : ''}>Add test bot</button></div><p class="note">${players.length < 3 ? 'Need at least 3 players.' : 'Everyone in? Start when ready.'}</p>`;
  else if (!hostHere && !tv && joined()) ctl = `<button class="go" id="claim">I'll host</button>`;
  else if (!tv) ctl = `<p class="sub">Waiting for the host to start…</p>`;
  const url = location.origin + location.pathname + '?room=' + code;
  return `<div class="grid"><div class="card"><h2 class="prompt">Join with code <span class="code">${esc(code)}</span></h2>
    <p class="sub" style="margin-top:10px">${players.length} ${players.length === 1 ? 'player' : 'players'} in the pasture</p>${players.length ? flock(players, null, isHost()) : '<p class="note">Nobody here yet.</p>'}
    <div style="margin-top:16px">${ctl}</div></div>
    <div class="stackc ctl">${joinCard()}<div class="card"><h3>Invite</h3><p class="note" style="word-break:break-all">${esc(url)}</p><button id="copy">Copy invite link</button>${note ? `<p class="note">${esc(note)}</p>` : ''}</div>${howTo()}</div></div>`;
}
const promptHead = (pre) => `<div>${pill()}<h2 class="prompt" style="margin-top:10px">${pre || ''}${esc(prompt()[0])}</h2><p class="dir">${esc(prompt()[1])}</p></div>`;
const staticItems = () => `<div class="items">${items().map(it => `<button disabled style="opacity:1">${esc(it)}</button>`).join('')}</div>`;
function argueView() {
  const ctl = isHost() ? `<button class="go" id="torank">Everyone ready? Start final ranking</button>` : '';
  return `<div class="grid"><div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start">
    ${promptHead()}${timerHtml()}</div>
    <p class="sub" style="margin-top:8px">Argue it out loud. What does this group honestly think?</p>
    <p class="sub" style="margin-top:6px">No reading out your whole ranking. Share opinions, not lists.</p>
    ${staticItems()}
    <div style="margin-top:16px">${ctl}</div></div>
    <div class="stackc ctl">${roleCard() || joinCard()}${!tv && joined() && !amBlack() ? `<div class="card"><h3>Make your case</h3><p class="note">In the final ranking you score for matching the herd's honest gut ranking. Someone in here is trying to drag one item up or down.</p></div>` : ''}</div></div>`;
}
function pickerCard(title, hint, mine) {
  const its = items();
  return `<div class="card"><h3>${title}</h3><p class="note">${hint} Tap in order. Tap again to undo.</p>
    <div class="items">${its.map(it => { const n = pick.indexOf(it); return `<button data-it="${esc(it)}" class="${n >= 0 ? 'on' : ''}"><span class="num">${n >= 0 ? n + 1 : ''}</span>${esc(it)}</button>`; }).join('')}</div>
    <div class="row" style="margin-top:14px"><button class="go" id="send" ${pick.length < its.length || sending ? 'disabled' : ''}>${mine ? 'Update' : 'Lock it in'}</button>${pick.length ? '<button id="clr">Clear</button>' : ''}</div>
    ${mine ? '<p class="note">Locked in. You can change it until time runs out.</p>' : ''}</div>`;
}
function rankView() {
  const gutPhase = G.phase === 'gut', sub = gutPhase ? gutRanks() : roundRanks(), mine = sub.find(r => r.uid === me());
  const key = G.gid + G.round + G.phase;
  if (pickKey !== key) { pickKey = key; pick = mine ? mine.order.slice() : (!gutPhase ? (gutRanks().find(r => r.uid === me())?.order.slice() || []) : []); }
  let phone = '';
  if (!tv && joined()) {
    phone = roleCard() + (gutPhase
      ? pickerCard(`Gut check: ${esc(prompt()[1].toLowerCase())}`, 'Your honest opinion. Nobody sees it.', mine)
      : pickerCard('Final ranking', amBlack() ? "Doesn't count toward the herd. Rank so you blend in." : "Guess the herd's honest gut ranking. Started from yours.", mine));
  }
  return `<div class="grid"><div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start">
    ${promptHead(gutPhase ? 'Gut check: ' : 'Final ranking: ')}${timerHtml()}</div>
    ${tv || !joined() ? staticItems() : ''}
    <p class="sub" style="margin-top:14px">${gutPhase ? 'Rank honestly. No talking yet.' : 'Guess what the herd honestly thinks.'} Locked in: ${sub.length} of ${players.length}</p>${flock(players, sub.map(r => r.uid))}</div>
    <div class="stackc ctl">${phone || joinCard()}</div></div>`;
}
function revealView() {
  const R = G.reveal || {}, m = R.mission;
  const res = mySec?.gid === G.gid ? mySec?.res?.['r' + G.round] : null;
  let mine = '';
  if (!tv && res) mine = `<div class="card"><h3>Your round (only you see this)</h3><p class="big" style="font-size:40px;margin-top:8px">+${res.pts}</p><p class="note">${amBlack() ? (R.ok ? 'Mission accomplished.' : 'Mission failed.') : `Your final ranking was ${res.d} ${res.d === 1 ? 'step' : 'steps'} from the herd's gut.`}</p></div>`;
  else if (!tv && joined()) mine = `<div class="card"><p>You didn't lock in a final ranking this round.</p></div>`;
  const nextLabel = G.round === MID_AFTER && !G.midDone ? 'Time to accuse' : G.round + 1 < G.rounds ? 'Next round' : 'Final vote';
  const ctl = isHost() ? `<button class="go" id="next">${nextLabel}</button>` : `<p class="sub">Waiting for the host…</p>`;
  const bars = (list) => `<div class="bars">${arr(list).map((it, i) => `<div class="bar"><span class="big">${i + 1}</span><span class="${it === m?.item ? 'mark' : ''}">${esc(it)}</span></div>`).join('')}</div>`;
  return `<div class="grid"><div class="stackc"><div class="card">${pill()}
    <h2 class="prompt" style="margin-top:10px">${esc(R.p || '')}</h2><p class="dir">${esc(R.dir || '')}</p>
    <div class="cols"><div><h3>Honest gut</h3>${bars(R.gut)}</div><div><h3>After arguing</h3>${bars(R.fin)}</div></div>
    <div class="card ${R.ok ? 'secret' : ''}" style="margin-top:16px"><p>The black sheep's mission: ${missionText(m)}. It ended at #${(R.to ?? 0) + 1}.</p><p class="big" style="font-size:26px;margin-top:6px">${R.ok ? 'It worked. Who talked you into that?' : 'It failed. The herd held firm.'}</p></div>
    <div style="margin-top:18px">${ctl}</div></div></div>
    <div class="stackc ctl">${mine}</div></div>`;
}
function voteView() {
  const vs = phaseVotes(), myV = vs.find(v => v.uid === me()), mid = G.vtype === 'mid';
  let phone = '';
  if (!tv && joined()) {
    phone = `<div class="card"><h3>${mid ? 'Accuse someone?' : "Who's the black sheep?"}</h3><p class="note">${amBlack() ? 'You are. Vote for someone else to cover your tracks.' : 'Who kept steering the conversation?'}</p>
    <div class="items">${players.filter(p => p.id !== me()).map(p => `<button data-vote="${esc(p.id)}" class="${myV && myV.target === p.id ? 'on' : ''}"><span class="num">${myV && myV.target === p.id ? '✓' : ''}</span>${esc(p.name)}</button>`).join('')}</div>
    ${myV ? '<p class="note">Vote in. You can change it until time runs out.</p>' : ''}</div>`;
  }
  return `<div class="grid"><div class="stackc"><div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start">
    <h2 class="prompt">${mid ? 'Accuse the black sheep' : 'Final vote'}</h2>${timerHtml()}</div>
    <p class="sub" style="margin-top:8px">${mid ? 'Catch them now and the game ends. Pick wrong and they score for every vote they dodged.' : 'Last chance to catch the black sheep.'}</p>
    <p class="sub" style="margin-top:12px">Voted: ${vs.length} of ${players.length}</p>${flock(players, vs.map(v => v.uid))}
    <p class="note" style="margin-top:12px">Each vote on the black sheep: +${CATCH_PTS}. Each vote they dodge: +${FOOL_PTS} for them. A tie means nobody is accused.</p></div>${recap()}</div>
    <div class="stackc ctl">${phone || joinCard()}</div></div>`;
}
function midresView() {
  const A = G.accuse || {};
  const ctl = isHost() ? `<button class="go" id="cont">Keep playing</button>` : `<p class="sub">Waiting for the host…</p>`;
  return `<div class="grid"><div class="card"><h2 class="prompt">${A.top ? `${esc(nameOf(A.top))} was not the black sheep.` : "The flock couldn't agree."}</h2>
    <p class="sub" style="margin-top:10px">${A.top ? `${A.tally?.[A.top] || 0} of ${A.voters || 0} votes went to the wrong sheep.` : 'Votes were split, so nobody was accused.'} The black sheep is still out there.</p>
    <div style="margin-top:18px">${ctl}</div></div><div class="stackc">${recap()}</div></div>`;
}
function finalView() {
  const F = G.final || {}, A = G.accuse || {}, c = F.blk, scores = F.scores || {};
  const ids = [...new Set([...players.map(p => p.id), ...Object.keys(scores)])];
  const board = ids.map(id => ({ id, s: scores[id] || 0 })).sort((a, b) => b.s - a.s);
  const ctl = isHost() ? `<div class="row"><button class="go" id="again">Play again</button><button id="tolobby">Back to lobby</button></div>` : `<p class="sub">Waiting for the host…</p>`;
  const how = F.caught ? (F.when === 'mid' ? 'Caught early by the accusation.' : 'The flock caught them in the final vote.') : 'They got away with it.';
  return `<div class="grid"><div class="stackc"><div class="card secret"><p>The black sheep was…</p>
    <div class="row" style="gap:14px;margin-top:6px"><svg viewBox="-34 -26 70 64" style="width:90px;height:80px">${sheep(0, 0, 1, true)}</svg><h2 class="prompt">${esc(nameOf(c))}</h2></div>
    <p style="margin-top:12px">${how} ${A.tally?.[c] || 0} of ${A.voters || 0} votes found them.</p>
    <div style="margin-top:16px">${ctl}</div></div>${recap()}</div>
    <div class="card"><h3>Final scores</h3><div class="score">${board.map((b, i) => `<div class="${b.id === c ? 'blk' : ''}"><span>${i + 1}. ${esc(nameOf(b.id))}${b.id === me() ? ' (you)' : ''}</span><span>${b.s}</span></div>`).join('')}</div>
    <p class="note" style="margin-top:12px">Herd: up to ${MAXD} per round for guessing the herd's gut ranking. Black sheep: ${MISSION_PTS} per mission. Votes: +${CATCH_PTS} per catch, +${FOOL_PTS} per dodge.</p></div></div>`;
}
function render() {
  const keep = {}; document.querySelectorAll('#app input[id]').forEach(i => keep[i.id] = i.value);
  const focus = document.activeElement?.id;
  const inGame = G && G.phase && G.phase !== 'lobby';
  $('#hd').className = 'band' + (code ? ' small' : '');
  $('#hdr-btns').innerHTML = code ? `<span class="code">${esc(code)}</span>${!tv && joined() ? '<button class="link" id="leave">Leave</button>' : ''}<button id="tvb">${tv ? 'Play on this device' : 'Use as TV'}</button>${!joined() ? '<button class="link" id="exit">Exit room</button>' : ''}` : '';
  let h = S?.mode === 'local' ? `<div class="banner">Test mode: Firebase isn't set up, so this only works across tabs in one browser.</div>` : '';
  if (!S) h += `<p class="sub">Opening the pasture…</p>`;
  else if (!code) h += landing();
  else if (!loaded) h += `<p class="sub">Joining room ${esc(code)}…</p>`;
  else if (!pub) h += `<div class="card"><h3>Room ${esc(code)} isn't here anymore</h3><button id="exit">Back</button></div>`;
  else if (!inGame) h += lobby();
  else if (G.phase === 'argue') h += argueView();
  else if (G.phase === 'gut' || G.phase === 'rank') h += rankView();
  else if (G.phase === 'reveal') h += revealView();
  else if (G.phase === 'vote') h += voteView();
  else if (G.phase === 'midres') h += midresView();
  else h += finalView();
  if (inGame && isHost() && !HS() && G.phase !== 'final') h += `<p class="err" style="margin-top:16px">This device took over hosting mid-game and can't see the secret roles. Go back to the lobby and start a new game.</p><button id="tolobby">Back to lobby</button>`;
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
    if (b.id === 'joinhere') { const n = nameVal(); if (!n) return; tv = false; return await S.set(RP('pub/players/' + me()), { name: n, joined: S.now() }); }
    if (b.id === 'tvb') { tv = !tv; ls.set('hm_tv', tv ? '1' : '0'); return render(); }
    if (b.id === 'leave') { await S.remove(RP('pub/players/' + me())); return exitRoom(); }
    if (b.id === 'exit') return exitRoom();
    if (b.id === 'copy') { try { await navigator.clipboard.writeText(location.origin + location.pathname + '?room=' + code); note = 'Copied.'; } catch (x) { note = 'Copy failed. Share the code instead.'; } return render(); }
    if (b.dataset.kick) return await S.remove(RP('pub/players/' + b.dataset.kick));
    if (b.id === 'claim') return await setGame({ ...(G || {}), phase: G?.phase || 'lobby', hostId: me() });
    if (b.id === 'addbot') { b.disabled = true; return await addBot(); }
    if (b.id === 'start' || b.id === 'again') { b.disabled = true; return await startGame(); }
    if (b.id === 'tolobby') return await hostWrite({ 'pub/game': { phase: 'lobby', hostId: me() }, 'pub/gut': null, 'pub/ranks': null, 'pub/votes': null, sec: null, hs: null });
    if (b.id === 'torank') { b.disabled = true; return advance('ar' + G.gid + G.round, toRank); }
    if (b.id === 'next') { b.disabled = true; return await afterReveal(); }
    if (b.id === 'cont') { b.disabled = true; return await continueAfterMid(); }
    if (b.id === 'role') { showRole = !showRole; return render(); }
    if (b.dataset.it) { const it = b.dataset.it, i = pick.indexOf(it); if (i >= 0) pick.splice(i, 1); else pick.push(it); return render(); }
    if (b.id === 'clr') { pick = []; return render(); }
    if (b.id === 'send') { sending = true; render(); try { await S.set(RP(`pub/${G.phase === 'gut' ? 'gut' : 'ranks'}/r${G.round}/${me()}`), pick.slice()); } finally { sending = false; render(); } return; }
    if (b.dataset.vote) return await S.set(RP(`pub/votes/${G.vtype}/${me()}`), b.dataset.vote);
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
  $('#app').innerHTML = `<div class="card"><h3>Can't reach the game server</h3><p>${esc(e?.message || e)}</p><p class="note">Check that Anonymous sign-in is turned on in Firebase and that this site is in the authorized domains.</p></div>`;
}
