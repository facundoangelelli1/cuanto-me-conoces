'use strict';
/* ¿Cuánto Me Conocés? — cliente del navegador */
const { CATS, BOARD, N } = window.GAME;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AVATARS = ['💖', '🦊', '🐼', '🐻', '🐰', '🐱', '🐶', '🦄', '🐧', '🌹', '🌻', '⭐'];
const REACTIONS = ['❤️', '😂', '😍', '😱', '🔥', '🙈', '😘', '🤔'];
const TOAST_KINDS = new Set(['heart', 'again', 'win', 'join', 'skip', 'start', 'dare', 'gift', 'fooled']);
const HOP_MS = 260;

const st = {
  room: null, secret: null, es: null, S: null, offset: 0, seen: null,
  avatar: localStorage.getItem('cmc_avatar') || AVATARS[0],
  sound: localStorage.getItem('cmc_sound') !== 'off',
  animating: new Set(), sheetKey: '', sheetStart: 0, sheetTimer: null,
  baselineRes: -1, resShown: -1, winShown: false, autoJoining: false, sending: false,
};
const serverNow = () => Date.now() + st.offset;
const pById = id => (st.S && st.S.players.find(p => p.id === id)) || null;
const me = () => st.S && pById(st.S.me);
const turnP = () => st.S && pById(st.S.turnId);
const otherP = () => st.S && st.S.players.find(p => p.id !== st.S.turnId);

/* ================= audio ================= */
let actx = null;
function ac() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function tone(freq, dur, type = 'sine', vol = 0.12, when = 0, slideTo = null) {
  if (!st.sound) return;
  const a = ac(); if (!a) return;
  const t = a.currentTime + when;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
}
const SFX = {
  step: () => tone(520 + Math.random() * 120, 0.08, 'triangle', 0.07),
  roll: () => { for (let i = 0; i < 9; i++) tone(180 + Math.random() * 320, 0.05, 'square', 0.035, i * 0.12); },
  ok: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', 0.11, i * 0.08)),
  bad: () => { tone(300, 0.3, 'sawtooth', 0.05, 0, 160); tone(200, 0.4, 'sawtooth', 0.045, 0.15, 100); },
  heart: () => [659, 784, 988, 1319, 1568].forEach((f, i) => tone(f, 0.22, 'sine', 0.09, i * 0.08)),
  turn: () => { tone(660, 0.12, 'sine', 0.1); tone(990, 0.18, 'sine', 0.1, 0.1); },
  card: () => tone(300, 0.25, 'sine', 0.06, 0, 900),
  pop: () => tone(500, 0.08, 'sine', 0.08, 0, 900),
  win: () => [523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, i === 5 ? 0.6 : 0.16, 'triangle', 0.12, i * 0.14)),
};
document.addEventListener('pointerdown', () => { if (st.sound) ac(); }, { passive: true });

/* ================= confetti (corazoncitos) ================= */
const cv = $('#confetti'), cx = cv.getContext('2d');
const conf = { parts: [], running: false };
function sizeCanvas() {
  const d = window.devicePixelRatio || 1;
  cv.width = innerWidth * d; cv.height = innerHeight * d; cx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', sizeCanvas); sizeCanvas();
const CONF = ['❤️', '💖', '💕', '💗', '✨', '💘'];
function particle(x, y, vx, vy, g) {
  return { x, y, vx, vy, g, s: 14 + Math.random() * 14, e: CONF[Math.floor(Math.random() * CONF.length)], r: (Math.random() - 0.5), vr: (Math.random() - 0.5) * 0.1 };
}
function burst(n = 60) {
  const x = innerWidth / 2, y = innerHeight / 2;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 8;
    conf.parts.push(particle(x, y, Math.cos(a) * v, Math.sin(a) * v - 4, 0.22));
  }
  runConfetti();
}
function rain(ms = 4500) {
  const end = Date.now() + ms;
  const iv = setInterval(() => {
    for (let i = 0; i < 4; i++) conf.parts.push(particle(Math.random() * innerWidth, -20, (Math.random() - 0.5) * 2, 2 + Math.random() * 3, 0.05));
    runConfetti();
    if (Date.now() > end) clearInterval(iv);
  }, 70);
}
function runConfetti() {
  if (conf.running) return;
  conf.running = true;
  const step = () => {
    cx.clearRect(0, 0, innerWidth, innerHeight);
    conf.parts = conf.parts.filter(p => p.y < innerHeight + 40);
    for (const p of conf.parts) {
      p.vy += p.g; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.font = `${p.s}px serif`; cx.textAlign = 'center';
      cx.fillText(p.e, 0, 0); cx.restore();
    }
    if (conf.parts.length) requestAnimationFrame(step);
    else { conf.running = false; cx.clearRect(0, 0, innerWidth, innerHeight); }
  };
  requestAnimationFrame(step);
}

