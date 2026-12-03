import { PoseLandmarker, FilesetResolver, DrawingUtils } from './lib/vision_bundle.mjs';
import { detectBar, barYAt } from './bar.js';

{
// ---------- настройки ----------
const BROKER = new URLSearchParams(location.search).get('broker') || 'wss://broker.hivemq.com:8884/mqtt';
const NS = 'pullupranking/v1';
const PREP = 10, ROUND = 60;          // секунд: подготовка и раунд
const PTS = { win: 30, draw: 15, loss: 5, perRep: 1 };
const $ = id => document.getElementById(id);

// ---------- профиль ----------
const LS = 'pr_profile_v1';
const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
let me;
try { me = JSON.parse(localStorage.getItem(LS)); } catch { me = null; }
if (!me || !me.id) me = { id: rid(), name: '', points: 0, wins: 0, losses: 0, draws: 0, best: 0, total: 0 };
const save = () => { try { localStorage.setItem(LS, JSON.stringify(me)); } catch {} };
const tier = p => p >= 1500 ? 'Легенда турника' : p >= 700 ? 'Машина' : p >= 300 ? 'Боец' : p >= 100 ? 'Любитель' : 'Новичок';

function renderProfile() {
  $('nameCard').hidden = !!me.name;
  $('profile').hidden = !me.name;
  document.querySelector('.menu').hidden = !me.name;
  $('pName').textContent = me.name;
  $('pTier').textContent = tier(me.points);
  $('pPts').textContent = me.points;
  $('sW').textContent = me.wins; $('sL').textContent = me.losses; $('sB').textContent = me.best; $('sT').textContent = me.total;
}
$('nameForm').onsubmit = e => {
  e.preventDefault();
  const n = $('nameIn').value.trim().slice(0, 18);
  if (!n) return;
  me.name = n; save(); renderProfile(); publishProfile();
};

// ---------- экраны ----------
function show(id) { document.querySelectorAll('.scr').forEach(s => s.classList.toggle('on', s.id === id)); }
document.querySelectorAll('[data-home]').forEach(b => b.onclick = goHome);
function goHome() { leaveRoom(); stopSeek(); stopCamera(); unsub(`${NS}/players/+`); renderProfile(); show('home'); }

// ---------- сеть (бесплатный публичный MQTT-сервер) ----------
let client = null; const subs = new Set(); const handlers = [];
function net() {
  if (client) return client;
  client = mqtt.connect(BROKER, { clientId: 'pr_' + me.id + '_' + Math.random().toString(36).slice(2, 6), clean: true, reconnectPeriod: 2000, connectTimeout: 10000 });
  client.on('connect', () => { setNet(true); subs.forEach(t => client.subscribe(t)); publishProfile(); });
  client.on('offline', () => setNet(false));
  client.on('close', () => setNet(false));
  client.on('message', (topic, buf) => {
    let m; try { m = JSON.parse(buf.toString()); } catch { return; }
    if (!m || typeof m !== 'object') return;
    handlers.forEach(h => h(topic, m));
  });
  return client;
}
function setNet(ok) { const n = $('net'); n.classList.toggle('ok', ok); n.lastChild.textContent = ok ? 'онлайн' : 'нет связи с сервером, переподключаюсь…'; }
function sub(t) { subs.add(t); net().connected && client.subscribe(t); }
function unsub(t) { subs.delete(t); client && client.connected && client.unsubscribe(t); }
function pub(t, m, opts) { net(); if (client.connected) client.publish(t, JSON.stringify(m), opts || {}); }
function publishProfile() {
  if (!me.name || !client || !client.connected) return;
  pub(`${NS}/players/${me.id}`, { id: me.id, name: me.name, points: me.points, wins: me.wins, losses: me.losses, best: me.best, ts: Date.now() }, { retain: true, qos: 1 });
}
handlers.push((t, m) => { if (t.startsWith(`${NS}/players/`)) onPlayer(m); });
handlers.push((t, m) => { if (t === `${NS}/lobby`) onLobby(m); });
handlers.push((t, m) => { if (room && t === `${NS}/room/${room.code}`) onRoom(m); });

// ---------- рейтинг ----------
const players = new Map();
function onPlayer(m) {
  if (typeof m.id !== 'string' || typeof m.name !== 'string') return;
  const num = v => Math.max(0, Math.min(1e6, Math.floor(+v) || 0));
  players.set(m.id, { id: m.id, name: m.name.slice(0, 18), points: num(m.points), wins: num(m.wins), best: num(m.best) });
  if ($('rank').classList.contains('on')) renderRank();
}
function renderRank() {
  const list = [...players.values()].sort((a, b) => b.points - a.points).slice(0, 100);
  $('rankInfo').textContent = list.length ? `Игроков: ${players.size}` : 'Пока пусто. Сыграй бой и будь первым!';
  const ol = $('lb'); ol.textContent = '';
  list.forEach((p, i) => {
    const li = document.createElement('li'); if (p.id === me.id) li.className = 'me';
    const n = document.createElement('span'); n.className = 'n'; n.textContent = i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1;
    const w = document.createElement('span'); w.className = 'who'; w.textContent = p.name;
    const s = document.createElement('span'); s.className = 'mute'; s.textContent = `${p.wins} поб · рек ${p.best}`;
    const pt = document.createElement('span'); pt.className = 'p'; pt.textContent = p.points;
    li.append(n, w, s, pt); ol.append(li);
  });
}
$('bRank').onclick = () => { show('rank'); renderRank(); sub(`${NS}/players/+`); };

// ---------- поиск соперника ----------
let seekTimer = null, seeking = false;
$('bFind').onclick = () => {
  seeking = true; show('seek'); $('seekInfo').textContent = '';
  sub(`${NS}/lobby`);
  const ping = () => pub(`${NS}/lobby`, { t: 'seek', id: me.id, name: me.name, ts: Date.now() });
  ping(); seekTimer = setInterval(ping, 2000);
};
function stopSeek() { seeking = false; clearInterval(seekTimer); unsub(`${NS}/lobby`); }
function onLobby(m) {
  if (!seeking || m.id === me.id || typeof m.id !== 'string') return;
  if (m.t === 'seek' && Date.now() - (+m.ts || 0) < 15000 && me.id < m.id) {
    const code = String(Math.floor(10000 + Math.random() * 90000));
    pub(`${NS}/lobby`, { t: 'match', id: me.id, to: m.id, code });
    stopSeek(); enterRoom(code, true);
  } else if (m.t === 'match' && m.to === me.id && /^\d{5}$/.test(m.code)) {
    stopSeek(); enterRoom(m.code, false);
  }
}

// ---------- комната по коду ----------
$('bCode').onclick = () => show('codeScr');
$('bMake').onclick = () => enterRoom(String(Math.floor(10000 + Math.random() * 90000)), true);
$('joinForm').onsubmit = e => { e.preventDefault(); const c = $('codeIn').value.trim(); if (/^\d{5}$/.test(c)) enterRoom(c, false); };

// ---------- бой ----------
let room = null, helloTimer = null;
const rpub = m => room && pub(`${NS}/room/${room.code}`, { ...m, id: me.id });

function enterRoom(code, fromRandom) {
  room = { code, opp: null, meReady: false, oppReady: false, phase: 'lobby', myFinal: null, oppFinal: null, random: fromRandom };
  sub(`${NS}/room/${code}`);
  const hello = () => rpub({ t: 'hello', name: me.name, pts: me.points });
  hello(); clearInterval(helloTimer); helloTimer = setInterval(() => { if (!room.opp) hello(); }, 2000);
  openArena('duel');
  if (fromRandom) setTimeout(() => { if (room && room.code === code && !room.opp) { leaveRoom(); $('bFind').onclick(); } }, 10000);
}
function leaveRoom() {
  if (!room) return;
  rpub({ t: 'bye' }); unsub(`${NS}/room/${room.code}`); clearInterval(helloTimer); clearInterval(roundTimer);
  room = null;
}
function onRoom(m) {
  if (m.id === me.id || typeof m.id !== 'string') return;
  if (room.opp && room.opp.id !== m.id) return; // третий лишний
  if (m.t === 'hello') {
    const fresh = !room.opp;
    room.opp = { id: m.id, name: String(m.name || 'Соперник').slice(0, 18), pts: Math.floor(+m.pts) || 0 };
    if (fresh) { rpub({ t: 'hello', name: me.name, pts: me.points }); if (room.meReady) rpub({ t: 'ready' }); }
    updateArenaUI();
  } else if (m.t === 'ready') {
    if (room.phase === 'lobby') { room.oppReady = true; updateArenaUI(); maybeStart(); } else room.nextReady = true;
  } else if (m.t === 'start' && room.phase === 'lobby') {
    startRound();
  } else if (m.t === 'score') {
    room.oppCount = Math.floor(+m.c) || 0; $('oppC').textContent = room.oppCount;
  } else if (m.t === 'final') {
    room.oppFinal = { c: Math.floor(+m.c) || 0 }; room.oppCount = room.oppFinal.c; $('oppC').textContent = room.oppCount;
    if (room.myFinal) finish();
  } else if (m.t === 'bye') {
    if (room.phase === 'go' || room.phase === 'prep') { room.oppLeft = true; }
    else { room.opp = null; room.oppReady = false; updateArenaUI(); say('Соперник вышел'); }
  }
}
function maybeStart() {
  if (!room || room.phase !== 'lobby' || !room.meReady || !room.oppReady || !room.opp) return;
  if (me.id < room.opp.id) { rpub({ t: 'start' }); startRound(); }
}
$('bReady').onclick = () => {
  if (mode === 'train') { training = !training; if (training) { T.count = 0; T.phase = 'wait'; setCount(0); } updateArenaUI(); return; }
  if (!room || room.phase !== 'lobby') return;
  room.meReady = true; rpub({ t: 'ready' }); updateArenaUI(); maybeStart();
};

let roundTimer = null;
function startRound() {
  room.phase = 'prep'; room.oppCount = 0; T.count = 0; T.phase = 'wait'; setCount(0); $('oppC').textContent = 0;
  const t0 = Date.now(); let lastSec = -1;
  clearInterval(roundTimer);
  roundTimer = setInterval(() => {
    if (!room) return clearInterval(roundTimer);
    const s = (Date.now() - t0) / 1000;
    if (s < PREP) {
      const left = Math.ceil(PREP - s);
      if (left !== lastSec) { lastSec = left; big(left <= 3 ? String(left) : `К турнику! ${left}`, left <= 3); if (left <= 3) say(['', 'Один', 'Два', 'Три'][left]); else if (left === PREP) say('Иди к турнику и повисни'); }
      $('timer').textContent = '';
    } else if (s < PREP + ROUND) {
      if (room.phase !== 'go') { room.phase = 'go'; big('ПОГНАЛИ!', false); say('Погнали!'); setTimeout(() => big(''), 900); }
      const left = Math.ceil(PREP + ROUND - s);
      $('timer').textContent = `0:${String(left).padStart(2, '0')}`;
      if (left <= 5 && left !== lastSec) { lastSec = left; tick(); }
    } else {
      clearInterval(roundTimer); room.phase = 'end'; $('timer').textContent = '0:00';
      big('СТОП!', false); say('Стоп!');
      room.myFinal = { c: T.count };
      rpub({ t: 'final', c: T.count });
      setTimeout(() => { if (room && !room.oppFinal) finish(); }, 15000);
      if (room.oppFinal) finish();
    }
  }, 100);
  updateArenaUI();
}

function finish() {
  if (!room || room.done) return; room.done = true;
  const my = room.myFinal.c, opp = room.oppFinal ? room.oppFinal.c : null;
  let title, cls, gain;
  if (opp == null) { title = 'Соперник пропал'; cls = ''; gain = my * PTS.perRep; }
  else if (my > opp) { title = 'ПОБЕДА!'; cls = 'win'; gain = PTS.win + my * PTS.perRep; me.wins++; }
  else if (my < opp) { title = 'Поражение'; cls = 'lose'; gain = PTS.loss + my * PTS.perRep; me.losses++; }
  else { title = 'Ничья'; cls = ''; gain = PTS.draw + my * PTS.perRep; me.draws++; }
  me.points += gain; me.total += my; me.best = Math.max(me.best, my); save(); publishProfile();
  $('rTitle').textContent = title; $('rTitle').className = 'big ' + cls;
  $('rMe').textContent = my; $('rOpp').textContent = opp == null ? '?' : opp;
  $('rMeN').textContent = me.name; $('rOppN').textContent = room.opp ? room.opp.name : 'Соперник';
  $('rPts').textContent = `+${gain} ${plural(gain, 'очко', 'очка', 'очков')}`;
  $('rNote').textContent = cls === 'win' ? 'Попа соперника посрамлена 🍑' : cls === 'lose' ? 'Качай спину и бери реванш!' : '';
  say(title);
  setTimeout(() => { stopCamera(); show('result'); }, 1200);
}
$('bAgain').onclick = () => {
  if (!room) return goHome();
  Object.assign(room, { meReady: false, oppReady: !!room.nextReady, nextReady: false, phase: 'lobby', myFinal: null, oppFinal: null, done: false, oppLeft: false });
  openArena('duel');
};

// ---------- камера и распознавание ----------
const video = $('video'), cv = $('cv'), ctx = cv.getContext('2d');
const off = document.createElement('canvas'), octx = off.getContext('2d', { willReadFrequently: true });
let landmarker = null, stream = null, facing = 'user', mode = 'train', training = false, raf = 0, frame = 0;
const T = { count: 0, phase: 'wait', bar: null, lockDy: null, hits: [], lastSeen: 0, body: false };

async function loadModel() {
  if (landmarker) return landmarker;
  big('Загружаю ИИ…', false);
  const files = await FilesetResolver.forVisionTasks('./lib/wasm');
  const opts = d => ({ baseOptions: { modelAssetPath: './lib/pose_landmarker_lite.task', delegate: d }, runningMode: 'VIDEO', numPoses: 1 });
  try { landmarker = await PoseLandmarker.createFromOptions(files, opts('GPU')); }
  catch { landmarker = await PoseLandmarker.createFromOptions(files, opts('CPU')); }
  return landmarker;
}
async function startCamera() {
  stopCamera();
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } });
  video.srcObject = stream; await video.play();
  const m = facing === 'user'; video.classList.toggle('mir', m); cv.classList.toggle('mir', m);
  try { wake = await navigator.wakeLock?.request('screen'); } catch {}
}
let wake = null;
function stopCamera() {
  cancelAnimationFrame(raf); raf = 0;
  if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
  try { wake?.release(); } catch {} wake = null;
}
async function openArena(m) {
  mode = m; training = false; T.count = 0; T.phase = 'wait'; T.lockDy = null; T.bar = null; T.hits = [];
  setCount(0); $('timer').textContent = ''; big('');
  $('meNm').textContent = me.name || 'Ты';
  show('arena'); updateArenaUI();
  try {
    await loadModel(); await startCamera(); big('');
    loop();
  } catch (e) {
    console.error(e);
    big(location.protocol !== 'https:' && location.hostname !== 'localhost' ? 'Нужна https-ссылка для камеры' : 'Нет доступа к камере 😕 Разреши камеру в настройках браузера', false);
  }
}
$('bTrain').onclick = () => openArena('train');
$('bExit').onclick = goHome;
$('bFlip').onclick = async () => { facing = facing === 'user' ? 'environment' : 'user'; try { await startCamera(); loop(); } catch {} };
let sound = true;
$('bSnd').onclick = () => { sound = !sound; $('bSnd').textContent = sound ? '🔊' : '🔇'; };

