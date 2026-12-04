// Судья повтора: смотрит на ноги за весь цикл «вниз → вверх».
// Не засчитываем, если:
//  • тело поднялось, а руки ещё прямые — подняли ноги (прыжок, толчок от земли);
//  • уже наполовину подтянулся, а ноги стоят на земле;
//  • колени резко разогнулись (толчок ногами / кипинг);
//  • таз сильно раскачивался (махи телом);
//  • ног не видно большую часть повтора (нельзя проверить).

const KNEE_EXT = 40;      // градусов: на сколько колени разогнулись после сгиба
const SWING = 0.7;        // размах таза по горизонтали в долях длины корпуса
const GROUND = 0.015;     // насколько близко к полу (в долях кадра) считается «на земле»

const okp = p => p && (p.visibility ?? 1) > 0.45;
function ang(a, b, c) {
  const x = Math.atan2(a.y - b.y, a.x - b.x) - Math.atan2(c.y - b.y, c.x - b.x);
  const d = Math.abs(x * 180 / Math.PI); return d > 180 ? 360 - d : d;
}
const legsVisible = lm => [23, 24, 25, 26, 27, 28].every(i => okp(lm[i]));
const ankleY = lm => Math.max(lm[27].y, lm[28].y); // нижняя стопа (y растёт вниз)

export class RepJudge {
  constructor() { this.floor = []; this.floorY = null; this.win = null; }

  // человек стоит, руки опущены: запоминаем, где пол
  standing(lm) {
    if (!legsVisible(lm)) return;
    this.floor.push(ankleY(lm)); if (this.floor.length > 40) this.floor.shift();
    const s = [...this.floor].sort((a, b) => a - b);
    this.floorY = s[Math.floor(s.length / 2)];
  }

  // начать новый цикл (после повтора или при первой нижней точке)
  begin() { this.win = { frames: 0, noLegs: 0, ground: 0, drive: 0, minKnee: 999, ext: 0, hipMin: 9, hipMax: -9, torso: 0, shLow: 0, arm: 0 }; }

  onGround(lm) { return legsVisible(lm) && this.floorY != null && ankleY(lm) > this.floorY - GROUND; }

  // кадр в нижней точке (руки прямые): отсюда меряем подъём
  bottom(lm) { if (!this.win) this.begin(); this.frame(lm); }

  frame(lm) {
    const w = this.win; if (!w) return;
    w.frames++;
    // подъём плеч относительно нижней точки, в длинах руки
    const shY = (lm[11].y + lm[12].y) / 2;
    const arm = (Math.hypot(lm[11].x - lm[13].x, lm[11].y - lm[13].y) + Math.hypot(lm[13].x - lm[15].x, lm[13].y - lm[15].y)
      + Math.hypot(lm[12].x - lm[14].x, lm[12].y - lm[14].y) + Math.hypot(lm[14].x - lm[16].x, lm[14].y - lm[16].y)) / 2;
    w.arm = Math.max(w.arm, arm); w.shLow = Math.max(w.shLow, shY);
    const rise = w.arm > 0 ? (w.shLow - shY) / w.arm : 0;
    const elbow = (ang(lm[11], lm[13], lm[15]) + ang(lm[12], lm[14], lm[16])) / 2;
    // тело поднялось, а руки прямые (и по углу, и по видимой длине — сбоку согнутая рука может казаться прямой) → подняли ноги
    if (rise > 0.25 && elbow > 150 && arm > 0.9 * w.arm) w.drive++;
    if (!legsVisible(lm)) { w.noLegs++; return; }
    if (rise > 0.4 && this.onGround(lm)) w.ground++;      // наполовину подтянулся, а стоит на земле
    const knee = (ang(lm[23], lm[25], lm[27]) + ang(lm[24], lm[26], lm[28])) / 2;
    if (knee < w.minKnee) w.minKnee = knee;
    else w.ext = Math.max(w.ext, knee - w.minKnee);
    const hx = (lm[23].x + lm[24].x) / 2;
    w.hipMin = Math.min(w.hipMin, hx); w.hipMax = Math.max(w.hipMax, hx);
    const hp = { x: hx, y: (lm[23].y + lm[24].y) / 2 };
    w.torso = Math.max(w.torso, Math.hypot((lm[11].x + lm[12].x) / 2 - hp.x, shY - hp.y));
  }

  // итог повтора: null — чисто, иначе причина
  verdict() {
    const w = this.win;
    if (!w || w.frames < 2) return null;
    if (w.drive >= 2) return 'толчок ногами';
    if (w.noLegs / w.frames > 0.5) return 'ноги не в кадре';
    if (w.ground >= 2) return 'ноги на земле';
    if (w.ext > KNEE_EXT) return 'толчок ногами';
    if (w.torso > 0 && (w.hipMax - w.hipMin) > SWING * w.torso) return 'раскачка';
    return null;
  }
}