/* ================= UI comunes ================= */
function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`; el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('bye'); setTimeout(() => el.remove(), 300); }, 3000);
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
}
function showScreen(id) { for (const s of ['home', 'lobby', 'game']) $('#' + s).classList.toggle('hidden', s !== id); }
const openModal = id => $('#' + id).classList.remove('hidden');
const closeModal = id => $('#' + id).classList.add('hidden');
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch { /* */ } }
const shareUrl = () => `${location.origin}/?sala=${st.room}`;
async function copyLink() {
  const link = shareUrl();
  try { await navigator.clipboard.writeText(link); }
  catch {
    const t = document.createElement('textarea'); t.value = link; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch { /* */ } t.remove();
  }
  toast('🔗 ¡Link copiado! Mandáselo a tu pareja');
}
async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'No se pudo conectar con el servidor');
  return d;
}
async function act(type, extra = {}) {
  try { await api('/api/act', { room: st.room, secret: st.secret, type, ...extra }); return true; }
  catch (e) { if (type !== 'react') toast('⚠️ ' + e.message); return false; }
}
const catBadge = c => `<span class="cat-badge" style="background:${CATS[c].color}">${CATS[c].icon} ${CATS[c].name}</span>`;
const legendHtml = () => CATS.map(c => `<span style="background:${c.color}">${c.icon} ${c.name}</span>`).join('');

/* ================= inicio ================= */
function buildFloaties() {
  const box = $('.floaties');
  const icons = ['❤️', '💕', '💌', '🎲', '💞', '🌹'];
  for (let i = 0; i < 14; i++) {
    const s = document.createElement('span');
    s.textContent = icons[i % icons.length];
    s.style.left = Math.random() * 100 + 'vw';
    s.style.animationDuration = 16 + Math.random() * 18 + 's';
    s.style.animationDelay = -Math.random() * 30 + 's';
    s.style.fontSize = 18 + Math.random() * 26 + 'px';
    box.appendChild(s);
  }
}
function buildAvatarGrid() {
  $('#avatarGrid').innerHTML = AVATARS.map(a => `<button type="button" class="avatar-opt ${a === st.avatar ? 'sel' : ''}" data-a="${a}">${a}</button>`).join('');
  $('#avatarGrid').addEventListener('click', e => {
    const b = e.target.closest('.avatar-opt'); if (!b) return;
    st.avatar = b.dataset.a; localStorage.setItem('cmc_avatar', st.avatar);
    $$('.avatar-opt').forEach(x => x.classList.toggle('sel', x === b)); SFX.pop();
  });
}
function getName() {
  const n = $('#nameInput').value.trim();
  if (!n) { $('#homeError').textContent = 'Escribí tu nombre para jugar 🙂'; $('#nameInput').focus(); return null; }
  localStorage.setItem('cmc_name', n);
  return n;
}
function showInvite(code) {
  st.room = code;
  $('#inviteCode').textContent = code;
  $('#inviteBanner').classList.remove('hidden'); $('#joinBox').classList.remove('hidden'); $('#createBox').classList.add('hidden');
}
function hideInvite() {
  $('#inviteBanner').classList.add('hidden'); $('#joinBox').classList.add('hidden'); $('#createBox').classList.remove('hidden');
}
async function createRoom() {
  const name = getName(); if (!name) return;
  $('#createBtn').disabled = true;
  try { const d = await api('/api/create', { name, avatar: st.avatar }); enterRoom(d.room, d.secret); }
  catch (e) { $('#homeError').textContent = e.message; }
  $('#createBtn').disabled = false;
}
async function joinRoom(code) {
  const name = getName(); if (!name) return;
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 5) { $('#homeError').textContent = 'El código tiene 5 letras/números'; return; }
  try { const d = await api('/api/join', { room: code, name, avatar: st.avatar }); enterRoom(d.room, d.secret); }
  catch (e) { $('#homeError').textContent = e.message; }
}
function enterRoom(room, secret) {
  st.room = room; st.secret = secret;
  if (secret) localStorage.setItem('cmc_s_' + room, secret);
  history.replaceState(null, '', '/?sala=' + room);
  $('#homeError').textContent = '';
  connect();
}
function goHome(msg = '') {
  if (st.es) st.es.close();
  st.es = null; st.S = null; st.room = null; st.secret = null;
  history.replaceState(null, '', '/');
  for (const m of ['sheet', 'winModal']) closeModal(m);
  hideInvite(); showScreen('home');
  $('#homeError').textContent = msg;
}

/* ================= conexión ================= */
function connect() {
  if (st.es) st.es.close();
  st.seen = null; st.S = null; st.sheetKey = ''; st.winShown = false;
  const es = new EventSource(`/api/stream?room=${encodeURIComponent(st.room)}&secret=${encodeURIComponent(st.secret || '')}`);
  st.es = es;
  es.addEventListener('state', e => onState(JSON.parse(e.data)));
  es.addEventListener('fx', e => onFx(JSON.parse(e.data)));
  es.addEventListener('gone', () => {
    es.close(); localStorage.removeItem('cmc_s_' + st.room);
    goHome('Esa sala ya no existe. ¡Creá una nueva!');
  });
}

function onState(s) {
  st.offset = s.now - Date.now();
  const prev = st.S;
  st.S = s;
  const first = !st.seen;
  if (first) {
    st.seen = { dice: s.dice.seq, move: s.lastMove ? s.lastMove.seq : 0, log: 0 };
    st.baselineRes = s.result ? s.result.seq : -1;
  }
  if (s.phase === 'lobby') {
    showScreen('lobby');
    for (const m of ['sheet', 'winModal']) closeModal(m);
    st.winShown = false; st.sheetKey = '';
    renderLobby(s);
    if (!s.me) autoJoin();
  } else {
    showScreen('game');
    renderGame(s, prev, first);
  }
  handleLog(s, first);
}

function autoJoin() {
  const name = localStorage.getItem('cmc_name');
  if (st.autoJoining || !name || !st.room || st.S.players.length >= 2) return;
  st.autoJoining = true;
  api('/api/join', { room: st.room, name, avatar: st.avatar })
    .then(d => { if (d.secret) enterRoom(d.room, d.secret); })
    .catch(() => {})
    .finally(() => { st.autoJoining = false; });
}

function handleLog(s, first) {
  const feed = $('#feed');
  if (first) feed.innerHTML = '';
  for (const e of s.log) {
    if (e.seq <= st.seen.log) continue;
    const li = document.createElement('li'); li.textContent = e.text; feed.prepend(li);
    if (!first && TOAST_KINDS.has(e.kind)) {
      const delay = ['again', 'dare'].includes(e.kind) ? Math.max(0, s.readyAt - serverNow()) : 0;
      setTimeout(() => toast(e.text, e.kind), delay);
    }
  }
  while (feed.children.length > 14) feed.lastChild.remove();
  if (s.log.length) st.seen.log = Math.max(st.seen.log, s.log[s.log.length - 1].seq);
}

function onFx(fx) {
  if (fx.type !== 'react') return;
  const p = pById(fx.id);
  const el = document.createElement('div');
  el.className = 'react-float';
  el.style.left = 8 + Math.random() * 78 + '%';
  el.innerHTML = `${fx.emoji}<small>${esc(p ? p.name : '')}</small>`;
  $('#reactLayer').appendChild(el);
  setTimeout(() => el.remove(), 2300);
  SFX.pop();
}

/* ================= sala de espera ================= */
function renderLobby(s) {
  const isHost = s.me && s.me === s.hostId;
  $('#lobbyCode').textContent = s.code;
  $('#shareLink').value = shareUrl();
  const card = p => p
    ? `<div class="pc on" style="border-color:${p.color}"><div class="av">${esc(p.avatar)}</div><div class="nm">${esc(p.name)}</div>
        <div class="tg">${[p.id === s.me ? 'vos' : '', !p.online ? 'desconectado/a' : ''].filter(Boolean).join(' · ')}</div></div>`
    : `<div class="pc"><div class="av">❔</div><div class="nm">Tu pareja</div><div class="tg">esperando…</div></div>`;
  $('#lobbyPlayers').innerHTML = card(s.players[0]) + '<div class="amp">💞</div>' + card(s.players[1]);
  $('#targetSeg').innerHTML = [3, 4, 5, 6].map(v => `<button data-v="${v}" class="${s.settings.target === v ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${v} ❤️</button>`).join('');
  $('#startBtn').classList.toggle('hidden', !isHost);
  $('#startBtn').disabled = s.players.length < 2;
  $('#startBtn').textContent = s.players.length < 2 ? '⏳ Esperando a tu pareja…' : '💞 ¡Empezar!';
  $('#waitHost').classList.toggle('hidden', !!isHost || !s.me);
  $('#leaveBtn').classList.toggle('hidden', !s.me);
}

