// Finger-Fenster: draw a window with your index finger. Inside the window
// you see a photo of the empty room, so you disappear there.
import { FilesetResolver, HandLandmarker } from './lib/vision_bundle.mjs';

const params = new URLSearchParams(location.search);
const SIM = params.has('sim');           // no camera: synthetic scene for tests
const BLUR = 7;                          // soft window edge in pixels
const PINCH_RATIO = 0.32;                // thumb-index distance / palm size
const COUNTDOWN = 3;                     // seconds to leave the frame

const video = document.getElementById('cam');
const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const hintEl = document.getElementById('hint');

let W = 960, H = 540;
let landmarker = null;
let bgCanvas = null;      // empty room snapshot
let layer = document.createElement('canvas'), lctx = layer.getContext('2d');
let maskCanvas = document.createElement('canvas'), mctx = maskCanvas.getContext('2d');

// state: capture -> draw -> locked
let state = 'capture';
let captureStart = performance.now();
let anchor = null, tip = null;
let pointerDown = false;
let simStart = performance.now();

canvas.width = W; canvas.height = H;
for (const c of [layer, maskCanvas]) { c.width = W; c.height = H; }
// test hook: expose state for automated checks
window.__fw = () => ({ state, anchor, tip, hasBg: !!bgCanvas, W, H, t: (performance.now() - simStart) / 1000 });
window.__setSimT = (t) => { simStart = performance.now() - t * 1000; };

function setHint(text) { hintEl.textContent = text || ''; }

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function sizeCanvas(w, h) {
  W = w; H = h;
  canvas.width = W; canvas.height = H;
  for (const c of [layer, maskCanvas]) { c.width = W; c.height = H; }
}

function snapshotRoom() {
  bgCanvas = document.createElement('canvas');
  bgCanvas.width = W; bgCanvas.height = H;
  const b = bgCanvas.getContext('2d');
  drawSource(b, W, H, true);
}

// Draw the camera image (mirrored) or the synthetic sim scene.
function drawSource(c, w, h, ignoreSimPerson) {
  if (SIM) { drawSimScene(c, w, h, ignoreSimPerson); return; }
  c.save();
  c.translate(w, 0); c.scale(-1, 1);
  c.drawImage(video, 0, 0, w, h);
  c.restore();
}

function normalizeRect(x1, y1, x2, y2) {
  const ax = Math.max(0, Math.min(W, Math.min(x1, x2)));
  const ay = Math.max(0, Math.min(H, Math.min(y1, y2)));
  const bx = Math.max(0, Math.min(W, Math.max(x1, x2)));
  const by = Math.max(0, Math.min(H, Math.max(y1, y2)));
  return [ax, ay, bx, by];
}

// Copy of the empty room inside the window, with a soft edge.
function compositeWindow(rect) {
  const [x1, y1, x2, y2] = normalizeRect(...rect);
  if (x2 - x1 < 4 || y2 - y1 < 4) return;
  const r = Math.min(18, (x2 - x1) / 4, (y2 - y1) / 4);
  // soft mask
  mctx.clearRect(0, 0, W, H);
  mctx.filter = `blur(${BLUR}px)`;
  mctx.fillStyle = '#fff';
  mctx.beginPath();
  mctx.roundRect(x1 + BLUR, y1 + BLUR, (x2 - x1) - 2 * BLUR, (y2 - y1) - 2 * BLUR, r);
  mctx.fill();
  mctx.filter = 'none';
  // background layer clipped by the mask
  lctx.clearRect(0, 0, W, H);
  lctx.globalCompositeOperation = 'source-over';
  lctx.drawImage(bgCanvas, 0, 0, W, H);
  lctx.globalCompositeOperation = 'destination-in';
  lctx.drawImage(maskCanvas, 0, 0);
  lctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(layer, 0, 0);
}

