import { PoseLandmarker, FilesetResolver, DrawingUtils } from './lib/vision_bundle.mjs';
import { detectBar, barYAt } from './bar.js';
import { RepJudge } from './judge.js';
import { STATS, MAX_LVL, statCost, SLOTS, upgradeProfile, cleanSkin, heroLevel, battleCoins, heroSVG } from './hero.js';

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
upgradeProfile(me);
const save = () => { try { localStorage.setItem(LS, JSON.stringify(me)); } catch {} };
const tier = p => p >= 1500 ? 'Легенда турника' : p >= 700 ? 'Машина' : p >= 300 ? 'Боец' : p >= 100 ? 'Любитель' : 'Новичок';

function renderProfile() {
  $('nameCard').hidden = !!me.name;
  $('profile').hidden = !me.name;
  document.querySelector('.menu').hidden = !me.name;
  $('pName').textContent = me.name;
  $('pTier').textContent = tier(me.points);
  $('pPts').textContent = me.points;
  $('pHero').innerHTML = heroSVG(me.skin, 84);
  $('pLvl').textContent = heroLevel(me); $('pCoins').textContent = me.coins;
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
  pub(`${NS}/players/${me.id}`, { id: me.id, name: me.name, points: me.points, wins: me.wins, losses: me.losses, best: me.best, lvl: heroLevel(me), skin: me.skin, ts: Date.now() }, { retain: true, qos: 1 });
}
handlers.push((t, m) => { if (t.startsWith(`${NS}/players/`)) onPlayer(m); });
handlers.push((t, m) => { if (t === `${NS}/lobby`) onLobby(m); });
handlers.push((t, m) => { if (room && t === `${NS}/room/${room.code}`) onRoom(m); });

// ---------- рейтинг ----------
const players = new Map();
function onPlayer(m) {
  if (typeof m.id !== 'string' || typeof m.name !== 'string') return;
  const num = v => Math.max(0, Math.min(1e6, Math.floor(+v) || 0));
  players.set(m.id, { id: m.id, name: m.name.slice(0, 18), points: num(m.points), wins: num(m.wins), best: num(m.best), lvl: Math.min(31, num(m.lvl) || 1), skin: cleanSkin(m.skin) });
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
    const av = document.createElement('span'); av.innerHTML = heroSVG(p.skin, 30);
    const s = document.createElement('span'); s.className = 'mute'; s.textContent = `ур.${p.lvl} · ${p.wins} поб`;
    const pt = document.createElement('span'); pt.className = 'p'; pt.textContent = p.points;
    li.append(n, av, w, s, pt); ol.append(li);
  });
}
$('bRank').onclick = () => { show('rank'); renderRank(); sub(`${NS}/players/+`); };

