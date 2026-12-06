'use strict';
/* ---------- 기기 안에서 실행되는 AI (깊이 추정 · 생성형 채우기) ---------- */
const ORT_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.17.3/dist/ort.wasm.min.js';
const aiSessions = {};
let ortLoading = null;

function loadOrt() {
  if (window.ort) return Promise.resolve(window.ort);
  if (!ortLoading) {
    ortLoading = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = ORT_URL; s.async = true;
      s.onload = () => {
        if (!window.ort) return rej(new Error('ort missing'));
        window.ort.env.wasm.numThreads = 1; window.ort.env.wasm.proxy = false; window.ort.env.wasm.wasmPaths = './';
        window.ort.env.logLevel = 'error';
        res(window.ort);
      };
      s.onerror = () => { ortLoading = null; rej(new Error('ort load failed')); };
      document.head.appendChild(s);
    });
  }
  return ortLoading;
}
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('hss-models', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function cacheGet(key) {
  try { const d = await idb(); return await new Promise(res => { const q = d.transaction('files').objectStore('files').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; }
}
async function cachePut(key, buf) {
  try { const d = await idb(); await new Promise(res => { const tx = d.transaction('files', 'readwrite'); tx.objectStore('files').put(buf, key); tx.oncomplete = res; tx.onerror = res; tx.onabort = res; }); } catch (e) { }
}
async function fetchModel(name, onProg) {
  const m = AI.manifest[name], key = name + ':' + m.bytes + ':' + (AI.manifest.v || 1);
  const hit = await cacheGet(key);
  if (hit && hit.byteLength === m.bytes) return new Uint8Array(hit);
  const out = new Uint8Array(m.bytes); let off = 0;
  for (const part of m.parts) {
    const r = await fetch(part); if (!r.ok) throw new Error('model part ' + r.status);
    if (r.body && r.body.getReader) {
      const rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; out.set(value, off); off += value.length; if (onProg) onProg(off / m.bytes); }
    } else { const b = new Uint8Array(await r.arrayBuffer()); out.set(b, off); off += b.length; if (onProg) onProg(off / m.bytes); }
  }
  if (off !== m.bytes) throw new Error('model size mismatch');
  cachePut(key, out.buffer.slice(0));
  return out;
}
async function aiSession(name, label) {
  if (aiSessions[name]) return aiSessions[name];
  busy(label + ' 모델을 내려받는 중…', 0);
  const [ort, bytes] = await Promise.all([loadOrt(), fetchModel(name, f => busy(label + ' 모델을 내려받는 중…', f))]);
  busy(label + ' 모델을 준비하는 중…'); await nextFrame();
  aiSessions[name] = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return aiSessions[name];
}

/* 사진 → 깊이 맵 캔버스 (밝을수록 가까움) */
async function aiDepth(src) {
  const sess = await aiSession('depth', 'AI 깊이');
  busy('사진 속 거리를 읽는 중… 잠시 화면이 멈춘 듯 보일 수 있습니다'); await nextFrame();
  const s = 518 / Math.max(src.width, src.height);
  const w = Math.max(14, Math.round(src.width * s / 14) * 14), h = Math.max(14, Math.round(src.height * s / 14) * 14);
  const c = mk(w, h), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
  const px = x.getImageData(0, 0, w, h).data, n = w * h, inp = new Float32Array(3 * n);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let i = 0; i < n; i++) for (let ch = 0; ch < 3; ch++) inp[ch * n + i] = (px[i * 4 + ch] / 255 - mean[ch]) / std[ch];
  const res = await sess.run({ pixel_values: new window.ort.Tensor('float32', inp, [1, 3, h, w]) });
  const t = res[Object.keys(res)[0]], d = t.data, dw = t.dims[t.dims.length - 1], dh = t.dims[t.dims.length - 2];
  let mn = Infinity, mx = -Infinity; for (let i = 0; i < d.length; i++) { if (d[i] < mn) mn = d[i]; if (d[i] > mx) mx = d[i]; }
  const k = 255 / Math.max(1e-6, mx - mn), o = mk(dw, dh), ox = o.getContext('2d'), im = ox.createImageData(dw, dh);
  for (let i = 0; i < dw * dh; i++) { const v = (d[i] - mn) * k; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
  ox.putImageData(im, 0, 0);
  return o;
}

/* 여백 타일 계획: 이음매를 따라 정사각 창을 겹쳐 가며 이동한다 */
function planTiles(l, t, iw, ih, W, H) {
  const r = W - l - iw, b = H - t - ih, tiles = [];
  const along = (len, size) => { const out = []; if (len <= size) return [0]; const n = Math.ceil((len - size) / (size * 0.8)) + 1; for (let i = 0; i < n; i++) out.push(Math.round((len - size) * i / (n - 1))); return out; };
  const win = (m, len) => Math.round(Math.max(512, m / 0.48, len / 2.6));
  if (l > 0) { const S = win(l, H), w = Math.min(S, W), h = Math.min(S, H); for (const y of along(H, h)) tiles.push({ x: 0, y, w, h }); }
  if (r > 0) { const S = win(r, H), w = Math.min(S, W), h = Math.min(S, H); for (const y of along(H, h)) tiles.push({ x: W - w, y, w, h }); }
  if (t > 0) { const S = win(t, W), w = Math.min(S, W), h = Math.min(S, H); for (const x of along(W, w)) tiles.push({ x, y: 0, w, h }); }
  if (b > 0) { const S = win(b, W), w = Math.min(S, W), h = Math.min(S, H); for (const x of along(W, w)) tiles.push({ x, y: H - h, w, h }); }
  return tiles;
}

/* 생성형 채우기: img 를 (l,t)에 놓은 W×H 캔버스의 빈 영역을 그려 넣는다 */
async function aiOutpaint(img, l, t, W, H) {
  const sess = await aiSession('inpaint', 'AI 확장');
  const N = 512, NN = N * N;
  const out = edgeFill(img, l, t, W, H), ox = out.getContext('2d');
  const known = mk(W, H), kx = known.getContext('2d'); kx.fillStyle = '#fff'; kx.fillRect(l, t, img.width, img.height);
  const a = mk(N, N), ax = a.getContext('2d', { willReadFrequently: true }), m = mk(N, N), mx = m.getContext('2d', { willReadFrequently: true });
  ax.imageSmoothingQuality = 'high';
  const tiles = planTiles(l, t, img.width, img.height, W, H);
  for (let ti = 0; ti < tiles.length; ti++) {
    const T = tiles[ti];
    busy(`AI가 여백을 그리는 중… ${ti + 1}/${tiles.length}`, ti / tiles.length); await nextFrame();
    ax.clearRect(0, 0, N, N); ax.drawImage(out, T.x, T.y, T.w, T.h, 0, 0, N, N);
    mx.clearRect(0, 0, N, N); mx.drawImage(known, T.x, T.y, T.w, T.h, 0, 0, N, N);
    const px = ax.getImageData(0, 0, N, N), mk8 = mx.getImageData(0, 0, N, N).data, inp = new Float32Array(4 * NN);
    let holes = 0;
    for (let i = 0; i < NN; i++) {
      const kn = mk8[i * 4 + 3] > 250 ? 1 : 0; if (!kn) holes++;
      inp[i] = kn - 0.5;
      if (kn) { inp[NN + i] = px.data[i * 4] / 127.5 - 1; inp[2 * NN + i] = px.data[i * 4 + 1] / 127.5 - 1; inp[3 * NN + i] = px.data[i * 4 + 2] / 127.5 - 1; }
    }
    if (!holes) continue;
    const res = await sess.run({ input: new window.ort.Tensor('float32', inp, [1, 4, N, N]) });
    const o = res[Object.keys(res)[0]].data;
    for (let i = 0; i < NN; i++) {
      px.data[i * 4] = Math.max(0, Math.min(255, (o[i] + 1) * 127.5));
      px.data[i * 4 + 1] = Math.max(0, Math.min(255, (o[NN + i] + 1) * 127.5));
      px.data[i * 4 + 2] = Math.max(0, Math.min(255, (o[2 * NN + i] + 1) * 127.5));
      px.data[i * 4 + 3] = 255;
    }
    ax.putImageData(px, 0, 0);
    const sc = mk(T.w, T.h), sx = sc.getContext('2d'); sx.imageSmoothingQuality = 'high';
    sx.drawImage(a, 0, 0, T.w, T.h);
    sx.globalCompositeOperation = 'destination-out'; sx.drawImage(known, T.x, T.y, T.w, T.h, 0, 0, T.w, T.h);
    ox.drawImage(sc, T.x, T.y);
    kx.fillRect(T.x, T.y, T.w, T.h);
  }
  ox.drawImage(img, l, t);
  return out;
}

/* 얼굴 찾기 (YuNet): 원본 기준 0..1 좌표의 얼굴 상자들 */
async function aiFaces(src) {
  const sess = await aiSession('face', '얼굴 인식');
  busy('얼굴을 찾는 중…'); await nextFrame();
  const N = 640, NN = N * N, s = N / Math.max(src.width, src.height), c = mk(N, N), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#000'; x.fillRect(0, 0, N, N); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, src.width * s, src.height * s);
  const px = x.getImageData(0, 0, N, N).data, inp = new Float32Array(3 * NN);
  for (let i = 0; i < NN; i++) { inp[i] = px[i * 4 + 2]; inp[NN + i] = px[i * 4 + 1]; inp[2 * NN + i] = px[i * 4]; }
  const o = await sess.run({ input: new window.ort.Tensor('float32', inp, [1, 3, N, N]) }), found = [];
  for (const st of [8, 16, 32]) {
    const n = N / st, cls = o['cls_' + st].data, obj = o['obj_' + st].data, bb = o['bbox_' + st].data;
    for (let i = 0; i < n * n; i++) {
      const sc = Math.sqrt(Math.max(0, cls[i] * obj[i])); if (sc < 0.6) continue;
      const w = Math.exp(bb[i * 4 + 2]) * st / s, h = Math.exp(bb[i * 4 + 3]) * st / s;
      found.push({ sc, x: ((i % n) + bb[i * 4]) * st / s, y: (Math.floor(i / n) + bb[i * 4 + 1]) * st / s, w, h });
    }
  }
  found.sort((a, b) => b.sc - a.sc);
  const keep = [];
  for (const f of found) {
    const over = keep.some(k => { const ix = Math.max(0, Math.min(f.x + f.w / 2, k.x + k.w / 2) - Math.max(f.x - f.w / 2, k.x - k.w / 2)), iy = Math.max(0, Math.min(f.y + f.h / 2, k.y + k.h / 2) - Math.max(f.y - f.h / 2, k.y - k.h / 2)); return ix * iy / (f.w * f.h + k.w * k.h - ix * iy) > 0.3; });
    if (!over) keep.push(f); if (keep.length >= 4) break;
  }
  return keep.map(f => ({ x: f.x / src.width, y: f.y / src.height, w: f.w / src.width, h: f.h / src.height }));
}

/* 장면 분할 (SegFormer-b0, ADE20K): 원본 기준 확률 지도(0..255)를 영역별로 */
const SEG_CLASSES = { sky: [2], person: [12], plant: [4, 9, 17, 66], water: [21, 26, 60, 113, 128] };
async function aiSeg(src) {
  const sess = await aiSession('seg', 'AI 영역');
  busy('사진 속 하늘·인물·나무·물을 찾는 중…'); await nextFrame();
  const N = 512, NN = N * N, c = mk(N, N), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, N, N);
  const px = x.getImageData(0, 0, N, N).data, inp = new Float32Array(3 * NN), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let i = 0; i < NN; i++) for (let k = 0; k < 3; k++) inp[k * NN + i] = (px[i * 4 + k] / 255 - mean[k]) / std[k];
  const res = await sess.run({ pixel_values: new window.ort.Tensor('float32', inp, [1, 3, N, N]) }), t = res[Object.keys(res)[0]];
  const L = t.data, C = t.dims[1], h = t.dims[2], w = t.dims[3], M = w * h, out = {};
  for (const k in SEG_CLASSES) out[k] = new Uint8Array(M);
  const e = new Float32Array(C);
  for (let i = 0; i < M; i++) {
    let mx = -1e9; for (let j = 0; j < C; j++) { const v = L[j * M + i]; if (v > mx) mx = v; }
    let s = 0; for (let j = 0; j < C; j++) { e[j] = Math.exp(L[j * M + i] - mx); s += e[j]; }
    for (const k in SEG_CLASSES) { let p = 0; for (const j of SEG_CLASSES[k]) p += e[j]; out[k][i] = Math.round(Math.min(1, p / s) * 255); }
  }
  return { w, h, c: out };
}