function updateArenaUI() {
  const duel = mode === 'duel';
  $('oppBox').style.visibility = duel ? 'visible' : 'hidden';
  $('cRoom').hidden = !duel;
  const b = $('bReady');
  if (!duel) { b.textContent = training ? '⏹ Стоп' : '▶ Старт'; b.disabled = false; return; }
  if (!room) return;
  $('cRoom').textContent = `Комната ${room.code}`;
  $('oppNm').textContent = room.opp ? room.opp.name : 'ждём…';
  if (room.phase === 'lobby') {
    $('oppC').textContent = room.opp ? (room.oppReady ? '✅' : '…') : '–';
    b.disabled = room.meReady || !room.opp;
    b.textContent = !room.opp ? (room.random ? 'Соединяю…' : `Код для друга: ${room.code}`) : room.meReady ? 'Ждём соперника…' : 'Готов';
    big(room.opp ? '' : (room.random ? '' : `Код: ${room.code}`), false);
  } else { b.disabled = true; b.textContent = 'Бой идёт'; }
}

function grabGray() {
  const W = 480, H = Math.round(480 * video.videoHeight / video.videoWidth);
  if (off.width !== W || off.height !== H) { off.width = W; off.height = H; }
  octx.drawImage(video, 0, 0, W, H);
  const d = octx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
  return { g, W, H };
}
const vis = p => p && (p.visibility ?? 1) > 0.45;
function angle(a, b, c) {
  const x = Math.atan2(a.y - b.y, a.x - b.x) - Math.atan2(c.y - b.y, c.x - b.x);
  let d = Math.abs(x * 180 / Math.PI); return d > 180 ? 360 - d : d;
}

