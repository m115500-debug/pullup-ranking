// Персонаж: характеристики, предметы, награды и рисунок.

export const STATS = [
  { k: 'str', name: 'Сила', icon: '💪', desc: l => `+${l} ${l === 1 ? 'монета' : 'монет'} за каждое подтягивание в бою` },
  { k: 'agi', name: 'Ловкость', icon: '⚡', desc: l => `+${l * 5} монет за каждую победу` },
  { k: 'mag', name: 'Магия', icon: '✨', desc: l => `${l * 5}% шанс удвоить награду за бой` },
];
export const MAX_LVL = 10;
export const statCost = n => 30 * n + 20 * n * n; // цена n-го уровня

export const SLOTS = {
  w: { title: 'Оружие', list: [['none', 'Без оружия', 0], ['sword', 'Меч', 150], ['axe', 'Топор', 300], ['nunchaku', 'Нунчаки', 400], ['katana', 'Катана', 800], ['staff', 'Магический посох', 1500]] },
  f: { title: 'Обувь', list: [['bare', 'Босиком', 0], ['sandals', 'Сандали', 100], ['sneakers', 'Кроссы', 250], ['boots', 'Сапоги', 400], ['gold', 'Золотые кроссы', 1200]] },
  h: { title: 'Голова', list: [['none', 'Ничего', 0], ['cap', 'Кепка', 120], ['helmet', 'Шлем', 350], ['viking', 'Рогатый шлем', 600], ['crown', 'Корона', 2000]] },
  c: { title: 'Форма', list: [['orange', 'Оранжевая', 0], ['blue', 'Синяя', 150], ['green', 'Зелёная', 150], ['black', 'Чёрная', 300], ['gold', 'Золотая', 1500]] },
};
export const DEFAULT_SKIN = { w: 'none', f: 'bare', h: 'none', c: 'orange' };

// Профиль старой версии → новой
export function upgradeProfile(me) {
  if (me.coins == null) me.coins = me.points || 0;
  // старый предмет переименован
  if (me.owned?.w?.includes('peach')) me.owned.w = me.owned.w.map(x => x === 'peach' ? 'staff' : x);
  if (me.skin?.w === 'peach') me.skin.w = 'staff';
  me.stats = Object.assign({ str: 0, agi: 0, mag: 0 }, me.stats);
  me.skin = cleanSkin(me.skin);
  me.owned = me.owned || {};
  for (const s in SLOTS) { me.owned[s] = me.owned[s] || [SLOTS[s].list[0][0]]; if (!me.owned[s].includes(me.skin[s])) me.skin[s] = SLOTS[s].list[0][0]; }
  return me;
}
// Скин от другого игрока: только известные предметы
export function cleanSkin(s) {
  const out = { ...DEFAULT_SKIN };
  if (s && typeof s === 'object') for (const k in SLOTS) if (SLOTS[k].list.some(i => i[0] === s[k])) out[k] = s[k];
  return out;
}
export const heroLevel = me => 1 + STATS.reduce((a, s) => a + (me.stats?.[s.k] || 0), 0);

// Награда монетами за бой
export function battleCoins(me, reps, result, base) {
  let coins = base + me.stats.str * reps + (result === 'win' ? me.stats.agi * 5 : 0);
  const crit = result !== 'none' && Math.random() < me.stats.mag * 0.05;
  if (crit) coins *= 2;
  return { coins, crit };
}

// ---------- рисунок: персонаж висит на турнике ----------
const COL = { orange: '#ff7a45', blue: '#3d7bff', green: '#2fbf71', black: '#2b2b30', gold: '#f5c542' };
const SKIN = '#ffcf9e', PANTS = '#3a2f2a';