/* ================= tablero ================= */
const POS = [];
const sqEls = [];
const tokEls = new Map();
function sqInfo(i) {
  const b = BOARD[i];
  const rainbow = 'url(#rainbow)';
  if (b.type === 'again') return { fill: '#5b21b6', icon: '🔁', name: 'Tirá de nuevo' };
  if (b.type === 'dare') return { fill: '#be185d', icon: '💋', name: 'Reto' };
  if (b.type === 'wild') return { fill: rainbow, icon: '🌈', name: 'Comodín' };
  if (b.type === 'start') return { fill: rainbow, icon: '🏁', name: 'Salida' };
  const c = CATS[b.cat];
  return { fill: c.color, icon: c.icon, name: c.name };
}
function buildBoard() {
  const R = 420, C = 500;
  for (let i = 0; i < N; i++) {
    const a = -Math.PI / 2 + (i / N) * Math.PI * 2;
    POS.push({ x: C + R * Math.cos(a), y: C + R * Math.sin(a) });
  }
  let html = `<defs><linearGradient id="rainbow" x1="0" y1="0" x2="1" y2="1">${CATS.map((c, i) => `<stop offset="${(i / 5) * 100}%" stop-color="${c.color}"/>`).join('')}</linearGradient></defs>
    <circle class="ring" cx="500" cy="500" r="${R}"/>
    <text x="500" y="500" text-anchor="middle" dominant-baseline="central" font-size="380" opacity=".06">💞</text>`;
  BOARD.forEach((b, i) => {
    const info = sqInfo(i);
    const r = b.type === 'cat' ? 40 : 44;
    html += `<g transform="translate(${POS[i].x.toFixed(1)} ${POS[i].y.toFixed(1)})"><g class="sq ${b.type}" data-i="${i}">
      <title>${info.name}</title><circle class="sq-shape" r="${r}" fill="${info.fill}"/>
      <text class="sq-label" font-size="${b.type === 'cat' ? 30 : 36}">${info.icon}</text></g></g>`;
  });
  html += '<g id="tokens"></g>';
  $('#board').innerHTML = html;
  $$('#board .sq').forEach(el => { sqEls[+el.dataset.i] = el; });
  $('#board').addEventListener('click', e => {
    const g = e.target.closest('.sq.option.mine'); if (!g) return;
    clearOptions(); act('move', { to: +g.dataset.i });
  });
}
function tokenEl(p) {
  let g = tokEls.get(p.id);
  if (!g) {
    g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'tok');
    g.innerHTML = '<circle class="tok-body" r="30"/><text class="tok-emoji"></text>';
    $('#tokens').appendChild(g); tokEls.set(p.id, g);
    placeAt(g, p.pos, 0, 0);
  }
  g.querySelector('.tok-body').setAttribute('fill', p.color);
  g.querySelector('.tok-emoji').textContent = p.avatar;
  return g;
}
const placeAt = (g, i, dx, dy) => g.setAttribute('transform', `translate(${(POS[i].x + dx).toFixed(1)} ${(POS[i].y + dy).toFixed(1)})`);
function offsetFor(p, players) {
  const same = players.filter(x => x.pos === p.pos && !st.animating.has(x.id));
  if (same.length < 2) return [0, 0];
  return same.indexOf(p) === 0 ? [-20, -14] : [20, 14];
}
function renderTokens(s, first) {
  const lm = s.lastMove;
  if (lm && lm.seq > st.seen.move && !first) {
    st.seen.move = lm.seq;
    const p = pById(lm.pid);
    if (p) animateMove(tokenEl(p), lm);
  } else if (lm) st.seen.move = Math.max(st.seen.move, lm.seq);
  for (const p of s.players) {
    const g = tokenEl(p);
    g.classList.toggle('active', p.id === s.turnId);
    if (!st.animating.has(p.id)) { const [dx, dy] = offsetFor(p, s.players); placeAt(g, p.pos, dx, dy); }
  }
}
function animateMove(g, lm) {
  st.animating.add(lm.pid);
  let k = 0;
  const hop = () => {
    k++;
    const i = (lm.from + lm.dir * k + N * 10) % N;
    placeAt(g, i, 0, -10); SFX.step();
    setTimeout(() => placeAt(g, i, 0, 0), HOP_MS / 2);
    if (k < lm.steps) setTimeout(hop, HOP_MS);
    else setTimeout(() => { st.animating.delete(lm.pid); if (st.S) renderTokens(st.S, false); }, HOP_MS);
  };
  hop();
}
function clearOptions() { sqEls.forEach(el => el.classList.remove('option', 'mine')); }