// ---------- персонаж и магазин ----------
let shopSlot = 'w';
function renderHero() {
  $('hHero').innerHTML = heroSVG(me.skin, 120);
  $('hName').textContent = me.name; $('hLvl').textContent = heroLevel(me); $('hCoins').textContent = me.coins;
  const sl = $('statList'); sl.textContent = '';
  for (const st of STATS) {
    const l = me.stats[st.k], max = l >= MAX_LVL, cost = statCost(l + 1);
    const row = document.createElement('div'); row.className = 'stat';
    row.innerHTML = `<span class="i">${st.icon}</span><div class="t"><b></b><div class="pips">${Array.from({ length: MAX_LVL }, (_, i) => `<i class="${i < l ? 'on' : ''}"></i>`).join('')}</div><div class="mute"></div></div>`;
    row.querySelector('b').textContent = `${st.name} · ${l}/${MAX_LVL}`;
    row.querySelector('.mute').textContent = l ? st.desc(l) : `Сейчас: нет бонуса. Следующий уровень: ${st.desc(1)}`;
    const b = document.createElement('button');
    b.textContent = max ? 'Макс.' : `+1 за ${cost} 🪙`; b.disabled = max || me.coins < cost;
    b.onclick = () => { if (me.coins < cost || max) return; me.coins -= cost; me.stats[st.k]++; save(); publishProfile(); renderHero(); };
    row.append(b); sl.append(row);
  }
  const tabs = $('shopTabs'); tabs.textContent = '';
  for (const k in SLOTS) {
    const b = document.createElement('button'); b.className = k === shopSlot ? '' : 'sec'; b.textContent = SLOTS[k].title;
    b.onclick = () => { shopSlot = k; renderHero(); }; tabs.append(b);
  }
  const grid = $('shopGrid'); grid.textContent = '';
  for (const [id, name, price] of SLOTS[shopSlot].list) {
    const owned = me.owned[shopSlot].includes(id), eq = me.skin[shopSlot] === id;
    const it = document.createElement('div'); it.className = 'item' + (eq ? ' eq' : '');
    it.innerHTML = heroSVG({ ...me.skin, [shopSlot]: id }, 80);
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = name;
    const b = document.createElement('button');
    if (eq) { b.textContent = 'Надето'; b.className = 'sec'; b.disabled = true; }
    else if (owned) { b.textContent = 'Надеть'; b.className = 'sec'; }
    else { b.textContent = `${price} 🪙`; b.disabled = me.coins < price; }
    b.onclick = () => {
      if (!owned) { if (me.coins < price) return; me.coins -= price; me.owned[shopSlot].push(id); }
      me.skin[shopSlot] = id; save(); publishProfile(); renderHero();
    };
    it.append(nm, b); grid.append(it);
  }
}
$('bHero').onclick = () => { renderHero(); show('heroScr'); };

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
  const hello = () => rpub(helloMsg());
  hello(); clearInterval(helloTimer); helloTimer = setInterval(() => { if (!room.opp) hello(); }, 2000);
  openArena('duel');
  if (fromRandom) setTimeout(() => { if (room && room.code === code && !room.opp) { leaveRoom(); $('bFind').onclick(); } }, 10000);
}
const helloMsg = () => ({ t: 'hello', name: me.name, pts: me.points, lvl: heroLevel(me), skin: me.skin });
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
    room.opp = { id: m.id, name: String(m.name || 'Соперник').slice(0, 18), pts: Math.floor(+m.pts) || 0,
      lvl: Math.max(1, Math.min(31, Math.floor(+m.lvl) || 1)), skin: cleanSkin(m.skin) };
    if (fresh) { rpub(helloMsg()); if (room.meReady) rpub({ t: 'ready' }); }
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
  if (mode === 'train') { training = !training; if (training) { T.count = 0; T.fouls = 0; T.phase = 'wait'; judge.win = null; setCount(0); } updateArenaUI(); return; }
  if (!room || room.phase !== 'lobby') return;
  room.meReady = true; rpub({ t: 'ready' }); updateArenaUI(); maybeStart();
};