function weapon(w) {
  switch (w) {
    case 'sword': return `<g transform="rotate(-38 60 92)"><rect x="57" y="40" width="6" height="62" rx="2" fill="#d9e2ec"/><path d="M57 40 L60 32 L63 40Z" fill="#d9e2ec"/><rect x="50" y="100" width="20" height="5" rx="2" fill="#8a6a3c"/><rect x="57" y="104" width="6" height="14" rx="2" fill="#5c4326"/></g>`;
    case 'axe': return `<g transform="rotate(-35 60 92)"><rect x="58" y="44" width="5" height="76" rx="2" fill="#7a5530"/><path d="M63 46 q22 4 18 26 q-10 -6 -18 -6z" fill="#c7d0d9"/></g>`;
    case 'nunchaku': return `<g><rect x="80" y="96" width="6" height="22" rx="2" fill="#8a5a2b"/><path d="M83 118 q4 6 -2 10" stroke="#999" stroke-width="2" fill="none"/><rect x="74" y="126" width="6" height="22" rx="2" fill="#8a5a2b" transform="rotate(20 77 137)"/></g>`;
    case 'katana': return `<g transform="rotate(-40 60 92)"><path d="M58 28 q4 40 0 78 h4 q4 -38 0 -78z" fill="#eef3f7"/><rect x="52" y="104" width="16" height="4" rx="2" fill="#222"/><rect x="57" y="107" width="6" height="18" rx="2" fill="#b3202a"/></g>`;
    case 'staff': return `<g transform="rotate(-30 60 92)"><rect x="58" y="44" width="5" height="78" rx="2" fill="#6b4a2b"/><circle cx="60.5" cy="40" r="9" fill="#6fd3ff" stroke="#c8f1ff" stroke-width="2"/><circle cx="58" cy="37" r="2.5" fill="#fff"/></g>`;
    default: return '';
  }
}
function feet(f) {
  const pair = g => g(44) + g(70);
  switch (f) {
    case 'sandals': return pair(x => `<rect x="${x - 2}" y="143" width="14" height="4" rx="2" fill="#8a5a2b"/><path d="M${x} 143 l5 -6 l5 6" stroke="#8a5a2b" stroke-width="2.5" fill="none"/><ellipse cx="${x + 5}" cy="140" rx="5" ry="4" fill="${SKIN}"/>`);
    case 'sneakers': return pair(x => `<path d="M${x - 2} 146 v-6 q0 -5 6 -5 h3 q7 3 7 11z" fill="#f4f4f4"/><path d="M${x} 141 h10" stroke="#ff4d5e" stroke-width="2.5"/>`);
    case 'boots': return pair(x => `<path d="M${x} 126 h10 v14 q6 1 6 7 h-18z" fill="#5a3b22"/>`);
    case 'gold': return pair(x => `<path d="M${x - 2} 146 v-6 q0 -5 6 -5 h3 q7 3 7 11z" fill="#f5c542"/><path d="M${x} 141 h10" stroke="#fff6c2" stroke-width="2.5"/>`);
    default: return pair(x => `<ellipse cx="${x + 5}" cy="141" rx="6" ry="5" fill="${SKIN}"/>`);
  }
}
function head(h, c) {
  switch (h) {
    case 'cap': return `<path d="M47 36 a13 12 0 0 1 26 0z" fill="${c}"/><rect x="60" y="33" width="20" height="4" rx="2" fill="${c}"/>`;
    case 'helmet': return `<path d="M46 40 a14 15 0 0 1 28 0z" fill="#9aa5b1"/><rect x="58" y="26" width="4" height="16" fill="#7b8794"/>`;
    case 'viking': return `<path d="M46 40 a14 15 0 0 1 28 0z" fill="#9aa5b1"/><path d="M47 34 q-12 -2 -12 -16 q6 10 15 9z M73 34 q12 -2 12 -16 q-6 10 -15 9z" fill="#fff6ee"/>`;
    case 'crown': return `<path d="M47 32 l3 -14 l6 9 l4 -12 l4 12 l6 -9 l3 14z" fill="#f5c542" stroke="#c99a1e" stroke-width="1"/><circle cx="60" cy="18" r="2" fill="#ff4d5e"/>`;
    default: return '';
  }
}
export function heroSVG(skin, size = 120) {
  const s = cleanSkin(skin), c = COL[s.c];
  return `<svg viewBox="0 0 120 152" width="${size}" height="${Math.round(size * 152 / 120)}" aria-hidden="true">
  <rect x="6" y="9" width="108" height="6" rx="3" fill="#6b5a4e"/>
  <g transform="translate(60 92) scale(1.3) translate(-60 -92)">${weapon(s.w)}</g>
  <path d="M44 60 L32 14 M76 60 L88 14" stroke="${SKIN}" stroke-width="9" stroke-linecap="round"/>
  <circle cx="32" cy="13" r="5.5" fill="${SKIN}"/><circle cx="88" cy="13" r="5.5" fill="${SKIN}"/>
  <path d="M50 100 L49 138 M70 100 L75 138" stroke="${PANTS}" stroke-width="11" stroke-linecap="round"/>
  ${feet(s.f)}
  <rect x="40" y="54" width="40" height="50" rx="12" fill="${c}"/>
  <path d="M50 68 q10 6 20 0" stroke="#0003" stroke-width="2" fill="none"/>
  <circle cx="60" cy="42" r="13" fill="${SKIN}"/>
  <circle cx="55" cy="41" r="1.8" fill="#222"/><circle cx="65" cy="41" r="1.8" fill="#222"/>
  <path d="M55 47 q5 4 10 0" stroke="#222" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  ${head(s.h, c)}
</svg>`;
}