/* ================= partida ================= */
function renderPlayers(s) {
  $('#playersBar').innerHTML = s.players.map(p => `
    <div class="pcard ${p.id === s.turnId ? 'turn' : ''} ${p.online ? '' : 'off'}" style="--pc:${p.color}">
      <div class="top"><span class="av">${esc(p.avatar)}</span><span class="nm">${esc(p.name)}</span>${p.id === s.me ? '<span class="me">vos</span>' : ''}</div>
      <div class="hearts">${CATS.map(c => `<i class="${p.hearts[c.id] ? 'got' : ''}" style="--c:${c.color}" title="${c.name}">${c.icon}</i>`).join('')}</div>
    </div>`).join('');
}

function renderDice(s, first) {
  const d = $('#dice');
  if (!first && s.dice.seq > st.seen.dice) {
    st.seen.dice = s.dice.seq;
    d.classList.add('rolling'); d.innerHTML = '<span>🎲</span>'; SFX.roll();
    setTimeout(() => { d.classList.remove('rolling'); d.innerHTML = `<span>${s.dice.v}</span>`; renderCenter(st.S); }, 1250);
  } else if (!d.classList.contains('rolling')) {
    st.seen.dice = s.dice.seq;
    d.innerHTML = s.dice.seq ? `<span>${s.dice.v}</span>` : '<span>🎲</span>';
  }
}

