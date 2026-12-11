'use strict';
// ¿Cuánto Me Conocés? — juego de tablero para parejas, sin dependencias (Node >= 18).
// El juego pone la pregunta y tu pareja escribe las opciones (una verdadera y las falsas).
// Estado en memoria; los navegadores reciben el estado por Server-Sent Events y mandan acciones por POST.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { BOARD, N, CATS } = require('./public/board.js');
const { QUESTIONS, DARES } = require('./questions.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const COLORS = ['#f43f5e', '#8b5cf6'];
const REACTIONS = ['❤️', '😂', '😍', '😱', '🔥', '🙈', '😘', '🤔'];
const ROLL_MS = 1300;      // animación del dado
const HOP_MS = 260;        // por casilla recorrida
const T = {                // tiempos máximos por fase (ms)
  roll: 60000, move: 30000, cat: 30000, write: 180000, answer: 60000, result: 25000, dare: 120000,
  away: 8000,              // si el que tiene que jugar está desconectado
};
const MAX_OPTS = 4;
const MAX_SWAPS = 3;

const rooms = new Map();
const rid = n => crypto.randomBytes(n).toString('hex');
const rint = n => crypto.randomInt(n);
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = rint(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function newCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 5 }, () => A[rint(A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanName = s => clean(s, 16).replace(/[<>]/g, '') || 'Amor';
const cleanAvatar = s => { const a = String(s || '').slice(0, 8); return a.trim() ? a : '💖'; };

// ---------- salas ----------
function createRoom() {
  const room = {
    code: newCode(), players: [], hostId: null, phase: 'lobby',
    settings: { target: 6 },
    turn: 0, dice: { v: 1, seq: 0 }, moveOpts: null, lastMove: null,
    q: null, qseq: 0, result: null, dare: null, winner: null,
    readyAt: 0, deadline: 0, decks: {}, dareDeck: [], timer: null, onTimeout: null, paused: false,
    log: [], logSeq: 0, clients: new Set(), lastActive: Date.now(),
  };
  rooms.set(room.code, room);
  return room;
}

function addPlayer(room, name, avatar) {
  const used = new Set(room.players.map(p => p.color));
  const p = {
    id: rid(4), secret: rid(16), name: cleanName(name), avatar: cleanAvatar(avatar),
    color: COLORS.find(c => !used.has(c)) || COLORS[0],
    pos: 0, hearts: [false, false, false, false, false, false],
    online: false, right: 0, wrong: 0, fooled: 0, lastReact: 0,
  };
  room.players.push(p);
  if (!room.hostId) room.hostId = p.id;
  log(room, `${p.avatar} ${p.name} entró a la sala`, 'join');
  return p;
}

function log(room, text, kind = 'info') {
  room.log.push({ seq: ++room.logSeq, text, kind });
  if (room.log.length > 14) room.log.shift();
}

const cur = room => room.players[room.turn];
const partner = room => room.players[1 - room.turn];
const fill = (text, about) => text.replace(/\{p\}/g, about.name);

function publicState(room, pid) {
  const q = room.q;
  let question = null;
  if (q) {
    const isWriter = pid && partner(room) && pid === partner(room).id;
    question = {
      seq: q.seq, cat: q.cat, text: q.text, swaps: q.swaps, maxSwaps: MAX_SWAPS,
      options: q.options, // null mientras tu pareja escribe
      correct: (room.phase === 'result' || isWriter) ? q.correct : undefined,
    };
  }
  return {
    code: room.code, phase: room.phase, settings: room.settings, hostId: room.hostId,
    turnId: ['lobby', 'over'].includes(room.phase) ? null : (cur(room) || {}).id,
    players: room.players.map(p => ({
      id: p.id, name: p.name, avatar: p.avatar, color: p.color, pos: p.pos, hearts: p.hearts,
      online: p.online, right: p.right, wrong: p.wrong, fooled: p.fooled,
    })),
    dice: room.dice, moveOpts: room.moveOpts, lastMove: room.lastMove,
    question, result: room.result, dare: room.dare, winner: room.winner,
    readyAt: room.readyAt, deadline: room.deadline, log: room.log,
  };
}

function send(client, event, data) {
  try { client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch { /* cliente caído */ }
}

function broadcast(room) {
  const now = Date.now();
  for (const c of room.clients) send(c, 'state', { ...publicState(room, c.pid), me: c.pid, now });
}

function schedule(room, ms, fn) {
  clearTimeout(room.timer);
  room.onTimeout = fn;
  room.timer = setTimeout(() => { room.timer = null; room.onTimeout = null; fn(); }, Math.max(0, ms));
}

// quién tiene que actuar ahora (para acortar el tiempo si se desconecta)
function actorId(room) {
  if (['roll', 'move', 'choose_cat', 'answer'].includes(room.phase)) return cur(room).id;
  if (room.phase === 'write') return partner(room).id;
  return null;
}
const isOnline = (room, id) => !!room.players.find(p => p.id === id && p.online);
// plazo de la fase: normal, o corto si quien tiene que jugar no está
function setDeadline(room, ms) {
  const a = actorId(room);
  const now = Date.now();
  room.deadline = Math.max(room.readyAt, now) + (a && !isOnline(room, a) ? T.away : ms);
  return room.deadline - now;
}

// ---------- flujo ----------
function startGame(room) {
  for (const p of room.players) {
    p.pos = 0; p.hearts = [false, false, false, false, false, false];
    p.right = 0; p.wrong = 0; p.fooled = 0;
  }
  room.decks = {}; room.dareDeck = [];
  room.winner = null; room.result = null; room.q = null; room.dare = null; room.lastMove = null;
  room.turn = rint(room.players.length);
  room.readyAt = Date.now();
  log(room, `💞 ¡Arranca la partida! Empieza ${cur(room).avatar} ${cur(room).name}`, 'start');
  startTurn(room);
}

function startTurn(room) {
  room.phase = 'roll';
  room.q = null; room.result = null; room.dare = null; room.moveOpts = null;
  if (!room.players.some(x => x.online)) {
    room.paused = true; clearTimeout(room.timer); room.deadline = 0;
    broadcast(room); return;
  }
  const p = cur(room);
  const ms = setDeadline(room, T.roll);
  schedule(room, ms, () => {
    if (!p.online) { log(room, `💤 ${p.name} no está y pierde el turno`, 'skip'); nextTurn(room); }
    else doRoll(room);
  });
  broadcast(room);
}

function nextTurn(room) {
  room.turn = 1 - room.turn;
  startTurn(room);
}

function doRoll(room) {
  const p = cur(room);
  const v = 1 + rint(6);
  room.dice = { v, seq: room.dice.seq + 1 };
  const fwd = (p.pos + v) % N, back = (p.pos - v + N) % N;
  room.moveOpts = fwd === back ? [fwd] : [fwd, back];
  room.phase = 'move';
  room.readyAt = Date.now() + ROLL_MS;
  log(room, `🎲 ${p.name} sacó un ${v}`);
  schedule(room, setDeadline(room, T.move), () => doMove(room, room.moveOpts[rint(room.moveOpts.length)]));
  broadcast(room);
}

function doMove(room, to) {
  const p = cur(room);
  const v = room.dice.v;
  const dir = to === (p.pos + v) % N ? 1 : -1;
  room.lastMove = { pid: p.id, from: p.pos, to, dir, steps: v, seq: ((room.lastMove && room.lastMove.seq) || 0) + 1 };
  p.pos = to;
  room.moveOpts = null;
  room.readyAt = Date.now() + v * HOP_MS + 400;
  const sq = BOARD[to];
  if (sq.type === 'again') {
    log(room, `🔁 ${p.name} cayó en "Tirá de nuevo"`, 'again');
    startTurn(room);
  } else if (sq.type === 'dare') {
    startDare(room);
  } else if (sq.type === 'wild' || sq.type === 'start') {
    room.phase = 'choose_cat';
    schedule(room, setDeadline(room, T.cat), () => ask(room, pickMissing(p)));
    broadcast(room);
  } else {
    ask(room, sq.cat);
  }
}

function pickMissing(p) {
  const miss = CATS.map(c => c.id).filter(i => !p.hearts[i]);
  return miss.length ? miss[rint(miss.length)] : rint(6);
}

function draw(room, cat) {
  if (!room.decks[cat] || !room.decks[cat].length) room.decks[cat] = shuffle(QUESTIONS[cat].map((_, i) => i));
  return QUESTIONS[cat][room.decks[cat].pop()];
}

function ask(room, cat) {
  const p = cur(room), r = partner(room);
  room.q = {
    seq: ++room.qseq, cat, text: fill(draw(room, cat), r), swaps: 0,
    options: null, correct: null,
  };
  room.phase = 'write';
  log(room, `✍️ ${r.name} está escribiendo las opciones para ${p.name}`);
  schedule(room, setDeadline(room, T.write), () => writeTimeout(room));
  broadcast(room);
}

function writeTimeout(room) {
  const r = partner(room);
  log(room, `⏰ ${r.name} no escribió las opciones a tiempo: ¡punto regalado!`, 'gift');
  resolve(room, -2);
}

function swapQuestion(room) {
  const q = room.q;
  q.swaps++;
  q.text = fill(draw(room, q.cat), partner(room));
  q.seq = ++room.qseq;
  broadcast(room);
}

function submitOptions(room, correct, fakes) {
  const q = room.q;
  const all = [correct, ...fakes];
  const order = shuffle(all.map((_, i) => i));
  q.options = order.map(k => all[k]);
  q.correct = order.indexOf(0);
  room.phase = 'answer';
  room.readyAt = Date.now() + 500;
  log(room, `📝 ${partner(room).name} ya escribió las opciones`);
  schedule(room, setDeadline(room, T.answer) + 300, () => resolve(room, -1));
  broadcast(room);
}

// chosen: índice elegido, -1 = se le acabó el tiempo, -2 = la pareja no escribió (punto regalado)
function resolve(room, chosen) {
  const p = cur(room), r = partner(room);
  const q = room.q;
  const gift = chosen === -2;
  const ok = gift || chosen === q.correct;
  let heart = false;
  if (ok) {
    p.right++;
    if (!p.hearts[q.cat]) { p.hearts[q.cat] = true; heart = true; }
  } else {
    p.wrong++;
    if (chosen >= 0) r.fooled++;
  }
  room.result = { seq: q.seq, chosen, correct: q.correct, ok, heart, gift, cat: q.cat, timeout: chosen === -1 };
  room.phase = 'result';
  room.readyAt = Date.now();
  if (heart) log(room, `💖 ${p.name} ganó el corazón de ${CATS[q.cat].name}`, 'heart');
  else if (ok) log(room, `✅ ${p.name} acertó (ya tenía ese corazón)`);
  else if (chosen === -1) log(room, `⏰ A ${p.name} se le acabó el tiempo`);
  else log(room, `🙈 ${p.name} no la pegó: cayó en una opción falsa de ${r.name}`, 'fooled');

  room.deadline = Date.now() + T.result;
  schedule(room, T.result, () => afterResult(room));
  broadcast(room);
}

function afterResult(room) {
  const p = cur(room);
  if (p.hearts.filter(Boolean).length >= room.settings.target) {
    clearTimeout(room.timer);
    room.phase = 'over'; room.winner = p.id; room.q = null; room.result = null; room.deadline = 0;
    log(room, `🏆 ¡${p.avatar} ${p.name} completó los corazones y ganó!`, 'win');
    broadcast(room);
  } else nextTurn(room);
}

function startDare(room) {
  if (!room.dareDeck.length) room.dareDeck = shuffle(DARES.map((_, i) => i));
  const p = cur(room), r = partner(room);
  room.dare = { text: DARES[room.dareDeck.pop()].replace(/\{p\}/g, r.name).replace(/\{y\}/g, p.name), done: false };
  room.phase = 'dare';
  log(room, `💋 ${p.name} cayó en un Reto`, 'dare');
  room.deadline = Math.max(room.readyAt, Date.now()) + T.dare;
  schedule(room, room.deadline - Date.now(), () => nextTurn(room));
  broadcast(room);
}

// ---------- acciones ----------
function act(room, p, b) {
  const now = Date.now();
  const isHost = p.id === room.hostId;
  const inGame = !['lobby', 'over'].includes(room.phase);
  const myTurn = inGame && cur(room) && cur(room).id === p.id;
  const amWriter = inGame && partner(room) && partner(room).id === p.id;
  const ready = now >= room.readyAt - 150;
  switch (b.type) {
    case 'settings':
      if (!isHost || room.phase !== 'lobby') return 'Solo quien creó la sala puede cambiar esto';
      if ([3, 4, 5, 6].includes(b.target)) room.settings.target = b.target;
      broadcast(room); return null;
    case 'start':
      if (!isHost || room.phase !== 'lobby') return 'Solo quien creó la sala puede empezar';
      if (room.players.length < 2) return 'Falta que entre tu pareja 💞';
      startGame(room); return null;
    case 'roll':
      if (!myTurn || room.phase !== 'roll' || !ready) return 'No es momento de tirar';
      doRoll(room); return null;
    case 'move':
      if (!myTurn || room.phase !== 'move' || !ready || !room.moveOpts.includes(b.to)) return 'Movimiento inválido';
      doMove(room, b.to); return null;
    case 'cat':
      if (!myTurn || room.phase !== 'choose_cat' || !ready || !Number.isInteger(b.cat) || b.cat < 0 || b.cat > 5) return 'Color inválido';
      ask(room, b.cat); return null;
    case 'swap':
      if (!amWriter || room.phase !== 'write') return 'Ahora no podés cambiar la pregunta';
      if (room.q.swaps >= MAX_SWAPS) return 'Ya cambiaste la pregunta demasiadas veces';
      swapQuestion(room); return null;
    case 'write': {
      if (!amWriter || room.phase !== 'write') return 'No te toca escribir las opciones';
      const correct = clean(b.correct, 80);
      const fakes = (Array.isArray(b.fakes) ? b.fakes : []).map(x => clean(x, 80)).filter(Boolean).slice(0, MAX_OPTS - 1);
      if (!correct) return 'Falta la respuesta verdadera';
      if (!fakes.length) return 'Escribí al menos una opción falsa';
      const seen = new Set();
      for (const o of [correct, ...fakes]) {
        const k = o.toLowerCase();
        if (seen.has(k)) return 'Hay dos opciones iguales';
        seen.add(k);
      }
      submitOptions(room, correct, fakes); return null;
    }
    case 'answer':
      if (!myTurn || room.phase !== 'answer' || !ready || !Number.isInteger(b.i) || b.i < 0 || b.i >= room.q.options.length) return 'Respuesta inválida';
      resolve(room, b.i); return null;
    case 'next':
      if (room.phase === 'result') { afterResult(room); return null; }
      if (room.phase === 'dare') {
        log(room, `💋 Reto cumplido por ${cur(room).name}`);
        nextTurn(room); return null;
      }
      return null;
    case 'react':
      if (!REACTIONS.includes(b.emoji) || now - p.lastReact < 350) return null;
      p.lastReact = now;
      for (const c of room.clients) send(c, 'fx', { type: 'react', id: p.id, emoji: b.emoji });
      return null;
    case 'lobby':
      if (room.phase !== 'over') return 'La partida no terminó';
      clearTimeout(room.timer);
      room.phase = 'lobby'; room.winner = null; room.lastMove = null; room.q = null; room.result = null; room.dare = null;
      for (const x of room.players) { x.pos = 0; x.hearts = [false, false, false, false, false, false]; }
      broadcast(room); return null;
    case 'leave':
      if (room.phase !== 'lobby') return null;
      room.players = room.players.filter(x => x.id !== p.id);
      if (room.hostId === p.id) room.hostId = (room.players[0] || {}).id || null;
      for (const c of room.clients) if (c.pid === p.id) c.pid = null;
      broadcast(room); return null;
    default:
      return 'Acción desconocida';
  }
}

// ---------- HTTP ----------
function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 10000) { reject(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function stream(req, res, url) {
  const room = rooms.get(String(url.searchParams.get('room') || '').toUpperCase());
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive', 'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  if (!room) { res.write('event: gone\ndata: {}\n\n'); res.end(); return; }
  const secret = url.searchParams.get('secret');
  const p = secret ? room.players.find(x => x.secret === secret) : null;
  const client = { res, pid: p ? p.id : null };
  room.clients.add(client);
  room.lastActive = Date.now();
  if (p) {
    p.online = true;
    if (room.paused) { room.paused = false; startTurn(room); }
  }
  broadcast(room);

  req.on('close', () => {
    room.clients.delete(client);
    room.lastActive = Date.now();
    if (!client.pid) return;
    const pl = room.players.find(x => x.id === client.pid);
    if (!pl || [...room.clients].some(c => c.pid === pl.id)) return;
    // gracia corta: si recarga la página vuelve enseguida
    setTimeout(() => {
      if ([...room.clients].some(c => c.pid === pl.id)) return;
      pl.online = false;
      if (actorId(room) === pl.id && room.onTimeout) {
        const now = Date.now();
        room.deadline = Math.min(room.deadline, now + T.away);
        schedule(room, room.deadline - now, room.onTimeout);
      }
      if (!room.players.some(x => x.online) && !['lobby', 'over'].includes(room.phase)) {
        room.paused = true; clearTimeout(room.timer); room.deadline = 0;
      }
      broadcast(room);
    }, 3000);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};

function serveStatic(pathname, res) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { rel = '/'; }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) {
      fs.readFile(path.join(PUBLIC, 'index.html'), (e2, html) => {
        if (e2) { res.writeHead(404); res.end('No encontrado'); return; }
        res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end(html);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (req.method === 'GET' && p === '/api/stream') return stream(req, res, url);
  if (req.method === 'GET' && p === '/health') return json(res, 200, { ok: true, rooms: rooms.size });
  if (req.method === 'POST' && p.startsWith('/api/')) {
    let b;
    try { b = await readJson(req); } catch { return json(res, 400, { error: 'Pedido inválido' }); }
    if (p === '/api/create') {
      const room = createRoom();
      const pl = addPlayer(room, b.name, b.avatar);
      return json(res, 200, { room: room.code, secret: pl.secret });
    }
    const room = rooms.get(String(b.room || '').toUpperCase());
    if (!room) return json(res, 404, { error: 'Esa sala no existe o ya terminó' });
    room.lastActive = Date.now();
    if (p === '/api/join') {
      if (room.players.length >= 2) return json(res, 409, { error: 'Esta sala ya tiene a la pareja completa 💑' });
      const pl = addPlayer(room, b.name, b.avatar);
      broadcast(room);
      return json(res, 200, { room: room.code, secret: pl.secret });
    }
    if (p === '/api/act') {
      const pl = room.players.find(x => x.secret === b.secret);
      if (!pl) return json(res, 403, { error: 'No sos parte de esta partida' });
      const err = act(room, pl, b);
      return json(res, err ? 409 : 200, err ? { error: err } : { ok: true });
    }
    return json(res, 404, { error: 'No encontrado' });
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(p, res);
  res.writeHead(405); res.end();
});

// latido para que proxies y celulares no corten la conexión + limpieza de salas viejas
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    for (const c of room.clients) { try { c.res.write(': ping\n\n'); } catch { /* */ } }
    if (room.clients.size === 0 && now - room.lastActive > 60 * 60 * 1000) {
      clearTimeout(room.timer); rooms.delete(code);
    }
  }
}, 20000);

server.listen(PORT, () => {
  console.log(`\n💞 ¿Cuánto Me Conocés? listo en http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`   En tu red local: http://${a.address}:${PORT}`);
    }
  }
  console.log('');
});