let lastT = -1;
function loop() {
  cancelAnimationFrame(raf);
  const step = () => {
    raf = requestAnimationFrame(step);
    if (!stream || video.readyState < 2 || video.currentTime === lastT) return;
    lastT = video.currentTime; frame++;
    if (cv.width !== video.videoWidth) { cv.width = video.videoWidth; cv.height = video.videoHeight; }
    const res = landmarker.detectForVideo(video, performance.now());
    ctx.clearRect(0, 0, cv.width, cv.height);
    const lm = res.landmarks && res.landmarks[0];
    if (!lm) { T.body = false; chips(); return; }
    const du = new DrawingUtils(ctx);
    du.drawConnectors(lm, PoseLandmarker.POSE_CONNECTIONS, { color: '#ffb48a', lineWidth: 4 });
    du.drawLandmarks(lm, { color: '#fff', radius: 3 });
    analyse(lm);
    if (T.bar) {
      const ok = barOk();
      ctx.strokeStyle = ok ? '#46d68c' : '#ffd84d'; ctx.lineWidth = 8; ctx.setLineDash(ok ? [] : [18, 12]);
      ctx.beginPath(); ctx.moveTo(T.bar.x1 * cv.width, T.bar.y1 * cv.height); ctx.lineTo(T.bar.x2 * cv.width, T.bar.y2 * cv.height); ctx.stroke(); ctx.setLineDash([]);
    }
    chips();
  };
  step();
}
const barOk = () => T.bar && performance.now() - T.lastSeen < 2500;