function renderCenter(s) {
  if (!s) return;
  const tp = turnP(), mine = s.turnId && s.turnId === s.me;
  const rolling = $('#dice').classList.contains('rolling');
  let status = '', btns = '';
  clearOptions();
  if (s.phase === 'over') {
    const w = pById(s.winner); status = w ? `🏆 ¡Ganó ${esc(w.name)}!` : 'Fin';
  } else if (!s.players.some(p => p.online)) status = 'Esperando que vuelvan…';
  else if (s.phase === 'roll') {
    status = mine ? '¡Te toca! 🎲' : `Turno de ${esc(tp.name)}`;
    if (mine) btns = '<button class="btn btn-primary" data-act="roll">🎲 Tirar dado</button>';
  } else if (s.phase === 'move') {
    if (rolling) status = `${esc(tp.name)} tira el dado…`;
    else {
      const v = s.dice.v, fwd = (tp.pos + v) % N, back = (tp.pos - v + N) % N;
      status = mine ? `Sacaste ${v}. ¿Para dónde vas?` : `${esc(tp.name)} está eligiendo para dónde ir`;
      for (const i of s.moveOpts || []) { sqEls[i].classList.add('option'); if (mine) sqEls[i].classList.add('mine'); }
      if (mine) {
        if ((s.moveOpts || []).includes(back) && back !== fwd) btns += `<button class="btn btn-secondary" data-move="${back}">⬅️ ${sqInfo(back).icon}</button>`;
        btns += `<button class="btn btn-secondary" data-move="${fwd}">${sqInfo(fwd).icon} ➡️</button>`;
      }
    }
  } else if (s.phase === 'choose_cat') status = mine ? 'Elegí un color 🌈' : `${esc(tp.name)} elige un color`;
  else if (s.phase === 'write') status = mine ? `${esc(otherP().name)} escribe tus opciones ✍️` : 'Te toca escribir las opciones ✍️';
  else if (s.phase === 'answer') status = mine ? '¡Elegí la verdadera!' : `${esc(tp.name)} está eligiendo…`;
  else if (s.phase === 'result') status = s.result && s.result.ok ? '¡Acertó! 💖' : '¡Lo engañaron! 🙈';
  else if (s.phase === 'dare') status = '💋 ¡Reto!';
  $('#status').innerHTML = status;
  $('#centerBtns').innerHTML = btns;
}

function renderGame(s, prev, first) {
  if (!sqEls.length) buildBoard();
  $('#gameCode').textContent = s.code;
  renderPlayers(s);
  renderTokens(s, first);
  renderDice(s, first);
  renderCenter(s);
  if (!first && prev && prev.turnId !== s.turnId && s.turnId === s.me && s.phase === 'roll') { SFX.turn(); vibrate(60); }
  // resultado nuevo: sonido y corazones
  if (s.result && s.result.seq !== st.resShown && s.result.seq !== st.baselineRes && s.phase === 'result') {
    st.resShown = s.result.seq;
    if (s.result.heart) { SFX.heart(); burst(); vibrate([40, 40, 80]); }
    else if (s.result.ok) SFX.ok();
    else SFX.bad();
  }
  renderSheet(s);
  if (s.phase === 'over') showWin(s); else { closeModal('winModal'); st.winShown = false; }
}