let roundTimer = null;
function startRound() {
  room.phase = 'prep'; room.oppCount = 0; T.count = 0; T.fouls = 0; T.phase = 'wait'; judge.win = null; setCount(0); $('oppC').textContent = 0;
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
  let title, cls, gain, res;
  if (opp == null) { title = 'Соперник пропал'; cls = ''; res = 'none'; gain = my * PTS.perRep; }
  else if (my > opp) { title = 'ПОБЕДА!'; cls = 'win'; res = 'win'; gain = PTS.win + my * PTS.perRep; me.wins++; }
  else if (my < opp) { title = 'Поражение'; cls = 'lose'; res = 'loss'; gain = PTS.loss + my * PTS.perRep; me.losses++; }
  else { title = 'Ничья'; cls = ''; res = 'draw'; gain = PTS.draw + my * PTS.perRep; me.draws++; }
  const bc = battleCoins(me, my, res, gain);
  me.coins += bc.coins;
  $('rCoins').textContent = `+${bc.coins} 🪙` + (bc.crit ? ' ✨ Магия: x2!' : '');
  $('rHeroMe').innerHTML = heroSVG(me.skin, 70); $('rLvlMe').textContent = heroLevel(me);
  $('rHeroOpp').innerHTML = heroSVG(room.opp?.skin, 70); $('rLvlOpp').textContent = room.opp?.lvl || '?';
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
const T = { count: 0, phase: 'wait', bar: null, ref: null, hits: [], lastSeen: 0, yAt: 0, locked: false, src: '', body: false, armMax: 0 };

// ---------- ИИ-детектор турника (модель YOLO, отдельный поток) ----------
const Y = { worker: null, ready: false, busy: false, sent: 0, at: 0, boxes: [] };
function startYolo() {
  if (Y.worker) return;
  try {
    Y.worker = new Worker('./bar-worker.js', { type: 'module' });
    Y.worker.onmessage = e => {
      const m = e.data;
      if (m.t === 'ready') Y.ready = true;
      else if (m.t === 'boxes') { Y.boxes = m.boxes; Y.at = performance.now(); Y.busy = false; Y.ms = m.ms; }
      else if (m.t === 'error') { console.warn('YOLO', m.msg); Y.worker = null; }
    };
    Y.worker.onerror = e => { console.warn('YOLO worker', e.message); Y.worker = null; Y.ready = false; };
    Y.worker.postMessage({ t: 'init', url: new URL('./lib/bar_yolo.onnx', location.href).href });
  } catch (e) { console.warn('YOLO off', e); Y.worker = null; }
}
function yoloFrame() {
  const now = performance.now();
  if (!Y.ready || !Y.worker || Y.busy || now - Y.sent < (T.hanging ? 300 : 600)) return;
  Y.busy = true; Y.sent = now;
  createImageBitmap(video).then(bmp => Y.worker.postMessage({ t: 'frame', bmp }, [bmp])).catch(() => { Y.busy = false; });
}
const seg = (lm, i, j) => Math.hypot(lm[i].x - lm[j].x, lm[i].y - lm[j].y);
// точка хвата: костяшки (мизинец + указательный) — по ИИ турника перекладина проходит именно там
function handPt(lm, r) {
  const p = lm[r ? 18 : 17], i = lm[r ? 20 : 19];
  return { x: (p.x + i.x) / 2, y: (p.y + i.y) / 2 };
}
// палка от одной руки до другой (чуть длиннее хвата)
function handsLine(lm) {
  let a = handPt(lm, 0), b = handPt(lm, 1); if (a.x > b.x) [a, b] = [b, a];
  const dx = b.x - a.x, dy = b.y - a.y, e = 0.2;
  return { x1: a.x - dx * e, y1: a.y - dy * e, x2: b.x + dx * e, y2: b.y + dy * e };
}
// обе кисти внутри рамок турника, которые видит ИИ (рамка наклонного турника — тоже подходит)
function yoloMatch(lm) {
  if (!Y.boxes.length || performance.now() - Y.at > 1500) return null;
  const hands = [handPt(lm, 0), handPt(lm, 1)];
  const inBox = (p, b) => { const m = Math.max(0.03, (b.y2 - b.y1) * 0.3); return p.x > b.x1 - 0.03 && p.x < b.x2 + 0.03 && p.y > b.y1 - m && p.y < b.y2 + m; };
  if (hands.every(p => Y.boxes.some(b => inBox(p, b)))) return Y.boxes.find(b => inBox(hands[0], b));
  return null;
}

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
  mode = m; training = false; T.count = 0; T.phase = 'wait'; T.ref = null; T.bar = null; T.hits = []; T.locked = false; T.lastSeen = 0; T.yAt = 0; T.armMax = 0; T.arms = [];
  setCount(0); $('timer').textContent = ''; big('');
  $('meNm').textContent = me.name || 'Ты';
  show('arena'); updateArenaUI();
  try {
    await loadModel(); startYolo(); await startCamera(); big('');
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
  $('oppNm').textContent = room.opp ? `${room.opp.name} · ур.${room.opp.lvl}` : 'ждём…';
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
    yoloFrame(); drawYolo();
    const lm = res.landmarks && res.landmarks[0];
    if (!lm) { T.body = false; chips(); return; }
    const du = new DrawingUtils(ctx);
    du.drawConnectors(lm, PoseLandmarker.POSE_CONNECTIONS, { color: '#ffb48a', lineWidth: 4 });
    du.drawLandmarks(lm, { color: '#fff', radius: 3 });
    analyse(lm);
    if (T.bar) {
      const ok = barOk();
      ctx.strokeStyle = ok ? '#46d68c' : '#ffd84d'; ctx.lineWidth = 10; ctx.lineCap = 'round'; ctx.setLineDash(ok ? [] : [18, 12]);
      ctx.beginPath(); ctx.moveTo(T.bar.x1 * cv.width, T.bar.y1 * cv.height); ctx.lineTo(T.bar.x2 * cv.width, T.bar.y2 * cv.height); ctx.stroke(); ctx.setLineDash([]);
    }
    chips();
  };
  step();
}
// рамки турников, которые видит ИИ (видно ещё до того, как повиснешь)
function drawYolo() {
  if (!Y.boxes.length || performance.now() - Y.at > 1500) return;
  ctx.lineWidth = 3; ctx.strokeStyle = '#46d68caa'; ctx.setLineDash([10, 8]);
  for (const b of Y.boxes) ctx.strokeRect(b.x1 * cv.width, b.y1 * cv.height, (b.x2 - b.x1) * cv.width, (b.y2 - b.y1) * cv.height);
  ctx.setLineDash([]);
}
const barOk = () => T.locked && T.bar && performance.now() - T.lastSeen < 3500;

