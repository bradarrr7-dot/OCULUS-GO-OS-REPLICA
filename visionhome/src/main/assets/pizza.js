// Pizzeria en realidad aumentada: colocas la mesa, el horno y la ventana de clientes (planos de ARCore) y cocinas.
import * as THREE from './lib/three.module.min.js';
import { sfx, Music, audio } from './audio.js';

const TOP = 0.80;                     // altura de la mesa
const R_FLAT = 0.30;                  // radio de la masa estirada
const BAKE_S = 10;
const ORDERS = ['pepperoni', 'margarita', 'queso'];
const ONAME = { pepperoni: 'Pepperoni', margarita: 'Margarita', queso: 'Queso' };
const SAUCE_NEED = 0.6, CHEESE_NEED = 0.45, PEP_NEED = 5, BAS_NEED = 3;
const rnd = (a, b) => a + Math.random() * (b - a);
const M = (c, o) => new THREE.MeshLambertMaterial(Object.assign({ color: c }, o || {}));

function labelTex(text, w, h, bg) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.beginPath(); x.roundRect ? x.roundRect(2, 2, w - 4, h - 4, h / 3) : x.rect(2, 2, w - 4, h - 4); x.fill(); }
  x.fillStyle = '#fff'; x.font = '700 ' + Math.floor(h * 0.5) + 'px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; return t;
}

function drawPizzaIcon(x, cx, cy, r, kind) {
  x.fillStyle = '#d9a85c'; x.beginPath(); x.arc(cx, cy, r, 0, 6.3); x.fill();
  x.fillStyle = '#c8321f'; x.beginPath(); x.arc(cx, cy, r * 0.86, 0, 6.3); x.fill();
  x.fillStyle = '#f7d77a'; x.beginPath(); x.arc(cx, cy, r * 0.74, 0, 6.3); x.fill();
  if (kind === 'pepperoni') { x.fillStyle = '#a82820'; [[-0.35, -0.2], [0.3, -0.3], [0, 0.1], [-0.25, 0.4], [0.4, 0.35]].forEach((p) => { x.beginPath(); x.arc(cx + p[0] * r, cy + p[1] * r, r * 0.17, 0, 6.3); x.fill(); }); }
  if (kind === 'margarita') { x.fillStyle = '#2f9a3a'; [[-0.3, -0.2], [0.3, -0.1], [0, 0.35]].forEach((p) => { x.beginPath(); x.ellipse(cx + p[0] * r, cy + p[1] * r, r * 0.2, r * 0.11, 0.6, 0, 6.3); x.fill(); }); }
}

function newPizza() {
  const N = 256;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
  const p = { base: mk(), sauce: mk(), cheese: mk(), comp: mk(), knead: 0, stage: 0, sauceCov: 0, cheeseCov: 0, pep: 0, bas: 0, baked: 0, dirty: true, wob: 0 };
  const bx = p.base.getContext('2d');
  bx.fillStyle = '#d6a95e'; bx.fillRect(0, 0, N, N);
  bx.fillStyle = '#ecd29c'; bx.beginPath(); bx.arc(N / 2, N / 2, N * 0.455, 0, 6.3); bx.fill();
  for (let i = 0; i < 160; i++) { bx.fillStyle = 'rgba(190,150,80,' + rnd(0.04, 0.12) + ')'; bx.beginPath(); bx.arc(rnd(20, N - 20), rnd(20, N - 20), rnd(1.5, 4), 0, 6.3); bx.fill(); }
  p.G = 20; p.sCells = new Uint8Array(400); p.cCells = new Uint8Array(400);
  p.inCells = []; for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) { const u = (i + 0.5) / 10 - 1, v = (j + 0.5) / 10 - 1; if (Math.hypot(u, v) < 0.86) p.inCells.push(j * 20 + i); }
  p.tex = new THREE.CanvasTexture(p.comp); p.tex.minFilter = THREE.LinearFilter; p.tex.generateMipmaps = false;
  const g = new THREE.Group(); p.group = g;
  p.body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), M(0xeacf98)); g.add(p.body);
  p.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshLambertMaterial({ map: p.tex })); p.disc.rotation.x = -Math.PI / 2; p.disc.visible = false; g.add(p.disc);
  p.proxy = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.16, 16), new THREE.MeshBasicMaterial({ visible: false })); p.proxy.position.y = 0.05; p.proxy.userData.pick = 'dough'; g.add(p.proxy);
  shape(p); recomp(p);
  return p;
}
function shape(p) {
  const k = Math.min(1, p.knead), r = 0.09 + (R_FLAT - 0.09) * k, h = 0.10 - 0.082 * k, w = 1 + Math.sin(p.wob * 14) * 0.06 * Math.min(1, p.wob * 3);
  p.body.scale.set(r * w, h, r / w); p.body.position.y = h;
  p.disc.scale.setScalar(R_FLAT * 0.97); p.disc.position.y = 0.0183 * 2 + 0.002; p.discTop = p.disc.position.y;
  p.disc.visible = p.stage >= 1;
}
function recomp(p) {
  const N = 256, c = p.comp.getContext('2d');
  c.save(); c.clearRect(0, 0, N, N); c.beginPath(); c.arc(N / 2, N / 2, N / 2, 0, 6.3); c.clip();
  c.drawImage(p.base, 0, 0);
  c.save(); c.beginPath(); c.arc(N / 2, N / 2, N * 0.43, 0, 6.3); c.clip(); c.drawImage(p.sauce, 0, 0); c.drawImage(p.cheese, 0, 0); c.restore();
  if (p.baked > 0) {
    c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.55 * p.baked; c.fillStyle = '#d98e3a'; c.fillRect(0, 0, N, N);
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 0.5 * p.baked; c.strokeStyle = '#8a4a14'; c.lineWidth = 16; c.beginPath(); c.arc(N / 2, N / 2, N * 0.47, 0, 6.3); c.stroke();
    c.globalAlpha = 0.28 * p.baked; c.fillStyle = '#7a3c10'; for (let i = 0; i < 26; i++) { c.beginPath(); c.arc(rnd(40, N - 40), rnd(40, N - 40), rnd(2, 6), 0, 6.3); c.fill(); }
  }
  c.restore(); p.tex.needsUpdate = true; p.dirty = false;
}
const cvXY = (p, lx, lz) => [(lx / (R_FLAT * 0.97) * 0.5 + 0.5) * 256, (lz / (R_FLAT * 0.97) * 0.5 + 0.5) * 256];
function cover(p, cells, lx, lz, rad) {
  const rr = rad / (R_FLAT * 0.97);
  for (const idx of p.inCells) {
    const i = idx % 20, j = (idx / 20) | 0, u = (i + 0.5) / 10 - 1, v = (j + 0.5) / 10 - 1;
    if (Math.hypot(u - lx / (R_FLAT * 0.97), v - lz / (R_FLAT * 0.97)) < rr) cells[idx] = 1;
  }
  let s = 0; for (const idx of p.inCells) s += cells[idx];
  return s / p.inCells.length;
}
function paintSauce(p, lx, lz) {
  const c = p.sauce.getContext('2d'), [x, y] = cvXY(p, lx, lz);
  c.fillStyle = 'rgba(196,42,28,0.92)'; c.beginPath(); c.arc(x, y, 256 * 0.05 / (R_FLAT * 0.97) * 0.5 * 1.1, 0, 6.3); c.fill();
  c.fillStyle = 'rgba(150,25,18,0.35)'; c.beginPath(); c.arc(x + 2, y + 2, 5, 0, 6.3); c.fill();
  p.sauceCov = cover(p, p.sCells, lx, lz, 0.05); p.dirty = true;
}
function paintCheese(p, lx, lz) {
  const c = p.cheese.getContext('2d'), [x, y] = cvXY(p, lx, lz);
  for (let i = 0; i < 7; i++) { c.fillStyle = Math.random() < 0.5 ? 'rgba(250,225,130,0.95)' : 'rgba(255,240,170,0.95)'; c.fillRect(x + rnd(-14, 14), y + rnd(-14, 14), rnd(5, 10), rnd(2, 4)); }
  p.cheeseCov = cover(p, p.cCells, lx, lz, 0.05); p.dirty = true;
}

