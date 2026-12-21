// Juegos para el VR box: se juegan con las manos (sin 6DoF). Todos usan el mismo marco:
// cada mano es un punto sobre un plano que queda frente a vos; los juegos solo miran esos puntos.
import * as THREE from './lib/three.module.min.js';

export const GAME_LIST = [
  { id: 'ritmo', name: 'Ritmo', c1: '#ff5fa2', c2: '#6a1bff', how: 'Los cubos vienen hacia vos al ritmo de la música. Tocalos con cualquier mano, en cualquier dirección.' },
  { id: 'globos', name: 'Globos', c1: '#ffd36a', c2: '#ff5e62', how: 'Reventá los globos tocándolos con la mano. Los negros son bombas: evitalas. El dorado vale más.' },
  { id: 'topos', name: 'Topos', c1: '#b98a5e', c2: '#5a3b22', how: 'Golpeá a los topos cuando salgan de sus huecos. Cada vez salen más rápido.' },
  { id: 'frutas', name: 'Frutas', c1: '#9be15d', c2: '#00a86b', how: 'Cortá las frutas pasando la mano rápido. No cortes las bombas. Perdés una vida por cada fruta que cae.' },
  { id: 'hockey', name: 'Hockey', c1: '#7fd8ff', c2: '#2a63d8', how: 'Tu mano es el paleta del lado izquierdo. Metele goles a la máquina. Gana el primero en llegar a 7.' },
  { id: 'simon', name: 'Simón', c1: '#ff9f43', c2: '#ee5253', how: 'Mirá la secuencia de colores y repetila tocando los círculos en el mismo orden.' },
  { id: 'piano', name: 'Piano', c1: '#f5f5f7', c2: '#8e8e99', how: 'Tocá las teclas con la mano para hacer música. Es libre: no hay puntos.' },
  { id: 'ladrillos', name: 'Ladrillos', c1: '#4cd1ff', c2: '#7b4dff', how: 'Mové la mano de izquierda a derecha para llevar la paleta y rebotar la pelota. Rompé todos los ladrillos.' },
];

const SPH = new THREE.SphereGeometry(1, 20, 14);
const HALF = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 28);
const PLN = new THREE.PlaneGeometry(1, 1);
const TAU = Math.PI * 2;
const mats = {};
const lam = (hex, em, dbl) => { const k = hex + '_' + (em || 0) + (dbl ? 'd' : ''); return mats[k] || (mats[k] = new THREE.MeshLambertMaterial({ color: hex, emissive: em ? hex : 0x000000, emissiveIntensity: em || 0, side: dbl ? THREE.DoubleSide : THREE.FrontSide })); };
const bas = (hex, op) => { const k = 'b' + hex + '_' + (op || 1); return mats[k] || (mats[k] = new THREE.MeshBasicMaterial({ color: hex, transparent: op < 1, opacity: op || 1 })); };
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const COLORS = [0xff4d6d, 0xffa62b, 0xffe14d, 0x4cd964, 0x35c2ff, 0x9b6bff, 0xff6bd6];