/* ================= hoja: color, opciones, respuesta, resultado, reto ================= */
function sheetKeyFor(s) {
  const q = s.question;
  switch (s.phase) {
    case 'choose_cat': return 'cat:' + s.lastMove?.seq;
    case 'write': return 'write:' + q.seq;
    case 'answer': return 'answer:' + q.seq;
    case 'result': return 'result:' + q.seq;
    case 'dare': return 'dare:' + s.lastMove?.seq;
    default: return '';
  }
}
function renderSheet(s) {
  clearTimeout(st.sheetTimer);
  const key = sheetKeyFor(s);
  if (!key) { closeModal('sheet'); st.sheetKey = ''; return; }
  const wait = s.readyAt - serverNow();
  if (wait > 0 && key !== st.sheetKey) {
    // esperar a que termine de moverse la ficha
    st.sheetTimer = setTimeout(() => st.S && renderSheet(st.S), wait + 30);
    return;
  }
  if (key === st.sheetKey) {
    if (s.phase === 'write') updateWriteHeader(s); // solo el contador de cambios, sin borrar lo escrito
    return;
  }
  st.sheetKey = key;
  st.sheetStart = serverNow();
  const body = $('#sheetBody');
  const mine = s.turnId === s.me;
  const tp = turnP(), op = otherP();
  const amWriter = !!s.me && op && s.me === op.id;
  const q = s.question;
  let html = '';
  if (s.phase === 'choose_cat') {
    const meP = tp;
    html = `<h2>🌈 ${mine ? 'Elegí el color' : esc(tp.name) + ' está eligiendo el color'}</h2>
      <p class="hint">${mine ? 'Te conviene uno que todavía no tengas.' : 'Esperá un toque…'}</p>
      <div class="cat-grid">${CATS.map(c => `<button class="cat-btn ${meP.hearts[c.id] ? 'have' : ''}" style="background:${c.color}" data-cat="${c.id}" ${mine ? '' : 'disabled'}>
        ${c.icon} ${c.name}<small>${meP.hearts[c.id] ? 'ya lo tiene' : 'falta'}</small></button>`).join('')}</div>`;
  } else if (s.phase === 'write') {
    if (amWriter) {
      html = `${catBadge(q.cat)}<div class="q-text" id="qText">${esc(q.text)}</div>
        <p class="hint">Escribí la respuesta <b>verdadera</b> y opciones falsas para confundir a <b>${esc(tp.name)}</b>. Después se mezclan.</p>
        <label class="field-lbl truth">✅ La verdadera</label>
        <input class="input opt-input truth" id="optTrue" maxlength="80" placeholder="La respuesta correcta">
        <label class="field-lbl">🙈 Las falsas (mínimo 1)</label>
        <input class="input opt-input" id="optF1" maxlength="80" placeholder="Opción falsa 1">
        <input class="input opt-input" id="optF2" maxlength="80" placeholder="Opción falsa 2 (opcional)">
        <input class="input opt-input" id="optF3" maxlength="80" placeholder="Opción falsa 3 (opcional)">
        <div class="sheet-actions">
          <button class="btn btn-secondary" id="swapBtn">🔄 Otra pregunta</button>
          <button class="btn btn-primary" id="sendOpts">Enviar 💌</button>
        </div>`;
    } else {
      html = `${catBadge(q.cat)}<div class="q-text" id="qText">${esc(q.text)}</div>
        <div class="waiting"><div class="big">✍️</div><p><b>${esc(op.name)}</b> está escribiendo las opciones<span class="dots"></span></p>
        <p class="hint">${mine ? 'Una es la verdadera… las otras son para engañarte 😏' : `Después ${esc(tp.name)} tiene que adivinar la verdadera.`}</p></div>`;
    }
  } else if (s.phase === 'answer') {
    html = `${catBadge(q.cat)}<div class="q-text">${esc(q.text)}</div>
      <p class="hint">${mine ? `¿Cuál es la verdadera? Las opciones las escribió ${esc(op.name)} 😏` : `Esperando que ${esc(tp.name)} elija…`}</p>
      <div class="options">${q.options.map((o, i) => {
        const truth = !mine && q.correct === i;
        return `<button class="opt ${mine ? 'pick' : ''} ${truth ? 'truth' : ''}" data-ans="${i}" ${mine ? '' : 'disabled'}>${esc(o)}${truth ? '<span class="tag2">✅ la verdadera</span>' : ''}</button>`;
      }).join('')}</div>`;
    SFX.card();
  } else if (s.phase === 'result') {
    const r = s.result;
    const verdict = r.gift
      ? `<div class="big">🎁</div><h3>¡Punto regalado!</h3><p class="hint">${esc(op.name)} no escribió las opciones a tiempo.</p>`
      : r.ok
        ? `<div class="big">💖</div><h3>${mine ? '¡La pegaste!' : `¡${esc(tp.name)} te conoce!`}</h3><p class="hint">${r.heart ? `Corazón de <b>${CATS[r.cat].name}</b> ganado.` : 'Ese corazón ya lo tenía.'}</p>`
        : r.timeout
          ? `<div class="big">⏰</div><h3>¡Se acabó el tiempo!</h3>`
          : `<div class="big">🙈</div><h3>${mine ? `¡${esc(op.name)} te engañó!` : `¡Engañaste a ${esc(tp.name)}!`}</h3>`;
    html = `${catBadge(q.cat)}<div class="q-text">${esc(q.text)}</div>
      ${q.options ? `<div class="options">${q.options.map((o, i) => {
        const cls = i === r.correct ? 'truth' : i === r.chosen ? 'wrong' : 'dim';
        const tag = i === r.correct ? '✅ verdadera' : i === r.chosen ? '❌ elegida' : '';
        return `<button class="opt ${cls}" disabled>${esc(o)}${tag ? `<span class="tag2">${tag}</span>` : ''}</button>`;
      }).join('')}</div>` : ''}
      <div class="verdict">${verdict}</div>
      <p class="hint center">💬 ¡Aprovechen para contarse la historia detrás de la respuesta!</p>
      ${s.me ? '<button class="btn btn-primary btn-big" data-act="next">Seguir ▶</button>' : ''}`;
  } else if (s.phase === 'dare') {
    html = `<div class="center"><span class="cat-badge" style="background:#f9a8d4">💋 Reto</span></div>
      <div class="dare-text">${esc(s.dare.text)}</div>
      <p class="hint center">${mine ? '¡Te toca!' : `Le toca a ${esc(tp.name)}. Cuando lo cumpla, dale a "Cumplido".`}</p>
      <button class="btn btn-primary btn-big" data-act="next">✅ ¡Cumplido!</button>`;
  }
  body.innerHTML = html;
  openModal('sheet');
  if (s.phase === 'write' && amWriter) {
    updateWriteHeader(s);
    const ids = ['optTrue', 'optF1', 'optF2', 'optF3'];
    ids.forEach((id, k) => $('#' + id).addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (k < ids.length - 1) $('#' + ids[k + 1]).focus(); else sendOptions();
    }));
    $('#sendOpts').onclick = sendOptions;
    $('#swapBtn').onclick = () => act('swap');
    setTimeout(() => $('#optTrue') && $('#optTrue').focus(), 250);
    SFX.card(); vibrate(60);
  }
}
function updateWriteHeader(s) {
  const q = s.question;
  const t = $('#qText');
  if (t && t.textContent !== q.text) { t.textContent = q.text; t.animate([{ opacity: 0 }, { opacity: 1 }], 300); }
  const b = $('#swapBtn');
  if (b) {
    const left = q.maxSwaps - q.swaps;
    b.disabled = left <= 0;
    b.textContent = left > 0 ? `🔄 Otra pregunta (${left})` : '🔄 Sin cambios';
  }
}
async function sendOptions() {
  if (st.sending) return;
  const v = id => ($('#' + id) ? $('#' + id).value.trim() : '');
  const correct = v('optTrue');
  const fakes = ['optF1', 'optF2', 'optF3'].map(v).filter(Boolean);
  if (!correct) { toast('✅ Escribí la respuesta verdadera'); $('#optTrue').focus(); return; }
  if (!fakes.length) { toast('🙈 Poné al menos una opción falsa'); $('#optF1').focus(); return; }
  st.sending = true; $('#sendOpts').disabled = true;
  await act('write', { correct, fakes });
  st.sending = false; if ($('#sendOpts')) $('#sendOpts').disabled = false;
}