function drawHandOverlay(rect) {
  if (!SIM && !tip) return;
  ctx.save();
  ctx.lineWidth = Math.max(3, W / 320);
  if (rect) {
    const [x1, y1, x2, y2] = normalizeRect(...rect);
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.roundRect(x1, y1, x2 - x1, y2 - y1, 16);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  if (state === 'draw' && anchor) {
    ctx.fillStyle = '#ffc400';
    ctx.beginPath(); ctx.arc(anchor.x, anchor.y, W / 140, 0, Math.PI * 2); ctx.fill();
  }
  if (state === 'draw' && tip) {
    ctx.fillStyle = '#35ff6b';
    ctx.shadowColor = '#35ff6b'; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(tip.x, tip.y, W / 110, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// simulated scene (no camera): a room with a walking "person"
// ---------------------------------------------------------------------------
function drawSimScene(c, w, h, withoutPerson) {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#3a4356'); g.addColorStop(0.72, '#2a3140'); g.addColorStop(0.72, '#1d222d'); g.addColorStop(1, '#141821');
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  // shelf, window, box: static furniture
  c.fillStyle = '#5d4a3a'; c.fillRect(w * 0.05, h * 0.16, w * 0.13, h * 0.26);
  c.fillStyle = '#3c556b'; c.fillRect(w * 0.76, h * 0.14, w * 0.16, h * 0.34);
  c.fillStyle = '#2b3442'; c.fillRect(w * 0.80, h * 0.62, w * 0.14, h * 0.3);
  if (withoutPerson) return;
  // the "person" walks from right to left, into the window
  const t = (performance.now() - simStart) / 1000;
  const px = w * (0.86 - Math.min(t, 6) * 0.115);
  const py = h * 0.5 - Math.sin(t * 6) * h * 0.01;
  c.fillStyle = '#d9402f';
  c.beginPath(); c.roundRect(px, py, w * 0.09, h * 0.52, w * 0.03); c.fill();
  c.beginPath(); c.arc(px + w * 0.045, py - h * 0.07, w * 0.04, 0, Math.PI * 2); c.fill();
}

// simulated fingertip: sets anchor, pulls the window open, pinches to lock
function simHand(t) {
  const ease = (v) => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); };
  const k = ease((t - 0.6) / 1.8);            // window grows
  const x = W * (0.16 + 0.56 * k);
  const y = H * (0.22 + 0.56 * k);
  return { tip: { x, y }, pinch: t >= 2.5, visible: t >= 0.2 };
}

// ---------------------------------------------------------------------------
// main loop
// ---------------------------------------------------------------------------
let lastVideoTime = -1;

function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = (now - captureStart) / 1000;

  if (!SIM) {
    if (video.readyState < 2) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      sizeCanvas(video.videoWidth, video.videoHeight);
    }
    // mirrored camera image
    ctx.save();
    ctx.translate(W, 0); ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, W, H);
    ctx.restore();
    // hand tracking (throttled to new video frames)
    if (landmarker && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      try {
        const res = landmarker.detectForVideo(video, now);
        if (res && res.landmarks && res.landmarks.length) {
          const lm = res.landmarks[0];
          const ix = (1 - lm[8].x) * W, iy = lm[8].y * H;
          const tx = (1 - lm[4].x) * W, ty = lm[4].y * H;
          const wx = (1 - lm[0].x) * W, wy = lm[0].y * H;
          const mx = (1 - lm[5].x) * W, my = lm[5].y * H;
          const palm = Math.hypot(mx - wx, my - wy) + 1e-6;
          const pinch = Math.hypot(ix - tx, iy - ty) / palm < PINCH_RATIO;
          tip = { x: ix, y: iy };
          tip.pinch = pinch;
          tip.visible = true;
        } else if (tip) {
          tip.visible = false;
        }
      } catch (e) { /* ignore detector hiccups */ }
    }
  } else {
    drawSource(ctx, W, H, false);
    const h = simHand((now - simStart) / 1000);
    tip = h.visible ? { ...h.tip, pinch: h.pinch, visible: true } : null;
  }

  // ---- state machine ----
  if (state === 'capture') {
    if (SIM || elapsed >= COUNTDOWN) {
      snapshotRoom();
      state = 'draw';
      anchor = null; tip = null;
    }
  } else if (state === 'draw') {
    if (tip && tip.visible) {
      if (!anchor) anchor = { x: tip.x, y: tip.y };
      if (tip.pinch) { state = 'locked'; pointerDown = false; }
    }
  }

  const rect = (state === 'draw' || state === 'locked') && anchor && tip
    ? [anchor.x, anchor.y, tip.x, tip.y] : null;

  if (state === 'capture') {
    const left = SIM ? 1 : Math.max(0, COUNTDOWN - elapsed);
    const bar = document.getElementById('flash');
    if (bar) {
      bar.style.display = 'flex';
      bar.textContent = left > 0 ? `Geh aus dem Bild – Aufnahme in ${Math.ceil(left)} …` : 'Aufgenommen';
    }
    statusEl.textContent = 'Leerer Raum wird aufgenommen …';
    setHint('Stelle dich kurz aus dem Bild. Der leere Raum wird gespeichert.');
  } else {
    const bar = document.getElementById('flash');
    if (bar) bar.style.display = 'none';
    if (rect && bgCanvas) compositeWindow(rect);
    drawHandOverlay(rect);
    if (state === 'draw') {
      statusEl.textContent = 'Fenster zeichnen';
      setHint(SIM ? 'Simulation: Finger zieht das Fenster auf und zwickt.' :
        'Zeigefinger heben = Ecke setzen. Finger bewegen = Fenster aufziehen. Daumen + Zeigefinger zwickt = festhalten.');
    } else {
      statusEl.textContent = 'Fenster fest – du kannst durchgehen';
      setHint('Geh durch das Fenster. Im Fenster bist du weg.');
    }
  }
}