function analyse(lm) {
  const need = [0, 9, 10, 11, 12, 13, 14, 15, 16];
  T.legs = [25, 26, 27, 28].every(i => vis(lm[i])); T.lm = lm;
  T.body = need.every(i => vis(lm[i]));
  if (!T.body) return;
  const shY = (lm[11].y + lm[12].y) / 2, wrY = (lm[15].y + lm[16].y) / 2;
  const hipY = (lm[23].y + lm[24].y) / 2;
  const now = performance.now();
  // Перекладина всегда проходит через обе кисти — при любом ракурсе (прямо, сбоку, под углом)
  const hl = handsLine(lm), hx = (hl.x1 + hl.x2) / 2, hy = (hl.y1 + hl.y2) / 2;
  const nearRef = T.locked && T.ref && Math.abs(hy - barYAt(T.ref, hx)) < 0.07 && Math.abs(hx - (T.ref.x1 + T.ref.x2) / 2) < 0.15;
  // висит: руки над плечами, или руки на найденном турнике (в верхней точке плечи почти у рук)
  T.hanging = wrY < shY - 0.04 || (nearRef && wrY < hipY);
  if (!T.hanging && wrY > shY) judge.standing(lm); // стоит, руки опущены — уровень пола

  if (T.hanging) {
    // 1) ИИ брата видит турник там, где кисти
    if (yoloMatch(lm)) {
      T.yAt = now; T.ref = hl; T.lastSeen = now;
      if (!T.locked) { T.locked = true; T.src = 'ИИ'; say('Турник найден'); }
    } else if (!T.locked && frame % 3 === 0) {
      // 2) запасной способ: тонкая линия через кисти
      const { g, W, H } = grabGray();
      const r = detectBar(g, W, H, lm, null);
      T.hits.push(r && r.found ? 1 : 0); if (T.hits.length > 7) T.hits.shift();
      if (T.hits.reduce((x, y) => x + y, 0) >= 5) { T.locked = true; T.src = 'линия'; T.ref = hl; T.lastSeen = now; say('Турник найден'); }
    }
  }
  const onBar = T.locked && T.hanging && (nearRef || now - T.yAt < 1500);
  if (onBar) { T.lastSeen = now; T.bar = hl; }
  if (T.locked && now - T.lastSeen > 12000) { T.locked = false; T.hits = []; } // долго нет на турнике: ищем заново
  if (!T.locked || !T.bar) { T.onBar = false; return; }

  const mouthX = (lm[9].x + lm[10].x) / 2, mouthY = (lm[9].y + lm[10].y) / 2;
  const barMouth = barYAt(T.bar, mouthX);
  // руки прямые? Сбоку согнутая рука может казаться прямой — поэтому ещё сравниваем её видимую длину с максимальной
  const armLen = (seg(lm, 11, 13) + seg(lm, 13, 15) + seg(lm, 12, 14) + seg(lm, 14, 16)) / 2;
  // «полная длина руки» — 90-й процентиль за последние ~3 секунды на турнике (единичные ошибки не мешают)
  T.arms = T.arms || []; T.arms.push(armLen); if (T.arms.length > 90) T.arms.shift();
  T.armMax = [...T.arms].sort((x, y) => x - y)[Math.floor(T.arms.length * 0.9)];
  const elbow = (angle(lm[11], lm[13], lm[15]) + angle(lm[12], lm[14], lm[16])) / 2;
  const straight = elbow > 140 && armLen > 0.8 * T.armMax;
  const up = mouthY < barMouth;
  const down = straight && lm[0].y > barMouth + 0.3 * T.armMax; // голова заметно ниже турника (в длинах руки — не зависит от ракурса и расстояния)
  T.onBar = onBar; T.dbg = { mouthY, barMouth, elbow, up, down };

  const counting = mode === 'train' ? training : (room && room.phase === 'go');
  if (!onBar) { T.phase = 'wait'; judge.win = null; return; }
  if (down) { T.phase = 'down'; judge.bottom(lm); }
  else if (T.phase === 'down') {
    judge.frame(lm);
    if (up) {
      T.phase = 'up';
      const bad = judge.verdict(); judge.begin();
      if (counting && barOk()) bad ? foul(bad) : rep();
    }
  }
}
const judge = new RepJudge();