/* ================= tiempos ================= */
setInterval(() => {
  const s = st.S;
  if (!s || s.phase === 'lobby') return;
  const left = s.deadline ? Math.max(0, s.deadline - serverNow()) : 0;
  const total = Math.max(1, (s.deadline || 0) - st.sheetStart);
  $('#timebarFill').style.transform = `scaleX(${s.deadline ? Math.min(1, left / total) : 0})`;
  const secs = Math.ceil(left / 1000);
  $('#centerTimer').textContent = s.deadline && ['roll', 'move'].includes(s.phase) && secs <= 20 ? `⏱ ${secs}s` : '';
}, 200);

/* ================= fin ================= */
function showWin(s) {
  if (st.winShown) return;
  st.winShown = true;
  const w = pById(s.winner);
  $('#winTitle').textContent = w ? (w.id === s.me ? '¡Ganaste! Conocés a tu pareja 💖' : `¡Ganó ${w.name}! 💖`) : 'Fin';
  $('#winStats').innerHTML = s.players.map(p => `<div style="border:2px solid ${p.color}"><b>${esc(p.avatar)} ${esc(p.name)}</b>
    ❤️ ${p.hearts.filter(Boolean).length} corazones<br>✅ ${p.right} aciertos<br>🙈 engañó ${p.fooled} ${p.fooled === 1 ? 'vez' : 'veces'}</div>`).join('');
  closeModal('sheet');
  setTimeout(() => { openModal('winModal'); SFX.win(); rain(); }, 600);
}

