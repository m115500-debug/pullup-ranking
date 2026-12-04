// ИИ-детектор турника (YOLOv8n, обучен на фото турников, класс pull_up_bar).
// Работает в отдельном потоке, чтобы камера не тормозила.
import * as ort from './lib/ort/ort.wasm.min.mjs';
ort.env.wasm.wasmPaths = new URL('./lib/ort/', import.meta.url).href;
ort.env.wasm.numThreads = 1;

const SZ = 640, CONF = 0.25;
let sess = null;
const cv = new OffscreenCanvas(SZ, SZ), cx = cv.getContext('2d', { willReadFrequently: true });
const input = new Float32Array(3 * SZ * SZ);

function iou(a, b) {
  const w = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)), h = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const i = w * h; return i / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - i + 1e-9);
}

self.onmessage = async e => {
  const m = e.data;
  if (m.t === 'init') {
    try { sess = await ort.InferenceSession.create(m.url, { executionProviders: ['wasm'] }); postMessage({ t: 'ready' }); }
    catch (err) { postMessage({ t: 'error', msg: String(err) }); }
    return;
  }
  if (m.t !== 'frame' || !sess) { m.bmp?.close?.(); return; }
  const bmp = m.bmp, w = bmp.width, h = bmp.height, r = SZ / Math.max(w, h);
  const nw = Math.round(w * r), nh = Math.round(h * r), px = (SZ - nw) / 2, py = (SZ - nh) / 2;
  cx.fillStyle = 'rgb(114,114,114)'; cx.fillRect(0, 0, SZ, SZ); cx.drawImage(bmp, px, py, nw, nh); bmp.close();
  const d = cx.getImageData(0, 0, SZ, SZ).data, A = SZ * SZ;
  for (let i = 0; i < A; i++) { input[i] = d[4 * i] / 255; input[A + i] = d[4 * i + 1] / 255; input[2 * A + i] = d[4 * i + 2] / 255; }
  const t0 = performance.now();
  const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SZ, SZ]) });
  const y = out[sess.outputNames[0]].data, N = y.length / 5;
  let boxes = [];
  for (let j = 0; j < N; j++) {
    const c = y[4 * N + j]; if (c < CONF) continue;
    const bx = y[j], by = y[N + j], bw = y[2 * N + j], bh = y[3 * N + j];
    boxes.push({ c, x1: (bx - bw / 2 - px) / nw, y1: (by - bh / 2 - py) / nh, x2: (bx + bw / 2 - px) / nw, y2: (by + bh / 2 - py) / nh });
  }
  boxes.sort((a, b) => b.c - a.c);
  const keep = [];
  for (const b of boxes) { if (keep.every(k => iou(k, b) < 0.5)) keep.push(b); if (keep.length >= 10) break; }
  postMessage({ t: 'boxes', boxes: keep, ms: Math.round(performance.now() - t0) });
};