// ---------------------------------------------------------------------------
// input: touch / mouse drawing as fallback
// ---------------------------------------------------------------------------
function toCanvas(e) {
  const r = canvas.getBoundingClientRect();
  const scale = Math.min(r.width / W, r.height / H);
  const ox = (r.width - W * scale) / 2, oy = (r.height - H * scale) / 2;
  return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
}
canvas.addEventListener('pointerdown', (e) => {
  if (state !== 'draw') return;
  const p = toCanvas(e);
  pointerDown = true; anchor = p; tip = { x: p.x, y: p.y, visible: true, pinch: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (state !== 'draw' || !pointerDown) return;
  const p = toCanvas(e);
  tip = { x: p.x, y: p.y, visible: true, pinch: false };
});
canvas.addEventListener('pointerup', (e) => {
  if (state !== 'draw' || !pointerDown) return;
  const p = toCanvas(e);
  pointerDown = false;
  tip = { x: p.x, y: p.y, visible: true, pinch: false };
  state = 'locked';
});

// ---------------------------------------------------------------------------
// buttons
// ---------------------------------------------------------------------------
document.getElementById('btnBg').addEventListener('click', () => {
  state = 'capture'; bgCanvas = null; anchor = null; tip = null;
  captureStart = performance.now(); simStart = performance.now();
});
document.getElementById('btnDraw').addEventListener('click', () => {
  if (!bgCanvas) return;
  state = 'draw'; anchor = null; tip = null;
});
document.getElementById('btnSave').addEventListener('click', () => {
  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'finger-fenster.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }, 'image/png');
});

// ---------------------------------------------------------------------------
// start
// ---------------------------------------------------------------------------
async function start() {
  if (SIM) {
    sizeCanvas(960, 540);
    captureStart = performance.now(); simStart = performance.now();
    statusEl.textContent = 'Simulation (ohne Kamera)';
    requestAnimationFrame(frame);
    window.__ready = true;
    return;
  }
  try {
    statusEl.textContent = 'Kamera wird angefragt …';
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    sizeCanvas(video.videoWidth || 1280, video.videoHeight || 720);
    requestAnimationFrame(frame);

    statusEl.textContent = 'Hand-Erkennung wird geladen …';
    const vision = await FilesetResolver.forVisionTasks('./lib/wasm');
    const opts = (delegate) => ({
      baseOptions: { modelAssetPath: './lib/hand_landmarker.task', delegate },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.5,
    });
    try {
      landmarker = await HandLandmarker.createFromOptions(vision, opts('GPU'));
    } catch (gpuErr) {
      console.warn('GPU delegate failed, using CPU', gpuErr);
      landmarker = await HandLandmarker.createFromOptions(vision, opts('CPU'));
    }
    statusEl.textContent = 'Leerer Raum wird aufgenommen …';
    captureStart = performance.now();
    window.__ready = true;
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Fehler: ' + (err && err.message ? err.message : err);
    setHint('Kamera oder Hand-Erkennung nicht verfügbar. Tipp: Seite in Chrome öffnen und Kamera erlauben.');
  }
}
start();