export function createPizza(env) {
  const { scene, eye, mkRay, flash } = env;
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  group.add(new THREE.HemisphereLight(0xffffff, 0x6a6258, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.3); sun.position.set(1.5, 4, 2); group.add(sun);
  const S = { phase: 'mesa', score: 0, served: 0, order: 'pepperoni', hold: null, version: 0, music: true, planes: 0, msg: '' };
  const bump = () => { S.version++; };
  const phase = (p) => { S.phase = p; if (env.onPhase) env.onPhase(p); };
  const ray = new THREE.Raycaster();
  const music = new Music();

  // ---------------- construccion de los objetos
  const tableG = new THREE.Group(), ovenG = new THREE.Group(), winG = new THREE.Group();
  const pickables = [];
  const addPick = (parent, id, geo, pos, rot) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false })); m.position.set(pos[0], pos[1], pos[2]); if (rot) m.rotation.set(rot[0], rot[1], rot[2]); m.userData.pick = id; parent.add(m); pickables.push(m); return m; };
  const wood = M(0x9a6a3a), woodD = M(0x6e4a28), steel = M(0xb9bec6), white = M(0xf2f2f2);
  const box = (g, w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); return m; };
  const cyl = (g, r, h, mat, x, y, z, seg) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg || 12), mat); m.position.set(x, y, z); g.add(m); return m; };

  // mesa
  box(tableG, 2.0, 0.05, 0.9, wood, 0, TOP - 0.025, 0);
  [[-0.95, -0.4], [0.95, -0.4], [-0.95, 0.4], [0.95, 0.4]].forEach((p) => box(tableG, 0.06, TOP - 0.05, 0.06, woodD, p[0], (TOP - 0.05) / 2, p[1]));
  box(tableG, 1.9, 0.03, 0.8, woodD, 0, 0.22, 0);
  const SP = { sauce: [-0.85, -0.22], cheese: [-0.52, -0.22], pep: [0.52, -0.22], bas: [0.85, -0.22], dough: [0, -0.05] };
  {   // salsa
    cyl(tableG, 0.11, 0.09, white, SP.sauce[0], TOP + 0.045, SP.sauce[1]); cyl(tableG, 0.095, 0.01, M(0xc62a1c), SP.sauce[0], TOP + 0.088, SP.sauce[1]);
    addPick(tableG, 'sauce', new THREE.CylinderGeometry(0.14, 0.14, 0.25, 8), [SP.sauce[0], TOP + 0.1, SP.sauce[1]]);
    // queso
    const cb = box(tableG, 0.16, 0.08, 0.11, M(0xf3d36b), SP.cheese[0], TOP + 0.04, SP.cheese[1]); cb.rotation.y = 0.3;
    for (let i = 0; i < 4; i++) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), M(0xd9b44a)); h.position.set(SP.cheese[0] + rnd(-0.06, 0.06), TOP + 0.082, SP.cheese[1] + rnd(-0.04, 0.04)); tableG.add(h); }
    addPick(tableG, 'cheese', new THREE.BoxGeometry(0.24, 0.2, 0.22), [SP.cheese[0], TOP + 0.09, SP.cheese[1]]);
    // pepperoni
    cyl(tableG, 0.14, 0.012, white, SP.pep[0], TOP + 0.006, SP.pep[1], 24);
    for (let i = 0; i < 8; i++) { const s = cyl(tableG, 0.045, 0.006, M(0xb3322a), SP.pep[0] + rnd(-0.06, 0.06), TOP + 0.016 + i * 0.006, SP.pep[1] + rnd(-0.06, 0.06), 16); s.rotation.y = rnd(0, 3); }
    addPick(tableG, 'pep', new THREE.CylinderGeometry(0.14, 0.14, 0.12, 8), [SP.pep[0], TOP + 0.06, SP.pep[1]]);
    // albahaca
    cyl(tableG, 0.14, 0.012, white, SP.bas[0], TOP + 0.006, SP.bas[1], 24);
    for (let i = 0; i < 9; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(1, 7, 4), M(0x2f9a3a)); l.scale.set(0.05, 0.006, 0.03); l.position.set(SP.bas[0] + rnd(-0.07, 0.07), TOP + 0.017 + i * 0.004, SP.bas[1] + rnd(-0.06, 0.06)); l.rotation.y = rnd(0, 3); tableG.add(l); }
    addPick(tableG, 'bas', new THREE.CylinderGeometry(0.14, 0.14, 0.12, 8), [SP.bas[0], TOP + 0.06, SP.bas[1]]);
    addPick(tableG, 'table', new THREE.BoxGeometry(2.0, 0.12, 0.9), [0, TOP - 0.02, 0]);
  }
  const doughSpot = new THREE.Vector3(SP.dough[0], TOP, SP.dough[1]);
  // pala (se mueve sola)
  const palaG = new THREE.Group();
  { const head = cyl(palaG, 0.33, 0.012, steel, 0, 0.006, 0, 36); box(palaG, 0.04, 0.03, 0.7, woodD, 0, 0.02, 0.5); head.userData.k = 1;
    palaG.userData.pickProxy = addPick(palaG, 'pala', new THREE.BoxGeometry(0.7, 0.2, 1.4), [0, 0.05, 0.35]); }
  scene.add(palaG); group.add(palaG);
  // utensilios en mano
  const ladle = new THREE.Group(); { cyl(ladle, 0.05, 0.04, steel, 0, 0, 0, 14); box(ladle, 0.02, 0.02, 0.28, woodD, 0, 0.02, 0.17); cyl(ladle, 0.042, 0.01, M(0xc62a1c), 0, 0.02, 0, 14); } ladle.visible = false; group.add(ladle);
  const grater = new THREE.Group(); { box(grater, 0.12, 0.2, 0.012, steel, 0, 0, 0).rotation.x = -0.35; const gt = box(grater, 0.12, 0.012, 0.07, woodD, 0, -0.1, 0.03); void gt; } grater.visible = false; group.add(grater);
  const cheeseH = box(group, 0.14, 0.07, 0.1, M(0xf3d36b), 0, 0, 0); cheeseH.visible = false;
  const slice = cyl(group, 0.04, 0.006, M(0xb3322a), 0, 0, 0, 16); slice.visible = false;
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 7, 4), M(0x2f9a3a)); leaf.scale.set(0.055, 0.006, 0.033); leaf.visible = false; group.add(leaf);

  // horno
  box(ovenG, 1.1, 1.0, 0.8, M(0x8a3b2a), 0, 0.5, 0); box(ovenG, 1.16, 0.08, 0.86, M(0x5b2a20), 0, 1.03, 0);
  { const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 1.1, 12, 1, false, 0, Math.PI), M(0x7a3326)); dome.rotation.z = Math.PI / 2; dome.rotation.y = 0; dome.position.set(0, 1.07, 0); dome.rotation.x = 0; ovenG.add(dome); }
  cyl(ovenG, 0.07, 0.4, M(0x444444), 0.35, 1.5, -0.1, 12);
  box(ovenG, 0.78, 0.36, 0.02, M(0x161616), 0, 0.55, 0.405);
  const glow = box(ovenG, 0.7, 0.3, 0.02, new THREE.MeshBasicMaterial({ color: 0x331a0a }), 0, 0.55, 0.412);
  const ovenSlot = new THREE.Vector3(0, 0.44, 0.2);
  addPick(ovenG, 'oven', new THREE.BoxGeometry(1.1, 1.0, 0.8), [0, 0.5, 0]);
  const oven = { pizza: null, t: 0, done: false };

  // ventana de clientes
  const winPanel = box(winG, 1.3, 1.0, 0.02, M(0x1d2430), 0, 0, 0);
  box(winG, 1.5, 0.1, 0.1, wood, 0, 0.55, 0.04); box(winG, 1.5, 0.1, 0.1, wood, 0, -0.55, 0.04);
  box(winG, 0.1, 1.2, 0.1, wood, -0.7, 0, 0.04); box(winG, 0.1, 1.2, 0.1, wood, 0.7, 0, 0.04);
  for (let i = 0; i < 10; i++) { const s = box(winG, 0.15, 0.1, 0.34, i % 2 ? white : M(0xd8362a), -0.675 + i * 0.15, 0.68, 0.14); s.rotation.x = 0.35; }
  box(winG, 1.6, 0.06, 0.4, wood, 0, -0.62, 0.22);
  addPick(winG, 'window', new THREE.BoxGeometry(1.5, 1.3, 0.6), [0, 0, 0.2]);
  void winPanel;
  const cust = { g: new THREE.Group(), base: 0, state: 'out', t: 0 };
  {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.24, 0.45, 10), M(0x3a7bd5)); body.position.y = 0.22; cust.g.add(body); cust.body = body;
    cust.head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), M(0xf0c8a0)); cust.head.position.y = 0.58; cust.g.add(cust.head);
    cust.hair = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 5, 0, 6.3, 0, 1.4), M(0x4a2c18)); cust.hair.position.y = 0.6; cust.g.add(cust.hair);
    [-0.05, 0.05].forEach((x) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), M(0x111111)); e.position.set(x, 0.6, 0.125); cust.g.add(e); });
    cust.mouth = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.008, 6, 12, Math.PI), M(0x7a2020)); cust.mouth.position.set(0, 0.54, 0.13); cust.mouth.rotation.z = Math.PI; cust.g.add(cust.mouth);
    cust.g.position.set(0, -0.52, 0.12); cust.g.scale.setScalar(0.001); winG.add(cust.g);
  }
  const bubCv = document.createElement('canvas'); bubCv.width = 400; bubCv.height = 200;
  const bubTex = new THREE.CanvasTexture(bubCv); bubTex.minFilter = THREE.LinearFilter;
  const bubble = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), new THREE.MeshBasicMaterial({ map: bubTex, transparent: true, depthWrite: false }));
  bubble.position.set(0.42, 0.25, 0.2); bubble.renderOrder = 6; bubble.visible = false; winG.add(bubble);
  function drawBubble(txt, kind, sub) {
    const x = bubCv.getContext('2d'); x.clearRect(0, 0, 400, 200);
    x.fillStyle = txt ? (sub === 'bad' ? '#ffe3e0' : sub === 'ok' ? '#e3ffe6' : '#ffffff') : '#fff'; x.strokeStyle = '#222'; x.lineWidth = 6;
    x.beginPath(); x.roundRect ? x.roundRect(6, 6, 388, 170, 40) : x.rect(6, 6, 388, 170); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(60, 170); x.lineTo(30, 198); x.lineTo(110, 172); x.fill();
    if (kind) drawPizzaIcon(x, 90, 92, 60, kind);
    x.fillStyle = '#222'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '700 ' + (kind ? 46 : 40) + 'px system-ui, sans-serif'; x.fillText(txt, kind ? 275 : 200, 92);
    if (kind && !sub) { x.font = '500 28px system-ui, sans-serif'; x.fillText('Quiero una', 275, 36); }
    bubTex.needsUpdate = true;
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex('x', 256, 64, 'rgba(0,0,0,0.6)'), depthTest: false, transparent: true }));
  sprite.scale.set(0.34, 0.085, 1); sprite.renderOrder = 9; sprite.visible = false; group.add(sprite); let spriteTxt = '';
  function setSprite(txt, pos) {
    if (!txt) { sprite.visible = false; return; }
    if (txt !== spriteTxt) { spriteTxt = txt; sprite.material.map = labelTex(txt, 256, 64, 'rgba(0,0,0,0.6)'); sprite.material.needsUpdate = true; }
    sprite.position.copy(pos); sprite.visible = true;
  }
  [tableG, ovenG, winG].forEach((g) => { g.visible = false; group.add(g); });
  function ghost(g, on) {
    g.traverse((o) => {
      if (!o.isMesh || !o.material || !o.material.visible || o.material.map === bubTex) return;
      if (!o.userData.o) o.userData.o = { t: o.material.transparent, op: o.material.opacity };
      o.material.transparent = on || o.userData.o.t; o.material.opacity = on ? 0.5 : o.userData.o.op; o.material.needsUpdate = true;
    });
  }

  // ---------------- planos (ARCore) y apuntado
  function floorY() {
    let y = null; for (const p of env.planes()) if (p.type === 0 && (y === null || p.c.y < y)) y = p.c.y;
    return y === null ? { y: -1.45, real: false } : { y, real: true };
  }
  let fbWall = null;
  function pointFloor(rr) {
    const f = floorY(), d = rr.direction;
    if (d.y > -0.03) return null;
    const t = (f.y - rr.origin.y) / d.y; if (t < 0.4 || t > 8) return null;
    return { p: rr.at(t, new THREE.Vector3()), real: f.real };
  }
  function pointWall(rr) {
    let best = null;
    for (const p of env.planes()) {
      if (p.type !== 1) continue;
      const dn = p.n.dot(rr.direction); if (Math.abs(dn) < 0.05) continue;
      const t = p.n.dot(p.c.clone().sub(rr.origin)) / dn; if (t < 0.4 || t > 6) continue;
      const q = rr.at(t, new THREE.Vector3());
      if (q.distanceTo(p.c) > Math.max(p.ex, p.ez) * 0.5 + 0.6) continue;
      if (!best || t < best.t) best = { t, p: q, n: p.n.clone(), real: true };
    }
    if (!best) {
      if (!fbWall) { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(env.centerCam.quaternion); f.y = 0; f.normalize(); fbWall = { c: eye.clone().addScaledVector(f, 2.6), n: f.clone().negate() }; }
      const dn = fbWall.n.dot(rr.direction); if (Math.abs(dn) < 0.05) return null;
      const t = fbWall.n.dot(fbWall.c.clone().sub(rr.origin)) / dn; if (t < 0.4 || t > 8) return null;
      best = { t, p: rr.at(t, new THREE.Vector3()), n: fbWall.n.clone(), real: false };
    }
    if (best.n.dot(eye.clone().sub(best.p)) < 0) best.n.negate();
    const fy = floorY().y; best.p.y = Math.max(best.p.y, fy + 1.15);
    return best;
  }
  const faceEye = (g) => { const p = g.position; g.rotation.set(0, Math.atan2(eye.x - p.x, eye.z - p.z), 0); };

  // ---------------- juego
  let tp = null, palaPizza = null, tablePos = new THREE.Vector3(), prevPinch = false, lastDuo = -1, rub = { acc: 0, prev: new THREE.Vector3(), has: false };
  const flying = [], shreds = [], fading = [];
  const shredGeo = new THREE.BoxGeometry(0.014, 0.004, 0.006), shredMat = M(0xfbe48a);
  let nextCust = 0, custMood = '', graterPos = new THREE.Vector3(), cheesePos = new THREE.Vector3(), lastGrate = 0, holdSince = 0;
  const wp = (g, local) => g.localToWorld(local.clone());
  function palaRest() {
    palaG.position.copy(wp(tableG, new THREE.Vector3(1.25, 0.36, 0.1))); palaG.rotation.set(-Math.PI / 2, tableG.rotation.y, 0, 'YXZ'); palaG.rotation.y = tableG.rotation.y;
    palaG.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0, 'XYZ')).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tableG.rotation.y));
  }
  function newDough() {
    tp = newPizza(); group.add(tp.group); tp.group.position.copy(wp(tableG, doughSpot)); tp.group.rotation.y = tableG.rotation.y; pickables.push(tp.proxy); bump();
  }
  function dropPick(pz) { const i = pickables.indexOf(pz.proxy); if (i >= 0) pickables.splice(i, 1); }
  function spawnCustomer() {
    S.order = ORDERS[(Math.random() * 3) | 0];
    cust.body.material.color.setHSL(Math.random(), 0.55, 0.5); cust.head.material.color.setHSL(rnd(0.05, 0.1), 0.5, rnd(0.45, 0.8)); cust.hair.material.color.setHSL(rnd(0.05, 0.12), 0.5, rnd(0.08, 0.4));
    cust.state = 'in'; cust.t = 0; custMood = ''; drawBubble(ONAME[S.order], S.order); bump();
  }
  function palaHeadWorld() { return palaG.localToWorld(new THREE.Vector3(0, 0.03, 0)); }
  function matches(pz) {
    const o = S.order;
    if (o === 'pepperoni') return pz.pep >= PEP_NEED && pz.bas === 0;
    if (o === 'margarita') return pz.bas >= BAS_NEED && pz.pep === 0;
    return pz.pep === 0 && pz.bas === 0;
  }
  function deliver(pz) {
    if (cust.state !== 'wait') { flash('Esperá al cliente', 1500); return false; }
    if (pz.baked < 1) { flash('Esa pizza está cruda: pasala por el horno', 2500); return false; }
    if (!matches(pz)) {
      sfx.bad(); custMood = 'bad'; cust.t = 0; drawBubble('¡Esa no es la mía!', null, 'bad');
      flash('No es lo que pidió: quiere ' + ONAME[S.order], 3500);
      setTimeout(() => { if (cust.state === 'wait') drawBubble(ONAME[S.order], S.order); }, 2200);
      return false;
    }
    sfx.good(); S.score += 100; S.served++; custMood = 'ok'; cust.t = 0; cust.state = 'happy'; drawBubble('¡Gracias!', null, 'ok');
    flying.push({ pz, t: 0 }); bump();
    return true;
  }
  const hint = (t) => { flash(t, 3200); };
  // punto de la mesa hacia el que apunta la mano (sobre el plano de la mesa); la altura extra solo se suma al dibujo
  function handBase(nx, ny, baseY, out) {
    const rr = mkRay(nx, ny);
    if (rr.direction.y < -0.03) { const t = (baseY - rr.origin.y) / rr.direction.y; if (t > 0.3 && t < 9) return rr.at(t, out); }
    const hx = rr.direction.x, hz = rr.direction.z, hl = Math.hypot(hx, hz) || 1;
    out.set(rr.origin.x + hx / hl * 2.5, baseY, rr.origin.z + hz / hl * 2.5); return out;
  }
  // igual que handBase pero con la profundidad comprimida alrededor de la masa: vista desde lejos la mesa es muy rasante y
  // un pequeno movimiento de la mano la correria muchos centimetros hacia adelante o atras
  let holdPos = new THREE.Vector3();
  function handTable(nx, ny, baseY, out) {
    handBase(nx, ny, baseY, out);
    const pv = tp ? tp.group.position : wp(tableG, doughSpot);
    const dx = pv.x - eye.x, dz = pv.z - eye.z, hl = Math.hypot(dx, dz) || 1, hx = dx / hl, hz = dz / hl;
    const elev = Math.max(0.05, (eye.y - baseY) / Math.hypot(hl, eye.y - baseY)), sc = Math.min(1, Math.max(0.3, elev * 2));
    const ox = out.x - pv.x, oz = out.z - pv.z, dep = ox * hx + oz * hz;
    out.x = pv.x + ox - hx * dep * (1 - sc); out.z = pv.z + oz - hz * dep * (1 - sc);
    return out;
  }
  function pickHit(rr) {
    ray.set(rr.origin, rr.direction);
    const list = pickables.filter((m) => !(S.hold === 'pala' && m.userData.pick === 'pala') && m.parent);
    const hits = ray.intersectObjects(list, false);
    return hits.length ? { id: hits[0].object.userData.pick, point: hits[0].point, obj: hits[0].object } : null;
  }
  const NAMES = { sauce: 'Salsa', cheese: 'Queso', pep: 'Pepperoni', bas: 'Albahaca', pala: 'Pala', dough: 'Masa', oven: 'Horno', window: 'Ventana', table: '' };

  function setHold(h) {
    S.hold = h; holdSince = performance.now();
    ladle.visible = h === 'sauce'; slice.visible = h === 'pep'; leaf.visible = h === 'bas';
    grater.visible = cheeseH.visible = h === 'cheese'; rub.has = false;
    if (h === 'pala') { palaG.userData.held = true; } else if (palaG.userData.held) { palaG.userData.held = false; if (!palaPizza) palaRest(); }
    bump();
  }
  function localOnDough(pz, wpos) { const l = pz.group.worldToLocal(wpos.clone()); return l; }

  function handleClick(hit, rr) {
    const id = hit && hit.id, h = S.hold;
    if (!h) {
      if (id === 'sauce') { if (!tp || tp.stage < 1) return hint('Primero amasá la masa'); setHold('sauce'); sfx.pick(); hint('Mové la mano sobre la masa para esparcir la salsa. Clic para soltar'); }
      else if (id === 'cheese') { if (!tp || tp.stage < 2) return hint(tp && tp.stage === 1 ? 'Primero esparcí la salsa por la masa' : 'Primero amasá la masa'); setHold('cheese'); sfx.pick(); hint('Queso en tu mano derecha y rallador en la izquierda. Rallá sobre la masa. Clic para soltar'); }
      else if (id === 'pep' || id === 'bas') { if (!tp || tp.stage < 3) return hint('Primero la salsa y el queso'); setHold(id); sfx.pick(); hint('Clic sobre la masa para poner. Clic afuera para soltar'); }
      else if (id === 'pala') { setHold('pala'); sfx.pick(); hint('Con la pala: clic en la masa lista para levantarla, y clic en el horno'); }
      else if (id === 'dough') hint(tp && tp.stage === 0 ? 'Amasá con las dos manos en gesto OK: sepáralas y júntalas' : 'Usá la pala para levantar la pizza');
      else if (id === 'oven') hint(oven.pizza ? 'Agarrá la pala para sacar la pizza' : 'Agarrá la pala y traé una pizza lista');
      else if (id === 'window') hint('Entregá la pizza cocida usando la pala');
      return;
    }
    if (h === 'sauce' || h === 'cheese') { setHold(null); sfx.drop(); return; }
    if (h === 'pep' || h === 'bas') {
      if (tp && tp.stage >= 3) {
        const l = localOnDough(tp, holdPos), d = Math.hypot(l.x, l.z);
        if (d < R_FLAT * 0.9) {
          const cnt = h === 'pep' ? tp.pep : tp.bas; if (cnt >= 14) return hint('Ya tiene suficiente');
          const m = h === 'pep' ? new THREE.Mesh(slice.geometry, slice.material) : new THREE.Mesh(leaf.geometry, leaf.material);
          if (h === 'bas') m.scale.copy(leaf.scale);
          m.position.set(l.x, tp.discTop + 0.005, l.z); m.rotation.y = rnd(0, 6.3); tp.group.add(m);
          if (h === 'pep') tp.pep++; else tp.bas++; sfx.place(); bump(); return;
        }
      }
      const far = !tp || Math.hypot(localOnDough(tp, holdPos).x, localOnDough(tp, holdPos).z) > R_FLAT * 1.5;
      if (far) { setHold(null); sfx.drop(); } else hint('Poné ' + (h === 'pep' ? 'el pepperoni' : 'la albahaca') + ' sobre la masa (clic lejos de la masa para soltar)');
      return;
    }
    if (h === 'pala') {
      if (!palaPizza) {
        if (id === 'dough' && tp) {
          if (tp.stage < 3) return hint(tp.stage === 0 ? 'Todavía hay que amasar' : tp.stage === 1 ? 'Falta esparcir la salsa' : 'Falta el queso');
          palaPizza = tp; dropPick(tp); tp = null; palaG.attach(palaPizza.group); palaPizza.group.position.set(0, 0.02, 0); palaPizza.group.rotation.set(0, 0, 0); palaPizza.group.scale.setScalar(0.9);
          sfx.pick(); setTimeout(() => { if (!tp && S.phase === 'juego') newDough(); }, 900); hint('Ahora clic en el horno'); bump();
        } else if (id === 'oven') {
          if (!oven.pizza) return hint('El horno está vacío');
          if (!oven.done) return hint('Todavía se está cocinando');
          palaPizza = oven.pizza; oven.pizza = null; oven.done = false; palaG.attach(palaPizza.group); palaPizza.group.position.set(0, 0.02, 0); palaPizza.group.rotation.set(0, 0, 0); palaPizza.group.scale.setScalar(0.9);
          sfx.pick(); hint('¡Lista! Clic en la ventana para entregarla'); bump();
        } else { setHold(null); sfx.drop(); }
      } else {
        if (id === 'oven') {
          if (oven.pizza) return hint('El horno está ocupado');
          if (palaPizza.baked >= 1) return hint('Esa ya está cocida: llevala a la ventana');
          oven.pizza = palaPizza; oven.t = 0; oven.done = false; ovenG.attach(palaPizza.group); palaPizza.group.position.copy(ovenSlot); palaPizza.group.rotation.set(0, 0, 0); palaPizza.group.scale.setScalar(0.85); palaPizza = null;
          sfx.place(); hint('Se cocina en ' + BAKE_S + ' segundos'); bump();
        } else if (id === 'window') { if (deliver(palaPizza)) { palaPizza = null; } }
        else if (id === 'table' && !tp && palaPizza.baked < 1) { tp = palaPizza; palaPizza = null; group.attach(tp.group); tp.group.position.copy(wp(tableG, doughSpot)); tp.group.rotation.set(0, tableG.rotation.y, 0); tp.group.scale.setScalar(1); pickables.push(tp.proxy); sfx.drop(); bump(); }
        else hint('Con la pizza en la pala: clic en el horno o en la ventana');
      }
    }
  }

  // ---------------- actualizacion
  function update(dt, now, inp) {
    const click = inp.pinch && !prevPinch && !inp.overUI && !inp.duo; prevPinch = inp.pinch;
    const rr = inp.vis ? mkRay(inp.x, inp.y) : null;
    if (S.phase === 'mesa' || S.phase === 'horno' || S.phase === 'ventana') return placing(rr, click);

    // cliente
    cust.t += dt;
    if (cust.state === 'in') { const k = Math.min(1, cust.t / 0.6), e = 1 - Math.pow(1 - k, 3); cust.g.scale.setScalar(0.001 + e * 0.999); cust.g.position.y = -0.52 + (1 - e) * -0.1; bubble.visible = k > 0.7; if (k >= 1) { cust.state = 'wait'; sfx.ding(); } }
    else if (cust.state === 'wait') { cust.g.position.y = -0.52 + Math.sin(now / 600) * 0.008; cust.head.rotation.z = custMood === 'bad' ? Math.sin(now / 70) * 0.18 * Math.max(0, 1 - cust.t * 0.6) : 0; }
    else if (cust.state === 'happy') { cust.g.position.y = -0.52 + Math.abs(Math.sin(cust.t * 8)) * 0.07 * Math.max(0, 1 - cust.t / 1.8); if (cust.t > 2) { cust.state = 'out'; cust.t = 0; } }
    else if (cust.state === 'out') { const k = Math.min(1, cust.t / 0.5); cust.g.scale.setScalar(Math.max(0.001, 1 - k)); bubble.visible = false; if (k >= 1) { cust.state = 'gone'; nextCust = now + 900; } }
    else if (cust.state === 'gone' && now > nextCust) spawnCustomer();

    // pizza entregada (se desliza al mostrador y desaparece)
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i]; f.t += dt;
      if (f.t === dt) { winG.attach(f.pz.group); f.pz.group.position.set(0, -0.6, 0.25); f.pz.group.rotation.set(-0.25, 0, 0); f.pz.group.scale.setScalar(0.5); }
      if (f.t > 2.2) { winG.remove(f.pz.group); flying.splice(i, 1); }
    }

    // pizza de la mesa
    if (tp) {
      if (tp.wob > 0) { tp.wob = Math.max(0, tp.wob - dt); shape(tp); }
      if (tp.dirty) recomp(tp);
    }
    for (const pz of [palaPizza, oven.pizza]) if (pz && pz.dirty) recomp(pz);
    // horno
    if (oven.pizza && !oven.done) {
      oven.t += dt; { const b0 = Math.floor(oven.pizza.baked * 20); oven.pizza.baked = Math.min(1, oven.t / BAKE_S); if (Math.floor(oven.pizza.baked * 20) !== b0) oven.pizza.dirty = true; } glow.material.color.setHex(0xff6a1a);
      if (oven.t >= BAKE_S) { oven.done = true; oven.pizza.baked = 1; sfx.ding(); flash('¡Pizza lista! Sacala con la pala', 4000); bump(); }
    } else if (!oven.pizza) glow.material.color.setHex(0x331a0a);
    else glow.material.color.setHex(0xff9a3a);

    // amasar con las dos manos
    if (tp && tp.stage === 0 && !S.hold) {
      if (inp.duo) {
        if (lastDuo >= 0) {
          const dd = Math.abs(inp.duoDist - lastDuo);
          if (dd < 0.6) { tp.knead = Math.min(1, tp.knead + dd * 1.6); tp.wob = 0.35; shape(tp); if (dd > 0.004 && now - lastGrate > 220) { lastGrate = now; sfx.drop(); } }
          if (tp.knead >= 1) { tp.stage = 1; tp.knead = 1; shape(tp); sfx.good(); hint('¡Masa lista! Ahora agarrá la salsa'); bump(); }
          else bump();
        }
        lastDuo = inp.duoDist;
      } else lastDuo = -1;
    } else lastDuo = -1;

    // objetos en mano
    const topY = tableG.position.y + TOP;
    let hoverId = null, hoverPos = null;
    if (rr) {
      const hit = pickHit(rr);
      if (hit && NAMES[hit.id]) { hoverId = hit.id; hoverPos = hit.point.clone().add(new THREE.Vector3(0, 0.22, 0)); }
      if (click) handleClick(hit, rr);
    }
    setSprite(hoverId && !S.hold ? NAMES[hoverId] : '', hoverPos || sprite.position);
    const pt = new THREE.Vector3(); const yaw = tableG.rotation.y;
    if (S.hold && rr) {
      if (S.hold === 'sauce') {
        handTable(inp.x, inp.y, topY, pt); holdPos.copy(pt); ladle.position.copy(pt); ladle.position.y += 0.1; ladle.rotation.set(0, yaw, 0);
        if (tp && tp.stage >= 1) {
          const l = localOnDough(tp, pt);
          if (Math.hypot(l.x, l.z) < R_FLAT * 0.95) { const lp = tp.lastP; if (!lp || Math.hypot(l.x - lp.x, l.z - lp.z) > 0.02) { paintSauce(tp, l.x, l.z); tp.lastP = { x: l.x, z: l.z }; if (now - lastGrate > 160) { lastGrate = now; sfx.drop(); } } }
          if (tp.stage === 1 && tp.sauceCov >= SAUCE_NEED) { tp.stage = 2; sfx.good(); hint('¡Salsa lista! Dejala y agarrá el queso'); bump(); }
        }
      } else if (S.hold === 'pep' || S.hold === 'bas') {
        handTable(inp.x, inp.y, topY, pt); holdPos.copy(pt); (S.hold === 'pep' ? slice : leaf).position.set(pt.x, pt.y + 0.12, pt.z);
      } else if (S.hold === 'pala') {
        handBase(inp.x, inp.y, topY, pt); palaG.position.set(pt.x, pt.y + 0.14, pt.z); palaG.rotation.set(0, yaw, 0); palaG.quaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
      } else if (S.hold === 'cheese') {
        const hs = inp.hands || [];
        if (hs.length >= 2) { handTable(hs[0].x, hs[0].y, topY, graterPos); graterPos.y += 0.3; handTable(hs[1].x, hs[1].y, topY, cheesePos); cheesePos.y += 0.24; }
        else {
          if (!rub.has) { graterPos.set(tp ? tp.group.position.x : 0, topY + 0.3, tp ? tp.group.position.z + 0.0 : 0); }
          handTable(inp.x, inp.y, topY, cheesePos); cheesePos.y += 0.24;
        }
        grater.position.copy(graterPos); grater.rotation.set(0, yaw, 0); cheeseH.position.copy(cheesePos); cheeseH.rotation.set(0, yaw + 0.3, 0);
        const rel = cheesePos.clone().sub(graterPos);
        if (rub.has && rel.length() < 0.3) {
          const mv = rel.distanceTo(rub.prev);
          if (mv < 0.35) { rub.acc += mv; while (rub.acc > 0.06) {
            rub.acc -= 0.06;
            for (let i = 0; i < 2; i++) { const s = new THREE.Mesh(shredGeo, shredMat); s.position.copy(graterPos).add(new THREE.Vector3(rnd(-0.1, 0.1), -0.1, rnd(-0.09, 0.09))); s.userData.v = new THREE.Vector3(rnd(-0.03, 0.03), 0, rnd(-0.03, 0.03)); group.add(s); shreds.push(s); }
            if (now - lastGrate > 90) { lastGrate = now; sfx.grate(); }
          } }
        }
        rub.prev.copy(rel); rub.has = true;
      }
    } else if (S.hold === 'pala') { /* sin mano a la vista: la pala se queda */ }
    // rallado cayendo
    for (let i = shreds.length - 1; i >= 0; i--) {
      const s = shreds[i], v = s.userData.v; v.y -= 2.2 * dt; s.position.addScaledVector(v, dt); s.rotation.x += dt * 5;
      if (s.position.y <= topY + 0.025) {
        if (tp && tp.stage >= 2 && S.hold !== 'pala') {
          const l = localOnDough(tp, s.position);
          if (Math.hypot(l.x, l.z) < R_FLAT * 0.93) { paintCheese(tp, l.x, l.z); if (tp.stage === 2 && tp.cheeseCov >= CHEESE_NEED) { tp.stage = 3; sfx.good(); hint('¡Queso listo! Agregá ingredientes o agarrá la pala'); bump(); } }
        }
        group.remove(s); shreds.splice(i, 1);
      }
    }
    // la pala vacia o con pizza sigue a la mano; sin sujetar vuelve a su lugar
    if (S.hold !== 'pala' && !palaG.userData.held && !palaPizza) { /* en reposo */ }
    if (S.hold !== 'pala' && palaPizza) { setHold('pala'); }
  }

  // ---------------- colocacion en AR
  let ghostObj = null, ghostOk = false, ghostN = null;
  function placing(rr, click) {
    const ph = S.phase, g = ph === 'mesa' ? tableG : ph === 'horno' ? ovenG : winG;
    if (!ghostObj || ghostObj !== g) { ghostObj = g; g.visible = true; ghost(g, true); }
    ghostOk = false;
    if (rr) {
      const hit = ph === 'ventana' ? pointWall(rr) : pointFloor(rr);
      if (hit) {
        ghostOk = true; g.position.copy(hit.p);
        if (ph === 'ventana') { g.lookAt(hit.p.clone().add(hit.n)); ghostN = hit.n; } else faceEye(g);
        g.visible = true;
      } else g.visible = false;
    }
    S.planes = env.planes().length;
    if (click && ghostOk) {
      ghost(g, false); sfx.place(); ghostObj = null;
      if (ph === 'mesa') { tablePos.copy(g.position); phase('horno'); flash('Mesa colocada. Ahora apuntá al piso y poné el horno', 4000); }
      else if (ph === 'horno') { phase('ventana'); fbWall = null; flash('Horno colocado. Apuntá a una pared y poné la ventana de clientes', 5000); }
      else { phase('juego'); startGame(); }
      bump();
    }
  }
  function startGame() {
    palaRest(); newDough(); tableG.updateMatrixWorld(true);
    cust.state = 'gone'; nextCust = performance.now() + 700; cust.g.scale.setScalar(0.001);
    flash('¡A cocinar! Sin límite de tiempo: el cliente espera', 4500);
    if (S.music) music.start();
    bump();
  }

  function resetAll() {
    if (tp) { group.remove(tp.group); dropPick(tp); tp = null; }
    if (palaPizza) { palaG.remove(palaPizza.group); palaPizza = null; }
    if (oven.pizza) { ovenG.remove(oven.pizza.group); oven.pizza = null; } oven.done = false; oven.t = 0;
    for (const s of shreds) group.remove(s); shreds.length = 0;
    for (const f of flying) winG.remove(f.pz.group); flying.length = 0;
    setHold(null); ladle.visible = slice.visible = leaf.visible = grater.visible = cheeseH.visible = false;
    cust.state = 'out'; cust.g.scale.setScalar(0.001); bubble.visible = false;
    for (const g of [tableG, ovenG, winG]) { g.visible = false; ghost(g, false); }
    palaG.position.set(0, -50, 0); ghostObj = null; fbWall = null; music.stop();
  }
  return {
    S, group, update, bump, music,
    enter() { audio(); resetAll(); group.visible = true; phase('mesa'); S.score = 0; S.served = 0; prevPinch = true; lastDuo = -1; bump(); },
    exit() { resetAll(); group.visible = false; S.phase = 'mesa'; },
    replace() { resetAll(); phase('mesa'); flash('Apuntá al piso y poné la mesa', 3500); bump(); },
    toggleMusic() { S.music = !S.music; if (S.phase === 'juego') { if (S.music) music.start(); else music.stop(); } bump(); },
    stepText() {
      if (S.phase === 'mesa') return 'Apuntá al piso (mové la cabeza para que se detecte) y hacé clic para poner la MESA';
      if (S.phase === 'horno') return 'Apuntá al piso y hacé clic para poner el HORNO';
      if (S.phase === 'ventana') return 'Apuntá a una pared y hacé clic para poner la VENTANA de clientes';
      if (S.hold === 'cheese') return 'Rallá el queso sobre la masa moviendo la mano derecha contra el rallador (clic para soltar)';
      if (S.hold === 'sauce') return 'Esparcí la salsa moviendo la mano sobre la masa (clic para soltar)';
      if (!tp) return palaPizza ? (palaPizza.baked >= 1 ? 'Llevala a la ventana: clic en la ventana' : 'Clic en el horno para meter la pizza') : oven.pizza ? (oven.done ? 'Sacá la pizza con la pala' : 'Cocinando...') : 'Preparando masa...';
      if (tp.stage === 0) return 'Amasá: las dos manos con el gesto OK, separalas y juntalas. Acercate caminando a la mesa si la ves muy lejos';
      if (tp.stage === 1) return 'Agarrá la salsa (clic) y esparcila sobre la masa';
      if (tp.stage === 2) return 'Agarrá el queso (clic) y rallalo sobre la masa';
      return 'Agregá pepperoni o albahaca si hace falta y agarrá la pala para llevarla al horno. Tip: caminá hacia la mesa para trabajar más cómodo';
    },
    pickAt(nx, ny) { const h = pickHit(mkRay(nx, ny)); return h && h.id; },
    info() { return { tp, palaPizza, oven, cust, orderName: ONAME[S.order], cov: tp ? [tp.sauceCov, tp.cheeseCov] : null }; },
    debug: { tableG, ovenG, winG, palaG, get tp() { return tp; }, oven, cust, ghost, pickables, SP },
  };
}