export function createGames(env) {
  const { scene, centerCam, eye, mkRay } = env;
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  const S = { id: '', name: '', how: '', state: 'count', count: 3, score: 0, best: 0, info: '', left: 0, msg: '', version: 0 };
  const F = { hw: 1, hh: 0.8 };
  let bests = {}; try { bests = JSON.parse(localStorage.getItem('gbest') || '{}'); } catch (e) { bests = {}; }
  const bump = () => { S.version++; };

  // luces propias del juego
  const amb = new THREE.AmbientLight(0xffffff, 0.75), sun = new THREE.DirectionalLight(0xffffff, 0.9); sun.position.set(0.4, 1, 1.6);
  group.add(amb, sun);

  // ---------- audio (si el telefono no lo permite, el juego sigue sin sonido)
  let ac = null;
  const audio = () => { try { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { ac = null; } return ac; };
  let nbuf = null;
  function tone(f, d, type, vol, delay, slide) {
    if (env.sound && !env.sound()) return;
    const a = audio(); if (!a) return;
    try {
      const t = a.currentTime + (delay || 0), o = a.createOscillator(), g = a.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(25, f + slide), t + d);
      g.gain.setValueAtTime(vol == null ? 0.15 : vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d + 0.03);
    } catch (e) { /* sin sonido */ }
  }
  function hat(delay, vol) {
    if (env.sound && !env.sound()) return;
    const a = audio(); if (!a) return;
    try {
      if (!nbuf) { nbuf = a.createBuffer(1, 2205, a.sampleRate > 22050 ? 22050 : a.sampleRate); const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      const t = a.currentTime + delay, s = a.createBufferSource(), g = a.createGain();
      s.buffer = nbuf; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      s.connect(g); g.connect(a.destination); s.start(t);
    } catch (e) { /* sin sonido */ }
  }

  // ---------- manos sobre el plano de juego
  const plane = new THREE.Plane(), nrm = new THREE.Vector3(), gpos = new THREE.Vector3(), tmp = new THREE.Vector3(), rayO = new THREE.Ray();
  const orbs = [0, 1].map((i) => { const m = new THREE.Mesh(SPH, new THREE.MeshBasicMaterial({ color: i ? 0xff6fb5 : 0x66dcff, transparent: true, opacity: 0.8, depthTest: false })); m.scale.setScalar(0.065); m.renderOrder = 20; m.visible = false; group.add(m); return m; });
  let prevH = [], H = [];
  function planePoint(nx, ny) {
    const r = mkRay(nx, ny); rayO.copy(r);
    nrm.set(0, 0, 1).transformDirection(group.matrixWorld); gpos.setFromMatrixPosition(group.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(nrm, gpos);
    const P = rayO.intersectPlane(plane, tmp); if (!P) return null;
    return group.worldToLocal(P);
  }
  function readHands(dt, inp) {
    const src = inp.hands && inp.hands.length ? inp.hands : (inp.vis ? [{ x: inp.x, y: inp.y }] : []);
    group.updateMatrixWorld(true);
    const out = [], used = new Set();
    for (const h of src) {
      const p = planePoint(h.gx !== undefined ? h.gx : h.x, h.gy !== undefined ? h.gy : h.y); if (!p) continue;
      let bi = -1, bd = 0.9;
      prevH.forEach((q, i) => { if (used.has(i)) return; const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; bi = i; } });
      const q = bi >= 0 ? prevH[bi] : null; if (bi >= 0) used.add(bi);
      const x = q ? q.x + (p.x - q.x) * 0.7 : p.x, y = q ? q.y + (p.y - q.y) * 0.7 : p.y;
      const vx = q ? q.vx * 0.5 + ((x - q.x) / dt) * 0.5 : 0, vy = q ? q.vy * 0.5 + ((y - q.y) / dt) * 0.5 : 0;
      out.push({ x, y, px: q ? q.x : x, py: q ? q.y : y, vx, vy, sp: Math.hypot(vx, vy) });
    }
    prevH = out; H = out;
    orbs.forEach((o, i) => { const h = out[i]; o.visible = !!h && S.state !== 'over'; if (h) o.position.set(h.x, h.y, 0.05); });
  }
  const near = (x, y, r) => { for (const h of H) if (Math.hypot(h.x - x, h.y - y) < r) return h; return null; };

  // ---------- particulas y texto grande
  const parts = [];
  for (let i = 0; i < 48; i++) { const m = new THREE.Mesh(SPH, bas(0xffffff)); m.visible = false; group.add(m); parts.push({ m, vx: 0, vy: 0, vz: 0, life: 0, mat: null }); }
  let pi = 0;
  function burst(x, y, z, color, n, sp) {
    for (let k = 0; k < n; k++) {
      const p = parts[pi++ % parts.length]; p.m.material = bas(color); p.m.position.set(x, y, z || 0); p.m.visible = true; p.life = rnd(0.35, 0.7);
      const a = rnd(0, TAU), v = rnd(0.3, 1) * (sp || 1.6); p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v; p.vz = rnd(-0.5, 1); p.m.scale.setScalar(rnd(0.02, 0.045));
    }
  }
  function partsUpdate(dt) { for (const p of parts) { if (!p.m.visible) continue; p.life -= dt; if (p.life <= 0) { p.m.visible = false; continue; } p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt; p.vy -= 1.2 * dt; } }
  const tcv = document.createElement('canvas'); tcv.width = 512; tcv.height = 256;
  const ttex = new THREE.CanvasTexture(tcv);
  const tmesh = new THREE.Mesh(PLN, new THREE.MeshBasicMaterial({ map: ttex, transparent: true, depthTest: false })); tmesh.renderOrder = 15; tmesh.visible = false; group.add(tmesh);
  let tshown = '';
  function big(text, color) {
    if (!text) { tmesh.visible = false; tshown = ''; return; }
    tmesh.visible = true; if (text === tshown) return; tshown = text;
    const c = tcv.getContext('2d'); c.clearRect(0, 0, 512, 256); c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '800 ' + (text.length > 4 ? 84 : 170) + 'px system-ui, sans-serif'; c.lineWidth = 14; c.strokeStyle = 'rgba(0,0,0,0.55)'; c.strokeText(text, 256, 128);
    c.fillStyle = color || '#fff'; c.fillText(text, 256, 128); ttex.needsUpdate = true;
  }
  tmesh.scale.set(1.2, 0.6, 1);

  // contexto que reciben los juegos
  const X = { THREE, group, S, F, tone, hat, audio, burst, near, big, bump, rnd, pick, clamp, COLORS, lam, bas, SPH, HALF, BOX, CYL, PLN, TAU,
    hands: () => H, add(n) { S.score = Math.max(0, S.score + n); bump(); },
    info(t) { if (S.info !== t) { S.info = t; bump(); } },
    end(msg) {
      if (S.state === 'over') return;
      S.state = 'over'; S.msg = msg || ''; if (S.score > (bests[S.id] || 0)) { bests[S.id] = S.score; try { localStorage.setItem('gbest', JSON.stringify(bests)); } catch (e) { /* nada */ } }
      S.best = bests[S.id] || 0; bump(); tone(523, 0.18, 'triangle', 0.18); tone(659, 0.18, 'triangle', 0.18, 0.15); tone(784, 0.3, 'triangle', 0.18, 0.3);
    } };

  // ====================================================== JUEGOS
  const makers = {};

  makers.ritmo = () => {
    const g = new THREE.Group(), beat = 60 / 112, step = beat / 2, TT = 2.2, Z0 = -9, speed = -Z0 / TT, DUR = 75;
    const cubes = []; let t = 0, slot = 0, combo = 0, miss = 0, nextA = 0, ai = 0, hits = 0;
    const fw = () => F.hw * 0.62, fh = () => F.hh * 0.6;
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(BOX), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })); g.add(frame);
    const sides = [];
    for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(BOX, bas(i % 2 ? 0x6a8bff : 0xff5fa2, 0.5)); m.scale.set(0.05, 0.05, 1.2); g.add(m); sides.push(m); }
    function layout() { frame.scale.set(fw() * 2 + 0.6, fh() * 2 + 0.6, 0.02); }
    function spawn(arriveSlot) {
      const one = env.oneHand && env.oneHand(), n = !one && Math.random() < 0.2 ? 2 : 1; const used = [];
      for (let k = 0; k < n; k++) {
        let lane = Math.floor(Math.random() * 4), row = Math.floor(Math.random() * 3); const key = lane * 3 + row; if (used.includes(key)) continue; used.push(key);
        const col = one || Math.random() < 0.5 ? 0x2f8bff : 0xff3b5c, m = new THREE.Mesh(BOX, lam(col, 0.55)); m.scale.setScalar(0.3);
        m.position.set((lane - 1.5) * fw() * 0.62, (row - 1) * fh() * 0.78, Z0); m.rotation.set(rnd(0, 1), rnd(0, 1), 0); m.userData = { lane, col }; g.add(m); cubes.push(m);
      }
    }
    return {
      g, reset() { for (const c of cubes) g.remove(c); cubes.length = 0; t = 0; slot = Math.ceil(TT / step); combo = 0; miss = 0; hits = 0; layout(); S.left = DUR; ai = 0; nextA = 0; },
      start() { const a = audio(); nextA = a ? a.currentTime + 0.12 : 0; ai = 0; },
      update(dt) {
        t += dt; S.left = Math.max(0, DUR - t);
        while (slot * step - TT <= t) { if (Math.random() < 0.8 || slot % 2 === 0) spawn(slot); slot++; }
        const a = audio();
        if (a) while (nextA < a.currentTime + 0.3) {
          const d = nextA - a.currentTime;
          if (ai % 2 === 0) tone(120, 0.14, 'sine', 0.3, d, -90); hat(d, ai % 2 ? 0.08 : 0.04);
          if (ai % 8 === 0 || ai % 8 === 3 || ai % 8 === 6) tone([55, 55, 65.4, 49][Math.floor(ai / 8) % 4], 0.3, 'sawtooth', 0.07, d);
          nextA += step; ai++;
        }
        for (let i = cubes.length - 1; i >= 0; i--) {
          const c = cubes[i]; c.position.z += speed * dt; c.rotation.x += dt; c.rotation.y += dt * 0.7;
          let done = false;
          if (c.position.z > -0.35) {
            const h = near(c.position.x, c.position.y, 0.46);
            if (h) { combo++; hits++; X.add(100 * (1 + Math.min(3, Math.floor(combo / 8)))); burst(c.position.x, c.position.y, c.position.z, c.userData.col, 10); tone(330 + c.userData.lane * 110, 0.12, 'square', 0.1); done = true; }
          }
          if (!done && c.position.z > 0.55) { combo = 0; miss++; done = true; tone(110, 0.2, 'sawtooth', 0.08, 0, -50); }
          if (done) { g.remove(c); cubes.splice(i, 1); }
        }
        sides.forEach((m, i) => { m.position.set(i % 2 ? fw() + 0.5 : -fw() - 0.5, (i >> 1) % 2 ? 0.25 : -0.25, ((t * speed + i * 1.8) % 9) * -1 + 0.2); });
        X.info('Combo ' + combo + '   Aciertos ' + hits + '   Fallos ' + miss);
        if (t >= DUR && !cubes.length) X.end('¡Terminó la canción!');
      },
    };
  };

  makers.globos = () => {
    const g = new THREE.Group(), DUR = 60, bl = []; let t = 0, sp = 0, pops = 0;
    function spawn() {
      const bomb = Math.random() < 0.13, gold = !bomb && Math.random() < 0.07, col = bomb ? 0x222226 : gold ? 0xffd24a : pick(COLORS);
      const m = new THREE.Mesh(SPH, lam(col, gold ? 0.5 : 0.15)); const r = rnd(0.16, 0.26); m.scale.set(r, r * 1.2, r);
      const knot = new THREE.Mesh(BOX, lam(col)); knot.scale.set(0.2, 0.2, 0.2); knot.position.y = -1.15; knot.rotation.z = 0.78; m.add(knot);
      m.position.set(rnd(-F.hw * 0.8, F.hw * 0.8), -F.hh * 1.05, rnd(-0.2, 0.2)); g.add(m); bl.push({ m, r, bomb, gold, v: rnd(0.35, 0.65) + t * 0.004, ph: rnd(0, 6), x0: m.position.x });
    }
    return {
      g, reset() { for (const b of bl) g.remove(b.m); bl.length = 0; t = 0; sp = 0; pops = 0; S.left = DUR; },
      update(dt) {
        t += dt; S.left = Math.max(0, DUR - t); sp -= dt; if (sp <= 0) { spawn(); sp = Math.max(0.28, 0.85 - t * 0.01); }
        for (let i = bl.length - 1; i >= 0; i--) {
          const b = bl[i]; b.m.position.y += b.v * dt; b.m.position.x = b.x0 + Math.sin(t * 1.5 + b.ph) * 0.08;
          if (near(b.m.position.x, b.m.position.y, b.r * 1.25 + 0.09)) {
            const p = b.m.position;
            if (b.bomb) { X.add(-5); burst(p.x, p.y, p.z, 0xff7a1a, 14, 2.2); tone(90, 0.3, 'sawtooth', 0.2, 0, -50); }
            else { X.add(b.gold ? 5 : 1); pops++; burst(p.x, p.y, p.z, b.m.material.color.getHex(), 9); tone(b.gold ? 1000 : 500 + Math.random() * 300, 0.09, 'triangle', 0.12); }
            g.remove(b.m); bl.splice(i, 1);
          } else if (b.m.position.y > F.hh * 1.15) { g.remove(b.m); bl.splice(i, 1); }
        }
        X.info('Reventados ' + pops);
        if (t >= DUR) X.end('¡Se acabó el tiempo!');
      },
    };
  };

  makers.topos = () => {
    const g = new THREE.Group(), DUR = 45, holes = []; let t = 0, sp = 0, hitsN = 0, combo = 0;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const h = new THREE.Group(), hole = new THREE.Mesh(CYL, lam(0x1a1208)); hole.scale.set(0.24, 0.02, 0.15); hole.rotation.x = Math.PI / 2; h.add(hole);
      const mole = new THREE.Group(), body = new THREE.Mesh(SPH, lam(0x8a5a33)); body.scale.set(0.17, 0.2, 0.15); mole.add(body);
      const nose = new THREE.Mesh(SPH, lam(0xff8aa0)); nose.scale.setScalar(0.04); nose.position.set(0, -0.02, 0.14); mole.add(nose);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(SPH, bas(0x000000)); e.scale.setScalar(0.022); e.position.set(0.06 * s, 0.05, 0.13); mole.add(e); }
      mole.visible = false; h.add(mole); g.add(h);
      holes.push({ h, mole, c, r, up: 0, life: 0, state: 0, v: 0 });
    }
    function layout() { for (const o of holes) o.h.position.set((o.c - 1) * F.hw * 0.46, (1 - o.r) * F.hh * 0.5 - 0.05, 0); }
    return {
      g, reset() { t = 0; sp = 0.6; hitsN = 0; combo = 0; S.left = DUR; layout(); for (const o of holes) { o.state = 0; o.mole.visible = false; } },
      update(dt) {
        t += dt; S.left = Math.max(0, DUR - t); sp -= dt;
        if (sp <= 0) { const free = holes.filter((o) => !o.state); if (free.length) { const o = pick(free); o.state = 1; o.life = Math.max(0.55, 1.5 - t * 0.02); o.v = 0; o.mole.visible = true; } sp = Math.max(0.35, 1 - t * 0.014); }
        for (const o of holes) {
          if (!o.state) continue;
          if (o.state === 1) { o.up = Math.min(1, o.up + dt * 6); o.life -= dt; o.mole.position.y = -0.2 + o.up * 0.27; o.mole.scale.y = 1;
            const p = o.h.position;
            if (o.up > 0.5 && near(p.x, p.y + 0.06, 0.32)) { o.state = 2; o.life = 0.25; combo++; hitsN++; X.add(10 + Math.min(10, combo)); burst(p.x, p.y + 0.1, 0.1, 0xffd36a, 8); tone(260, 0.12, 'square', 0.12, 0, -120); }
            else if (o.life <= 0) { o.state = 3; combo = 0; } }
          else if (o.state === 2) { o.life -= dt; o.mole.scale.y = Math.max(0.2, o.life / 0.25); o.mole.position.y = -0.1; if (o.life <= 0) { o.state = 0; o.up = 0; o.mole.visible = false; o.mole.scale.y = 1; } }
          else if (o.state === 3) { o.up -= dt * 6; o.mole.position.y = -0.2 + Math.max(0, o.up) * 0.27; if (o.up <= 0) { o.state = 0; o.up = 0; o.mole.visible = false; } }
        }
        X.info('Topos golpeados ' + hitsN + '   Racha ' + combo);
        if (t >= DUR) X.end('¡Tiempo!');
      },
    };
  };

  makers.frutas = () => {
    const g = new THREE.Group(), items = [], halves = []; let t = 0, sp = 0, lives = 3, cut = 0, combo = 0;
    function launch() {
      const bomb = Math.random() < 0.16, col = bomb ? 0x222226 : pick([0xff9a1f, 0x7ddc3c, 0xff3b4a, 0xffe14d, 0x37b36b]);
      const m = new THREE.Mesh(SPH, lam(col, bomb ? 0.1 : 0.2)); const r = bomb ? 0.16 : rnd(0.17, 0.23); m.scale.setScalar(r);
      if (bomb) { const f = new THREE.Mesh(SPH, bas(0xff3030)); f.scale.setScalar(0.3); f.position.y = 1.05; m.add(f); }
      const x = rnd(-F.hw * 0.6, F.hw * 0.6), peak = rnd(0.55, 0.95) * F.hh * 1.9, gr = 2.6, vy = Math.sqrt(2 * gr * (peak + F.hh * 1.1));
      m.position.set(x, -F.hh * 1.1, 0); g.add(m); items.push({ m, r, bomb, col, vx: -x * rnd(0.05, 0.25), vy, gr, spin: rnd(-3, 3), life: 0 });
    }
    function halfs(it) {
      const p = it.m.position;
      for (const s of [-1, 1]) { const h = new THREE.Mesh(HALF, lam(it.col, 0.2, true)); h.scale.setScalar(it.r); h.position.copy(p); h.rotation.set(rnd(0, 3), rnd(0, 3), 0); g.add(h); halves.push({ h, vx: s * rnd(0.4, 0.9), vy: rnd(0.4, 1), s, life: 0.9 }); }
    }
    return {
      g, reset() { for (const i of items) g.remove(i.m); for (const h of halves) g.remove(h.h); items.length = 0; halves.length = 0; t = 0; sp = 0.5; lives = 3; cut = 0; combo = 0; },
      update(dt) {
        t += dt; sp -= dt; if (sp <= 0) { const n = 1 + (Math.random() < 0.25 + t * 0.004 ? 1 : 0); for (let k = 0; k < n; k++) launch(); sp = Math.max(0.55, 1.5 - t * 0.012); }
        for (let i = items.length - 1; i >= 0; i--) {
          const it = items[i], p = it.m.position; it.vy -= it.gr * dt; p.x += it.vx * dt; p.y += it.vy * dt; it.m.rotation.z += it.spin * dt; it.life += dt;
          let sliced = false;
          for (const h of H) {
            if (h.sp < 0.9) continue;
            // distancia del punto al segmento recorrido por la mano
            const dx = h.x - h.px, dy = h.y - h.py, L2 = dx * dx + dy * dy || 1e-6; let u = ((p.x - h.px) * dx + (p.y - h.py) * dy) / L2; u = clamp(u, 0, 1);
            if (Math.hypot(h.px + dx * u - p.x, h.py + dy * u - p.y) < it.r + 0.07) { sliced = true; break; }
          }
          if (sliced) {
            if (it.bomb) { lives--; combo = 0; burst(p.x, p.y, 0.1, 0xff7a1a, 16, 2.2); tone(90, 0.35, 'sawtooth', 0.22, 0, -50); }
            else { combo++; cut++; X.add(1 + (combo >= 3 ? 1 : 0)); halfs(it); burst(p.x, p.y, 0.1, it.col, 8); tone(700 + Math.random() * 300, 0.07, 'sawtooth', 0.1, 0, -400); }
            g.remove(it.m); items.splice(i, 1);
          } else if (p.y < -F.hh * 1.2 && it.vy < 0) { if (!it.bomb) { lives--; combo = 0; tone(150, 0.2, 'sine', 0.12, 0, -60); } g.remove(it.m); items.splice(i, 1); }
        }
        for (let i = halves.length - 1; i >= 0; i--) { const q = halves[i]; q.life -= dt; q.vy -= 2.6 * dt; q.h.position.x += q.vx * dt; q.h.position.y += q.vy * dt; q.h.rotation.z += q.s * 3 * dt; if (q.life <= 0 || q.h.position.y < -F.hh * 1.3) { g.remove(q.h); halves.splice(i, 1); } }
        X.info('Vidas ' + Math.max(0, lives) + '   Cortadas ' + cut);
        if (lives <= 0) X.end('¡Sin vidas!');
      },
    };
  };

  makers.hockey = () => {
    const g = new THREE.Group(); let pv = { x: 0, y: 0, vx: 0, vy: 0 }, ai = { x: 0.5, y: 0, vx: 0, vy: 0 }, me = { x: -0.5, y: 0, vx: 0, vy: 0 }, sa = 0, sb = 0, serve = 0, wallT = 0;
    const W = () => F.hw * 0.72, Hh = () => F.hh * 0.78, PR = 0.13, UR = 0.085, GOAL = () => Hh() * 0.38;
    const table = new THREE.Mesh(PLN, lam(0x14405e, 0.25)); table.position.z = -0.03; g.add(table);
    const mid = new THREE.Mesh(BOX, bas(0xffffff, 0.35)); mid.scale.set(0.012, 1, 0.005); g.add(mid);
    const walls = []; for (let i = 0; i < 6; i++) { const w = new THREE.Mesh(BOX, bas(i < 2 ? 0xffffff : 0xff5f5f, 0.9)); g.add(w); walls.push(w); }
    const puck = new THREE.Mesh(CYL, lam(0xf5f5f5, 0.4)); puck.rotation.x = Math.PI / 2; puck.scale.set(UR, 0.03, UR); g.add(puck);
    const pm = new THREE.Mesh(CYL, lam(0x35c2ff, 0.6)); pm.rotation.x = Math.PI / 2; pm.scale.set(PR, 0.05, PR); g.add(pm);
    const pa = new THREE.Mesh(CYL, lam(0xff5f7a, 0.6)); pa.rotation.x = Math.PI / 2; pa.scale.set(PR, 0.05, PR); g.add(pa);
    function layout() {
      table.scale.set(W() * 2, Hh() * 2, 1); mid.scale.y = Hh() * 2; const w = W(), h = Hh(), gl = GOAL(), t0 = 0.03;
      const wl = [[0, h, w * 2, t0], [0, -h, w * 2, t0], [-w, (h + gl) / 2, t0, h - gl], [-w, -(h + gl) / 2, t0, h - gl], [w, (h + gl) / 2, t0, h - gl], [w, -(h + gl) / 2, t0, h - gl]];
      wl.forEach((q, i) => { walls[i].position.set(q[0], q[1], 0); walls[i].scale.set(q[2], q[3], 0.05); });
    }
    function respawn(dir) { pv.x = 0; pv.y = rnd(-0.3, 0.3); pv.vx = dir * 0.9; pv.vy = rnd(-0.5, 0.5); }
    function hitPaddle(p) {
      const dx = pv.x - p.x, dy = pv.y - p.y, d = Math.hypot(dx, dy), md = PR + UR;
      if (d < md && d > 1e-4) { const nx = dx / d, ny = dy / d; pv.x = p.x + nx * md; pv.y = p.y + ny * md; const rv = (pv.vx - p.vx) * nx + (pv.vy - p.vy) * ny; if (rv < 0) { pv.vx -= 1.9 * rv * nx; pv.vy -= 1.9 * rv * ny; const s = Math.hypot(pv.vx, pv.vy); if (s > 3.4) { pv.vx *= 3.4 / s; pv.vy *= 3.4 / s; } tone(300 + s * 60, 0.06, 'square', 0.1); } }
    }
    return {
      g, reset() { sa = 0; sb = 0; layout(); ai.x = W() * 0.6; ai.y = 0; me.x = -W() * 0.6; me.y = 0; respawn(Math.random() < 0.5 ? 1 : -1); serve = 0.6; S.score = 0; },
      update(dt) {
        const w = W(), h = Hh(), hh = H[0];
        if (hh) { const tx = clamp(hh.x, -w + PR, -0.04 - PR), ty = clamp(hh.y, -h + PR, h - PR); me.vx = (tx - me.x) / dt; me.vy = (ty - me.y) / dt; me.x += tx - me.x; me.y += ty - me.y; const s = Math.hypot(me.vx, me.vy); if (s > 5) { me.vx *= 5 / s; me.vy *= 5 / s; } } else { me.vx = me.vy = 0; }
        // maquina: sigue al disco con velocidad limitada
        const tgt = pv.x > 0 ? pv.y + pv.vy * 0.15 : 0, ms = 1.5 + sa * 0.12, dy = clamp(tgt - ai.y, -ms * dt, ms * dt);
        const tx2 = pv.x > 0.05 && pv.vx > -0.2 ? clamp(pv.x + 0.3, 0.1 + PR, w - PR) : w * 0.7; const dx = clamp(tx2 - ai.x, -ms * dt, ms * dt);
        ai.vx = dx / dt; ai.vy = dy / dt; ai.x += dx; ai.y = clamp(ai.y + dy, -h + PR, h - PR);
        if (serve > 0) serve -= dt; else {
          pv.x += pv.vx * dt; pv.y += pv.vy * dt;
          if (pv.y > h - UR) { pv.y = h - UR; pv.vy = -Math.abs(pv.vy); } if (pv.y < -h + UR) { pv.y = -h + UR; pv.vy = Math.abs(pv.vy); }
          const gl = GOAL();
          if (Math.abs(pv.x) > w - UR) { if (Math.abs(pv.y) < gl) { if (pv.x > 0) { sa++; X.add(1); tone(880, 0.3, 'triangle', 0.15); } else { sb++; tone(130, 0.4, 'sawtooth', 0.12, 0, -60); } bump(); if (sa >= 7 || sb >= 7) { X.end(sa >= 7 ? '¡Ganaste!' : 'Ganó la máquina'); } else { respawn(pv.x > 0 ? -1 : 1); serve = 0.8; } } else { pv.x = Math.sign(pv.x) * (w - UR); pv.vx = -pv.vx; tone(200, 0.04, 'square', 0.06); } }
          hitPaddle(me); hitPaddle(ai); pv.vx *= 1 - 0.05 * dt; pv.vy *= 1 - 0.05 * dt;
          if (Math.hypot(pv.vx, pv.vy) < 0.8) { pv.vx *= 1.05; }
        }
        puck.position.set(pv.x, pv.y, 0.02); pm.position.set(me.x, me.y, 0.03); pa.position.set(ai.x, ai.y, 0.03);
        X.info('Vos ' + sa + '  -  Máquina ' + sb);
      },
    };
  };

  makers.simon = () => {
    const g = new THREE.Group(), cols = [0xff4d4d, 0x4cd964, 0x3d8bff, 0xffd24a], fr = [262, 330, 392, 523], pads = []; let seq = [], ph = 'show', si = 0, timer = 0, lit = -1, litT = 0, inp = 0, cool = 0;
    [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach((q, i) => { const m = new THREE.Mesh(CYL, lam(cols[i], 0.12)); m.rotation.x = Math.PI / 2; m.scale.set(0.34, 0.06, 0.34); g.add(m); pads.push({ m, q }); });
    function layout() { pads.forEach((p) => p.m.position.set(p.q[0] * F.hw * 0.36, p.q[1] * F.hh * 0.38, 0)); }
    function flashPad(i, d) { lit = i; litT = d; tone(fr[i], d, 'triangle', 0.18); }
    return {
      g, reset() { seq = [pick([0, 1, 2, 3])]; ph = 'show'; si = 0; timer = 0.9; lit = -1; layout(); S.score = 0; },
      update(dt) {
        if (litT > 0) { litT -= dt; if (litT <= 0) lit = -1; }
        pads.forEach((p, i) => { const on = lit === i; p.m.material = on ? lam(cols[i], 1.0) : lam(cols[i], 0.12); p.m.scale.set(on ? 0.4 : 0.34, 0.06, on ? 0.4 : 0.34); });
        if (ph === 'show') { timer -= dt; if (timer <= 0) { if (si < seq.length) { flashPad(seq[si], 0.45); si++; timer = 0.75; } else { ph = 'in'; inp = 0; cool = 0.3; big('¡Tu turno!', '#fff'); timer = 0.8; } } X.info('Mirá la secuencia  -  Ronda ' + seq.length); }
        else {
          if (timer > 0) { timer -= dt; if (timer <= 0) big(''); }
          cool -= dt;
          if (cool <= 0 && litT <= 0) for (let i = 0; i < 4; i++) { const p = pads[i].m.position; if (near(p.x, p.y, 0.36)) {
            flashPad(i, 0.3); cool = 0.45;
            if (seq[inp] === i) { inp++; if (inp >= seq.length) { X.add(1); seq.push(pick([0, 1, 2, 3])); ph = 'show'; si = 0; timer = 1.0; } } else { big('¡Fallaste!', '#ff6b6b'); tone(110, 0.5, 'sawtooth', 0.2, 0, -60); X.end('Llegaste a la ronda ' + seq.length); }
            break; } }
          X.info('Tu turno  -  ' + inp + ' de ' + seq.length);
        }
      },
    };
  };

  makers.piano = () => {
    const g = new THREE.Group(), keys = [], NOTES = [261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25]; let played = 0;
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(BOX, lam(COLORS[i % 7], 0.15)); g.add(m); keys.push({ m, f: NOTES[i], g: 0, was: false }); }
    function layout() { const w = F.hw * 0.9 * 2 / 8; keys.forEach((k, i) => { k.m.scale.set(w * 0.92, F.hh * 0.95, 0.06); k.m.position.set(-F.hw * 0.9 + w * (i + 0.5), -F.hh * 0.05, 0); k.w = w; }); }
    return {
      g, reset() { played = 0; layout(); S.state = 'play'; },
      update(dt) {
        keys.forEach((k) => {
          const p = k.m.position, inside = H.some((h) => Math.abs(h.x - p.x) < k.w * 0.46 && Math.abs(h.y - p.y) < F.hh * 0.47);
          if (inside && !k.was) { tone(k.f, 0.6, 'triangle', 0.2); tone(k.f * 2, 0.3, 'sine', 0.05); k.g = 1; played++; burst(p.x, F.hh * 0.3, 0.1, 0xffffff, 3, 0.8); }
          k.was = inside; k.g = Math.max(0, k.g - dt * 3);
          k.m.material = lam(COLORS[keys.indexOf(k) % 7], 0.15 + k.g * 0.9); k.m.position.z = -k.g * 0.05;
        });
        X.info('Notas tocadas ' + played);
      },
    };
  };

  makers.ladrillos = () => {
    const g = new THREE.Group(), bricks = []; let ball = { x: 0, y: 0, vx: 0, vy: 0, on: true }, px = 0, lives = 3, lvl = 1, bspd = 1.7;
    const paddle = new THREE.Mesh(BOX, lam(0x35c2ff, 0.6)); paddle.scale.set(0.7, 0.07, 0.07); g.add(paddle);
    const bm = new THREE.Mesh(SPH, lam(0xffffff, 0.8)); bm.scale.setScalar(0.065); g.add(bm);
    const frameL = new THREE.Mesh(BOX, bas(0xffffff, 0.35)), frameR = new THREE.Mesh(BOX, bas(0xffffff, 0.35)), frameT = new THREE.Mesh(BOX, bas(0xffffff, 0.35)); g.add(frameL, frameR, frameT);
    const W = () => F.hw * 0.66, Ht = () => F.hh * 0.88;
    function build() {
      for (const b of bricks) g.remove(b.m); bricks.length = 0; const w = W(), cols = 8, bw = (w * 2) / cols;
      for (let r = 0; r < 5; r++) for (let c = 0; c < cols; c++) { const m = new THREE.Mesh(BOX, lam(COLORS[r], 0.3)); m.scale.set(bw * 0.9, 0.12, 0.08); m.position.set(-w + bw * (c + 0.5), Ht() * 0.9 - r * 0.15, 0); g.add(m); bricks.push({ m, bw }); }
      frameL.position.set(-w - 0.03, 0, 0); frameL.scale.set(0.02, Ht() * 2, 0.04); frameR.position.set(w + 0.03, 0, 0); frameR.scale.copy(frameL.scale); frameT.position.set(0, Ht() + 0.03, 0); frameT.scale.set(w * 2 + 0.08, 0.02, 0.04);
    }
    function serve() { ball.on = true; ball.vx = ball.vy = 0; }
    return {
      g, reset() { lives = 3; lvl = 1; bspd = 1.7; px = 0; S.score = 0; build(); serve(); },
      update(dt) {
        const w = W(), top = Ht(), py = -Ht() * 0.9; const h0 = H[0];
        if (h0) px += (clamp(h0.x, -w + 0.35, w - 0.35) - px) * Math.min(1, dt * 14);
        paddle.position.set(px, py, 0);
        if (ball.on) { ball.x = px; ball.y = py + 0.11; if (h0 && h0.sp > 0.3 || (h0 && Math.random() < dt * 0.6)) { ball.on = false; ball.vx = rnd(-0.6, 0.6); ball.vy = bspd; } }
        else {
          ball.x += ball.vx * dt; ball.y += ball.vy * dt;
          if (ball.x < -w + 0.065) { ball.x = -w + 0.065; ball.vx = Math.abs(ball.vx); } if (ball.x > w - 0.065) { ball.x = w - 0.065; ball.vx = -Math.abs(ball.vx); } if (ball.y > top - 0.065) { ball.y = top - 0.065; ball.vy = -Math.abs(ball.vy); }
          if (ball.vy < 0 && ball.y < py + 0.11 && ball.y > py - 0.04 && Math.abs(ball.x - px) < 0.4) { const o = (ball.x - px) / 0.35; const sp = Math.hypot(ball.vx, ball.vy); ball.vx = o * sp * 0.8; ball.vy = Math.sqrt(Math.max(0.1, sp * sp - ball.vx * ball.vx)); tone(300, 0.05, 'square', 0.1); }
          for (let i = bricks.length - 1; i >= 0; i--) {
            const b = bricks[i], p = b.m.position;
            if (Math.abs(ball.x - p.x) < b.bw * 0.45 + 0.06 && Math.abs(ball.y - p.y) < 0.06 + 0.065) {
              if (Math.abs(ball.x - p.x) / (b.bw * 0.45 + 0.06) > Math.abs(ball.y - p.y) / 0.125) ball.vx = -ball.vx; else ball.vy = -ball.vy;
              X.add(10); burst(p.x, p.y, 0.1, b.m.material.color.getHex(), 5, 1); tone(500 + (4 - Math.round((top * 0.9 - p.y) / 0.15)) * 60, 0.06, 'triangle', 0.1); g.remove(b.m); bricks.splice(i, 1); break;
            }
          }
          if (ball.y < py - 0.3) { lives--; tone(110, 0.3, 'sawtooth', 0.15, 0, -60); serve(); if (lives <= 0) X.end('¡Sin vidas!'); }
          if (!bricks.length) { lvl++; bspd = Math.min(3.0, bspd + 0.25); build(); serve(); X.add(50); flashLvl(); }
        }
        bm.position.set(ball.x, ball.y, 0);
        X.info('Vidas ' + Math.max(0, lives) + '   Nivel ' + lvl);
      },
    };
    function flashLvl() { big('Nivel ' + lvl, '#fff'); setTimeout(() => big(''), 1100); }
  };

  // ====================================================== marco comun
  let cur = null, curId = '', cdT = 0, cdN = 3;
  const made = {};
  function select(id) {
    const gi = GAME_LIST.find((q) => q.id === id) || GAME_LIST[0];
    if (cur) cur.g.visible = false;
    curId = gi.id; if (!made[curId]) { made[curId] = makers[curId](); group.add(made[curId].g); }
    cur = made[curId]; S.id = gi.id; S.name = gi.name; S.how = gi.how; S.best = bests[gi.id] || 0;
  }
  function place() {
    const D = 1.5, vh = Math.tan(centerCam.fov * Math.PI / 360) * D;
    F.hh = vh * 0.78; F.hw = Math.min(vh * Math.max(0.9, centerCam.aspect) * 0.56, 1.6);
    const f = new THREE.Vector3(); centerCam.getWorldDirection(f); f.y = 0; if (f.lengthSq() < 1e-4) f.set(0, 0, -1); f.normalize();
    group.position.copy(eye).addScaledVector(f, D).addScaledVector(new THREE.Vector3(-f.z, 0, f.x), 0.28); group.position.y = eye.y; group.rotation.set(0, Math.atan2(-f.x, -f.z), 0); group.updateMatrixWorld(true);
  }
  function restart() {
    place(); S.score = 0; S.msg = ''; S.left = 0; S._l = 0; S.state = cur && curId === 'piano' ? 'play' : 'count'; cdT = 3; cdN = 3; S.best = bests[curId] || 0; prevH = []; H = [];
    if (cur) { cur.g.visible = true; cur.reset(); if (curId === 'piano') { S.state = 'play'; big(''); if (cur.start) cur.start(); } }
    bump();
  }
  return {
    S, group, bump,
    list: GAME_LIST,
    select,
    enter() { group.visible = true; restart(); },
    exit() { group.visible = false; if (cur) cur.g.visible = false; big(''); for (const o of orbs) o.visible = false; },
    restart,
    update(dt, now, inp) {
      if (!cur) return; dt = Math.min(dt, 0.05); if (dt <= 0) return;
      readHands(dt, inp); partsUpdate(dt);
      if (S.state === 'count') {
        cdT -= dt; const n = Math.ceil(cdT); if (n !== cdN && n > 0) { cdN = n; tone(440, 0.1, 'sine', 0.12); bump(); }
        S.count = Math.max(1, n); big(String(S.count), '#fff');
        if (cdT <= 0) { S.state = 'play'; big('¡Ya!', '#8dff9a'); setTimeout(() => { if (S.state === 'play') big(''); }, 700); if (cur.start) cur.start(); tone(880, 0.2, 'sine', 0.14); bump(); }
        return;
      }
      if (S.state === 'play') {
        cur.update(dt, now);
        if (S.left > 0 && Math.abs(S.left - (S._l || 0)) > 0.24) { S._l = S.left; bump(); }
        if (S.state === 'over') { big(S.msg || '¡Fin!', '#ffe27a'); }
      }
    },
  };
}