function foul(reason) {
  T.fouls = (T.fouls || 0) + 1;
  big(`❌ Не засчитано: ${reason}`, false); clearTimeout(foul.t); foul.t = setTimeout(() => big(''), 1500);
  if (mode === 'duel') rpub({ t: 'foul' });
  say('Не засчитано'); navigator.vibrate?.([40, 60, 40]);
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
  if (barOk()) { b.className = 'chip ok'; b.textContent = T.src === 'ИИ' ? '✅ ИИ видит турник' : '✅ турник найден'; }
  else if (T.locked) { b.className = 'chip bad'; b.textContent = T.hanging ? '⚠️ турник потерян' : '🔎 повисни на турнике'; }
  else {
    const seen = Y.boxes.length && performance.now() - Y.at < 1500;
    b.className = 'chip ' + (seen ? 'ok' : 'bad');
    b.textContent = seen ? (T.hanging ? '🔎 проверяю хват…' : '👀 ИИ видит турник — повисни') : (T.hanging ? '🔎 ищу турник…' : '🔎 наведи камеру на турник');
  }
  body.className = 'chip ' + (T.body ? 'ok' : 'bad');
  body.textContent = !T.body ? '🧍 не вижу голову и руки' : !T.legs ? '🦵 ноги не в кадре' : T.onBar ? '💪 на турнике' : '🧍 вижу тебя';
  if (!T.legs && T.body) body.className = 'chip bad';
  const f = $('cFoul'); f.hidden = !T.fouls; f.textContent = `❌ не засчитано: ${T.fouls || 0}`;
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
window.__pr = { me, T, Y, judge, get room() { return room; } }; // для отладки
}