function analyse(lm) {
  const need = [0, 9, 10, 11, 12, 13, 14, 15, 16];
  T.body = need.every(i => vis(lm[i]));
  if (!T.body) return;
  const shY = (lm[11].y + lm[12].y) / 2, wrY = (lm[15].y + lm[16].y) / 2;
  T.hanging = wrY < shY - 0.04;

  // турник: проверяем каждые 3 кадра, пока висишь на руках
  if (T.hanging && frame % 3 === 0) {
    const { g, W, H } = grabGray();
    const r = detectBar(g, W, H, lm, T.lockDy);
    const hit = !!(r && r.found);
    if (T.lockDy == null) {
      T.hits.push(hit ? r.dy : null); if (T.hits.length > 7) T.hits.shift();
      const good = T.hits.filter(v => v != null);
      if (good.length >= 5) { T.lockDy = good.sort((a, b) => a - b)[2]; T.bar = r.line; T.lastSeen = performance.now(); say('Турник найден'); }
      else if (hit) T.bar = r.line;
    } else if (hit) { T.bar = r.line; T.lastSeen = performance.now(); }
    else if (performance.now() - T.lastSeen > 6000) { T.lockDy = null; T.hits = []; } // потеряли надолго: ищем заново
  }
  if (T.lockDy == null || !T.bar) return;

  const mouthX = (lm[9].x + lm[10].x) / 2, mouthY = (lm[9].y + lm[10].y) / 2;
  const barMouth = barYAt(T.bar, mouthX);
  const barWr = barYAt(T.bar, (lm[15].x + lm[16].x) / 2);
  const onBar = T.hanging && Math.abs(wrY - barWr) < 0.08;
  const elbow = (angle(lm[11], lm[13], lm[15]) + angle(lm[12], lm[14], lm[16])) / 2;
  const up = mouthY < barMouth;
  const down = elbow > 145 && lm[0].y > barMouth + 0.05;
  T.onBar = onBar;

  const counting = mode === 'train' ? training : (room && room.phase === 'go');
  if (!onBar) { if (T.phase === 'up') T.phase = 'wait'; return; }
  if (down) T.phase = 'down';
  else if (up && T.phase === 'down') {
    T.phase = 'up';
    if (counting && barOk()) rep();
  }
}