/* ================= eventos ================= */
document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.open) { openModal(t.dataset.open); return; }
  if (t.dataset.close) { closeModal(t.dataset.close); return; }
  if (t.dataset.act === 'roll') { t.disabled = true; act('roll'); return; }
  if (t.dataset.act === 'next') { t.disabled = true; act('next'); return; }
  if (t.dataset.move !== undefined) { clearOptions(); $('#centerBtns').innerHTML = ''; act('move', { to: +t.dataset.move }); return; }
  if (t.dataset.cat !== undefined) { act('cat', { cat: +t.dataset.cat }); return; }
  if (t.dataset.ans !== undefined && t.classList.contains('pick')) {
    $$('.opt.pick').forEach(b => { b.disabled = true; b.classList.remove('pick'); });
    t.style.borderColor = '#fff';
    act('answer', { i: +t.dataset.ans }); return;
  }
  if (t.closest('#targetSeg') && t.dataset.v) { act('settings', { target: +t.dataset.v }); return; }
  if (t.closest('#reactions')) { act('react', { emoji: t.textContent }); return; }
});
$('#rules').addEventListener('click', e => { if (e.target.id === 'rules') closeModal('rules'); });
$('#createBtn').onclick = createRoom;
$('#joinCodeBtn').onclick = () => joinRoom($('#codeInput').value);
$('#codeInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom($('#codeInput').value); });
$('#joinInviteBtn').onclick = () => joinRoom(st.room);
$('#createInsteadBtn').onclick = () => { hideInvite(); history.replaceState(null, '', '/'); };
$('#copyBtn').onclick = copyLink;
if (navigator.share) {
  $('#shareBtn').classList.remove('hidden');
  $('#shareBtn').onclick = () => navigator.share({ title: '¿Cuánto Me Conocés?', text: '¿Jugamos? 💞 Entrá a mi sala:', url: shareUrl() }).catch(() => {});
}
$('#startBtn').onclick = () => act('start');
$('#leaveBtn').onclick = async () => { await act('leave'); localStorage.removeItem('cmc_s_' + st.room); goHome(); };
$('#againBtn').onclick = () => act('lobby');
$('#homeBtn').onclick = () => goHome();
$('#soundBtn').onclick = () => {
  st.sound = !st.sound; localStorage.setItem('cmc_sound', st.sound ? 'on' : 'off');
  $('#soundBtn').textContent = st.sound ? '🔊' : '🔇';
};

/* ================= arranque ================= */
(function init() {
  buildFloaties();
  buildAvatarGrid();
  $('#legend').innerHTML = legendHtml();
  $('#rulesLegend').innerHTML = legendHtml();
  $('#reactions').innerHTML = REACTIONS.map(r => `<button type="button">${r}</button>`).join('');
  $('#soundBtn').textContent = st.sound ? '🔊' : '🔇';
  $('#nameInput').value = localStorage.getItem('cmc_name') || '';
  const params = new URLSearchParams(location.search);
  const code = (params.get('sala') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length === 5) {
    const secret = localStorage.getItem('cmc_s_' + code);
    if (secret) { enterRoom(code, secret); return; }
    showInvite(code);
  }
  showScreen('home');
})();
