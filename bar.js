// Поиск турника: тонкая горизонтальная (можно с наклоном) линия, проходящая через обе кисти
// и продолжающаяся за ними. Ищем "гребень" яркости — линия темнее или светлее,
// чем фон и сверху, и снизу. Обычная граница (горизонт, край стены) так не проходит,
// а просто поднятые руки без перекладины — тем более.

const THICK = [2, 3, 4, 6];

function ridge(g, W, x, y) {
  const c = g[y * W + x];
  let best = 0;
  for (const t of THICK) {
    const a = c - g[(y - t) * W + x];
    const b = c - g[(y + t) * W + x];
    if ((a > 0 && b > 0) || (a < 0 && b < 0)) {
      const v = Math.min(Math.abs(a), Math.abs(b));
      if (v > best) best = v;
    }
  }
  return best;
}

/**
 * g — яркость кадра (Float32Array W*H), lm — 33 точки позы (нормированные 0..1).
 * lockedDy — если турник уже найден, ищем только рядом с ним.
 * Возвращает {found, dy, inside, outside, line:{x1,y1,x2,y2}} (line в долях кадра) или null.
 */
export function detectBar(g, W, H, lm, lockedDy = null, TH = 12) {
  let a = lm[15], b = lm[16];
  if (a.x > b.x) [a, b] = [b, a];
  const ax = a.x * W, ay = a.y * H, bx = b.x * W, by = b.y * H;
  const grip = bx - ax;
  if (grip < 0.06 * W) return null;
  const slope = (by - ay) / grip;
  if (Math.abs(slope) > 0.35) return null; // слишком кривой хват

  const fingers = [17, 18, 19, 20, 21, 22].map(i => lm[i].y * H);
  const wristMid = (ay + by) / 2;
  const top = Math.min(...fingers) - wristMid;
  let dyMin, dyMax;
  if (lockedDy == null) { dyMin = Math.floor(Math.min(top, 0) - 0.05 * H); dyMax = Math.ceil(0.03 * H); }
  else { dyMin = Math.floor(lockedDy - 0.03 * H); dyMax = Math.ceil(lockedDy + 0.03 * H); }

  const ext = 0.6 * grip, handZone = 0.12 * grip;
  const x0 = Math.max(0, Math.floor(ax - ext)), x1 = Math.min(W - 1, Math.ceil(bx + ext));
  const step = Math.max(1, Math.round(W / 320));
  let best = null;

  for (let dy = dyMin; dy <= dyMax; dy++) {
    let inN = 0, inH = 0, lN = 0, lH = 0, rN = 0, rH = 0;
    for (let x = x0; x <= x1; x += step) {
      if (Math.abs(x - ax) < handZone || Math.abs(x - bx) < handZone) continue;
      const yc = Math.round(ay + slope * (x - ax) + dy);
      let v = 0;
      for (let k = -1; k <= 1; k++) {
        const y = yc + k;
        if (y < 7 || y > H - 8) continue;
        const r = ridge(g, W, x, y);
        if (r > v) v = r;
      }
      const hit = v > TH ? 1 : 0;
      if (x < ax) { lN++; lH += hit; } else if (x > bx) { rN++; rH += hit; } else { inN++; inH += hit; }
    }
    if (inN < 5) continue;
    const inside = inH / inN;
    const sides = [];
    if (lN >= 5) sides.push(lH / lN);
    if (rN >= 5) sides.push(rH / rN);
    const outside = sides.length ? sides.reduce((s, v) => s + v, 0) / sides.length : 0;
    const score = inside * 0.6 + outside * 0.4;
    if (!best || score > best.score) best = { score, dy, inside, outside, sides: sides.length };
  }
  if (!best) return null;
  const found = best.inside >= 0.55 && best.sides >= 1 && best.outside >= 0.45;
  const lx1 = Math.max(0, ax - ext), lx2 = Math.min(W - 1, bx + ext);
  return {
    found, dy: best.dy, inside: best.inside, outside: best.outside,
    line: {
      x1: lx1 / W, y1: (ay + slope * (lx1 - ax) + best.dy) / H,
      x2: lx2 / W, y2: (ay + slope * (lx2 - ax) + best.dy) / H,
    },
  };
}

// Высота турника (в долях кадра) в точке x
export function barYAt(line, x) {
  if (Math.abs(line.x2 - line.x1) < 0.02) return (line.y1 + line.y2) / 2; // снимают почти сбоку: руки одна за другой
  const t = (x - line.x1) / ((line.x2 - line.x1) || 1e-6);
  return line.y1 + (line.y2 - line.y1) * t;
}
