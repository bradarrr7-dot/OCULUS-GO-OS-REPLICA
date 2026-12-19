/* Seguimiento de manos con la camara trasera.
 * Por cada mano guarda un solo punto (centro de la palma), su tamano, su giro y cuanto se cierra cada dedo.
 * La velocidad se mide en "anchos de palma por segundo", asi no depende de que tan cerca esta la mano.
 */
(function () {
  'use strict';
  const S = () => window.Settings;
  const ASP_DEFAULT = 4 / 3;

  function OneEuro() { this.x = null; this.dx = 0; this.t = 0; }
  OneEuro.prototype.reset = function () { this.x = null; };
  OneEuro.prototype.filter = function (v, t, minCut, beta) {
    if (this.x === null) { this.x = v; this.t = t; this.dx = 0; return v; }
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const alpha = (c) => 1 / (1 + (1 / (2 * Math.PI * c)) / dt);
    const dv = (v - this.x) / dt;
    this.dx += alpha(1.0) * (dv - this.dx);
    const cut = minCut + beta * Math.abs(this.dx);
    this.x += alpha(cut) * (v - this.x);
    return this.x;
  };

  function mkHand() {
    return {
      tracked: false, shown: false,
      x: 0.5, y: 0.5, size: 0.16,
      vx: 0, vy: 0,                 // anchos de palma por segundo (x a la derecha, y hacia abajo)
      fx: new OneEuro(), fy: new OneEuro(),
      lastT: 0, lastSeen: -9, holdT: 0, ghostT: 0, gvx: 0, gvy: 0
    };
  }

  const T = {
    hands: [mkHand(), mkHand()],   // 0 = izquierda, 1 = derecha (como las ve el jugador)
    ready: false, camOK: false, error: '', fps: 0, detected: 0, asp: ASP_DEFAULT,
    interval: 40,           // milisegundos entre cuadros que se mandan al detector (solo MediaPipe)
    mode: 'blob', procMs: 0
  };

  let video = null, handsLib = null, stream = null, busy = false, running = false;
  let cnt = 0, cntT = 0;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const GHOST_TIME = 0.22;
  const EDGE = 0.16;

  function measure(lm, asp) {
    const s = S();
    const P = (i) => {
      let x = lm[i].x, y = lm[i].y;
      if (s.mirrorX) x = 1 - x;
      if (s.rot180) { x = 1 - x; y = 1 - y; }
      return [x, y];
    };
    const p0 = P(0), p5 = P(5), p9 = P(9), p13 = P(13), p17 = P(17);
    const cx = (p0[0] + p5[0] + p9[0] + p13[0] + p17[0]) / 5;
    const cy = (p0[1] + p5[1] + p9[1] + p13[1] + p17[1]) / 5;
    const size = Math.max(0.03, Math.hypot((p5[0] - p17[0]) * asp, p5[1] - p17[1]));
    return { x: cx, y: cy, size };
  }

  function updateHand(h, d, now, asp) {
    const sm = Math.max(0.2, S().smooth);
    const minCut = 1.8 / sm, beta = 4;
    const fx = h.fx.filter(d.x, now, minCut, beta);
    const fy = h.fy.filter(d.y, now, minCut, beta);
    if (h.tracked && now - h.lastSeen < 0.5) {
      const dt = Math.max(0.008, now - h.lastT);
      const sz = Math.max(0.05, h.size);
      const vx = ((fx - h.x) * asp) / sz / dt;
      const vy = (fy - h.y) / sz / dt;
      h.vx = h.vx * 0.4 + vx * 0.6;
      h.vy = h.vy * 0.4 + vy * 0.6;
    } else {
      h.vx = 0; h.vy = 0;
    }
    h.x = fx; h.y = fy;
    h.size = lerp(h.size, d.size, 0.4);
    h.tracked = true; h.shown = true; h.holdT = 0; h.ghostT = 0;
    h.lastSeen = now; h.lastT = now;
  }

  function lostHand(h) {
    if (!h.tracked) return;
    const dead = S().dead;
    const speed = Math.hypot(h.vx, h.vy);
    const nearEdge = (h.y > 1 - EDGE && h.vy > 0) || (h.x < EDGE && h.vx < 0) || (h.x > 1 - EDGE && h.vx > 0);
    h.tracked = false;
    if (nearEdge && speed > dead * 0.8) {
      // la mano salio del cuadro deslizandose: se sigue contando el barrido un momento
      h.ghostT = GHOST_TIME; h.gvx = h.vx; h.gvy = h.vy;
    } else {
      h.holdT = 0.2; h.vx = 0; h.vy = 0;
    }
  }

  function assign(dets, now, asp) {
    const H = T.hands;
    let slots = [null, null];
    if (dets.length >= 2) {
      dets.sort((a, b) => a.x - b.x);
      slots = [dets[0], dets[dets.length - 1]];
    } else if (dets.length === 1) {
      const d = dets[0];
      const act = (h) => h.tracked && now - h.lastSeen < 0.35;
      const a0 = act(H[0]), a1 = act(H[1]);
      let slot;
      const dist = (h) => Math.hypot((h.x - d.x) * asp, h.y - d.y);
      if (a0 && a1) slot = dist(H[0]) <= dist(H[1]) ? 0 : 1;
      else if (a0) slot = dist(H[0]) < 0.45 ? 0 : 1;
      else if (a1) slot = dist(H[1]) < 0.45 ? 1 : 0;
      else slot = d.x < 0.5 ? 0 : 1;
      slots[slot] = d;
    }
    if (S().swap) slots.reverse();
    for (let i = 0; i < 2; i++) {
      if (slots[i]) updateHand(H[i], slots[i], now, asp);
      else lostHand(H[i]);
    }
  }

  function onResults(res) {
    const now = performance.now() / 1000;
    cnt++;
    if (now - cntT >= 1) { T.fps = cnt / (now - cntT); cnt = 0; cntT = now; }
    const asp = (video && video.videoWidth && video.videoHeight) ? video.videoWidth / video.videoHeight : ASP_DEFAULT;
    T.asp = asp;
    const dets = [];
    if (res && res.multiHandLandmarks) for (const lm of res.multiHandLandmarks) dets.push(measure(lm, asp));
    T.detected = dets.length;
    assign(dets, now, asp);
  }

  // se llama en cada cuadro del juego
  T.update = function (dt) {
    const now = performance.now() / 1000;
    for (const h of T.hands) {
      if (h.ghostT > 0) {
        h.ghostT -= dt;
        const k = Math.max(0, h.ghostT / GHOST_TIME);
        h.vx = h.gvx * k; h.vy = h.gvy * k;
        h.x += (h.vx * h.size * dt) / T.asp;
        h.y += h.vy * h.size * dt;
        if (h.ghostT <= 0 || h.y > 1.25 || h.x < -0.25 || h.x > 1.25) { h.ghostT = 0; h.vx = 0; h.vy = 0; h.shown = false; }
      } else if (h.holdT > 0) {
        h.holdT -= dt;
        if (h.holdT <= 0) { h.shown = false; h.fx.reset(); h.fy.reset(); }
      } else if (h.tracked && now - h.lastT > 0.15) {
        const k = Math.exp(-10 * dt);
        h.vx *= k; h.vy *= k;
      }
    }
  };

  // para pruebas y para el modo "tocar la pantalla": entra por el mismo camino que la camara
  T.inject = function (slot, d, active) {
    const now = performance.now() / 1000;
    const h = T.hands[slot];
    if (active) updateHand(h, d, now, T.asp); else lostHand(h);
  };

  T.start = async function (videoEl) {
    video = videoEl;
    const s = S();
    T.error = '';
    T.mode = s.trk === 'mp' ? 'mp' : 'blob';
    if (stream) { try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { } stream = null; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      T.error = 'Camara: este visor no permite usar la camara';
      return false;
    }
    const w = +s.camRes || 320, hh = Math.round(w * 3 / 4);
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: w }, height: { ideal: hh }, frameRate: { ideal: 30, max: 30 } },
        audio: false
      });
      video.srcObject = stream;
      await video.play();
      T.camOK = true;
    } catch (e) {
      T.error = 'Camara: ' + (e && (e.name || e.message) || e);
      return false;
    }
    if (T.mode === 'blob') {
      gcx = gcv.getContext('2d', { willReadFrequently: true });
      T.ready = true; running = true; cntT = performance.now() / 1000;
      blobStep();
      return true;
    }
    try {
      if (typeof Hands === 'undefined') throw new Error('no cargo la libreria');
      handsLib = new Hands({ locateFile: (f) => new URL('lib/mediapipe/' + f, location.href).href });
      handsLib.setOptions({ maxNumHands: 2, modelComplexity: +s.model || 0, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
      handsLib.onResults(onResults);
      await handsLib.initialize();
    } catch (e) {
      T.error = 'Tracking: ' + (e && (e.message || e.name) || e);
      return false;
    }
    T.ready = true; running = true; cntT = performance.now() / 1000;
    pump();
    return true;
  };

  // ================= modo punto: color de piel, un punto por mano =================
  const GW = 64, GH = 48, GN = GW * GH;
  const gcv = document.createElement('canvas');
  gcv.width = GW; gcv.height = GH;
  let gcx = null, lastImg = null;
  const maskA = new Uint8Array(GN), maskB = new Uint8Array(GN), seen = new Uint8Array(GN);
  const stack = new Int32Array(GN), pix = new Int32Array(GN), still = new Uint8Array(GN);
  const DEF_SKIN = { cr: 155, cb: 105, rr: 20, rb: 23 };
  const SKIN_KEY = 'gtagbox.skin';
  function loadSkin() {
    try { const j = JSON.parse(localStorage.getItem(SKIN_KEY) || 'null'); if (j && j.cr) return j; } catch (e) { }
    return Object.assign({}, DEF_SKIN);
  }
  let skin = loadSkin();
  T.calibrated = (function () { try { return !!localStorage.getItem(SKIN_KEY); } catch (e) { return false; } })();
  let preview = null, prevImg = null, prevTmp = null;
  let lastDets = [];

  T.setPreview = function (cv) {
    preview = cv || null;
    if (preview) {
      prevTmp = document.createElement('canvas'); prevTmp.width = GW; prevTmp.height = GH;
      prevImg = prevTmp.getContext('2d').createImageData(GW, GH);
    }
  };

  function skinMask(d) {
    const sens = Math.max(0.4, +S().sens || 1);
    const rr = skin.rr * sens, rb = skin.rb * sens;
    const crMin = skin.cr - rr, crMax = skin.cr + rr, cbMin = skin.cb - rb, cbMax = skin.cb + rb;
    const bg = !!S().bg;
    for (let i = 0, j = 0; i < GN; i++, j += 4) {
      const r = d[j], g = d[j + 1], b = d[j + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      if (y < 45 || y > 245) { maskA[i] = 0; continue; }
      const cr = (r - y) * 0.713 + 128, cb = (b - y) * 0.564 + 128;
      let m = (cr >= crMin && cr <= crMax && cb >= cbMin && cb <= cbMax) ? 1 : 0;
      if (bg) {
        if (m) { if (still[i] < 255) still[i]++; if (still[i] > 90) m = 0; } else still[i] = 0;
      }
      maskA[i] = m;
    }
  }

  // engorda un poco la mascara para que los dedos separados cuenten como una sola mano
  function dilate() {
    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        let v = 0;
        for (let dy = -1; dy <= 1 && !v; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= GH) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= GW) continue;
            if (maskA[yy * GW + xx]) { v = 1; break; }
          }
        }
        maskB[y * GW + x] = v;
      }
    }
  }

  function findBlobs() {
    seen.fill(0);
    const minN = Math.max(14, Math.round(GN * (+S().minHand || 0.02)));
    const comps = [];
    let pc = 0;
    for (let s0 = 0; s0 < GN; s0++) {
      if (!maskB[s0] || seen[s0]) continue;
      const start = pc;
      let sp = 0;
      stack[sp++] = s0; seen[s0] = 1;
      while (sp) {
        const p = stack[--sp];
        pix[pc++] = p;
        const x = p % GW, y = (p / GW) | 0;
        if (x > 0 && maskB[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
        if (x < GW - 1 && maskB[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
        if (y > 0 && maskB[p - GW] && !seen[p - GW]) { seen[p - GW] = 1; stack[sp++] = p - GW; }
        if (y < GH - 1 && maskB[p + GW] && !seen[p + GW]) { seen[p + GW] = 1; stack[sp++] = p + GW; }
      }
      const n = pc - start;
      if (n >= minN && n < GN * 0.6) comps.push({ s: start, n });
    }
    comps.sort((a, b) => b.n - a.n);
    return comps.slice(0, 2);
  }

  function blobToDet(c) {
    let minY = GH, maxY = 0;
    for (let k = c.s; k < c.s + c.n; k++) { const y = (pix[k] / GW) | 0; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    // se usa la parte de arriba del bulto: ahi esta la mano aunque se vea parte del brazo
    const limit = minY + 0.55 * (maxY - minY + 1);
    let sx = 0, sy = 0, cnt = 0;
    for (let k = c.s; k < c.s + c.n; k++) {
      const p = pix[k], y = (p / GW) | 0;
      if (y <= limit) { sx += p % GW; sy += y; cnt++; }
    }
    if (!cnt) return null;
    const s = S();
    let x = (sx / cnt + 0.5) / GW, y = (sy / cnt + 0.5) / GH;
    if (s.mirrorX) x = 1 - x;
    if (s.rot180) { x = 1 - x; y = 1 - y; }
    return { x, y, size: Math.max(0.05, Math.sqrt(cnt) / GH * 1.15) };
  }

  function blobStep() {
    if (!running) return;
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(blobStep); else setTimeout(blobStep, 33);
    if (video.readyState < 2) return;
    const t0 = performance.now();
    gcx.drawImage(video, 0, 0, GW, GH);
    lastImg = gcx.getImageData(0, 0, GW, GH);
    skinMask(lastImg.data);
    dilate();
    const comps = findBlobs();
    const dets = [];
    for (const c of comps) { const d = blobToDet(c); if (d) dets.push(d); }
    lastDets = dets;
    const now = t0 / 1000;
    cnt++;
    if (now - cntT >= 1) { T.fps = cnt / (now - cntT); cnt = 0; cntT = now; }
    const asp = (video.videoWidth && video.videoHeight) ? video.videoWidth / video.videoHeight : ASP_DEFAULT;
    T.asp = asp; T.detected = dets.length;
    assign(dets, now, asp);
    T.procMs += (performance.now() - t0 - T.procMs) * 0.1;
    if (preview) drawPreview();
  }

  function drawPreview() {
    const cv = preview, c = cv.getContext('2d'), W = cv.width, H = cv.height;
    c.drawImage(video, 0, 0, W, H);
    const dd = prevImg.data;
    for (let i = 0, j = 0; i < GN; i++, j += 4) {
      if (maskA[i]) { dd[j] = 53; dd[j + 1] = 232; dd[j + 2] = 178; dd[j + 3] = 170; } else dd[j + 3] = 0;
    }
    prevTmp.getContext('2d').putImageData(prevImg, 0, 0);
    c.drawImage(prevTmp, 0, 0, W, H);
    // cuadro guia para calibrar
    const gx = (GW / 2 - 5) / GW * W, gy = (GH / 2 - 5) / GH * H, gw = 10 / GW * W, gh = 10 / GH * H;
    c.lineWidth = 2; c.strokeStyle = '#ffffff'; c.strokeRect(gx, gy, gw, gh);
    c.fillStyle = '#ff3b6b';
    for (const h of T.hands) if (h.shown) { c.beginPath(); c.arc(h.x * W, h.y * H, 6, 0, 6.283); c.fill(); }
  }

  // toma el color de piel de lo que hay dentro del cuadro guia
  T.calibrate = function () {
    if (!lastImg) return { ok: false, msg: 'Todavia no hay imagen de la camara' };
    const d = lastImg.data, crs = [], cbs = [];
    for (let y = GH / 2 - 5; y < GH / 2 + 5; y++) {
      for (let x = GW / 2 - 5; x < GW / 2 + 5; x++) {
        const j = (y * GW + x) * 4, r = d[j], g = d[j + 1], b = d[j + 2];
        const yy = 0.299 * r + 0.587 * g + 0.114 * b;
        if (yy < 45 || yy > 245) continue;
        crs.push((r - yy) * 0.713 + 128); cbs.push((b - yy) * 0.564 + 128);
      }
    }
    if (crs.length < 40) return { ok: false, msg: 'Muy oscuro o muy brillante dentro del cuadro. Probá con mas luz.' };
    const stat = (a) => {
      let m = a.reduce((p, q) => p + q, 0) / a.length;
      let sd = Math.sqrt(a.reduce((p, q) => p + (q - m) * (q - m), 0) / a.length);
      const k = a.filter((v) => Math.abs(v - m) <= 2 * sd + 1e-6);   // saca lo que no es piel (bordes de la mano)
      m = k.reduce((p, q) => p + q, 0) / k.length;
      sd = Math.sqrt(k.reduce((p, q) => p + (q - m) * (q - m), 0) / k.length);
      return [m, sd];
    };
    const [mr, sr] = stat(crs), [mb, sb] = stat(cbs);
    if (mr < 128 || mr > 185 || mb < 70 || mb > 135) return { ok: false, msg: 'Eso no parece piel (poné la palma dentro del cuadro).' };
    skin = { cr: mr, cb: mb, rr: Math.max(10, Math.min(26, 2.6 * sr + 6)), rb: Math.max(10, Math.min(26, 2.6 * sb + 6)) };
    try { localStorage.setItem(SKIN_KEY, JSON.stringify(skin)); } catch (e) { }
    T.calibrated = true;
    return { ok: true, cr: mr, cb: mb };
  };

  // si el juego se pone lento, el seguimiento trabaja menos; si sobra, trabaja mas
  T.setLoad = function (gameFps) {
    if (gameFps < 42) T.interval = Math.min(140, T.interval * 1.25);
    else if (gameFps > 54) T.interval = Math.max(33, T.interval * 0.92);
  };

  let lastSend = 0, lastVT = -1;
  function pump() {
    if (!running) return;
    requestAnimationFrame(pump);
    const nowMs = performance.now();
    if (busy || video.readyState < 2 || nowMs - lastSend < T.interval) return;
    if (video.currentTime === lastVT) return;     // misma imagen que la anterior
    lastVT = video.currentTime; lastSend = nowMs;
    busy = true;
    handsLib.send({ image: video }).catch(() => { }).then(() => { busy = false; });
  }

  window.Tracker = T;
})();