function rep() {
  T.count++; setCount(T.count);
  if (mode === 'duel') rpub({ t: 'score', c: T.count });
  if (mode === 'train' && T.count > me.best) { me.best = T.count; save(); publishProfile(); }
  peach(); if (sound) { say(String(T.count)); } navigator.vibrate?.(60);
}
function setCount(c) { $('meC').textContent = c; }
function chips() {
  const b = $('cBar'), body = $('cBody');
  if (barOk()) { b.className = 'chip ok'; b.textContent = '✅ турник найден'; }
  else if (T.lockDy != null) { b.className = 'chip bad'; b.textContent = T.hanging ? '⚠️ турник потерян' : '🔎 повисни на турнике'; }
  else { b.className = 'chip bad'; b.textContent = T.hanging ? '🔎 ищу турник…' : '🔎 повисни на турнике'; }
  body.className = 'chip ' + (T.body ? 'ok' : 'bad');
  body.textContent = !T.body ? '🧍 не вижу голову и руки' : T.onBar ? '💪 на турнике' : '🧍 вижу тебя';
}

function plural(n, a, b, c) { const m = n % 100, d = n % 10; return m > 10 && m < 20 ? c : d === 1 ? a : d >= 2 && d <= 4 ? b : c; }
// ---------- эффекты ----------
const phrases = ['+1!', 'Попа! 🔥', 'Ещё!', 'Красава!', 'Мощь!', 'Попа одобряет', 'Зверь!'];
let pt = 0;
function peach() {
  $('peachT').textContent = phrases[Math.floor(Math.random() * phrases.length)];
  const p = $('peach'); p.classList.add('show'); clearTimeout(pt); pt = setTimeout(() => p.classList.remove('show'), 700);
}
function big(t, huge) { const m = $('msg'); m.textContent = t; m.classList.toggle('huge', !!huge); }
function say(t) {
  if (!sound || !t || !window.speechSynthesis) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'ru-RU'; u.rate = 1.15; speechSynthesis.speak(u); } catch {}
}
let ac = null;
function tick() {
  if (!sound) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.15, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.15);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.15);
  } catch {}
}

// ---------- старт ----------
renderProfile(); net();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__pr = { me, T, get room() { return room; } }; // для отладки
}
