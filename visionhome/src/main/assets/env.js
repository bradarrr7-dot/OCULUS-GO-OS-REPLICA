// Fondos 3D hechos con formas simples (sin imagenes): se ven en lugar de la camara.
import * as THREE from './lib/three.module.min.js';

const matCache = new Map();
function M(col, emissive) {
  const k = col + '|' + (emissive || 0);
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshLambertMaterial({ color: col, emissive: emissive ? col : 0x000000, side: THREE.FrontSide }));
  return matCache.get(k);
}
function add(g, geo, col, x, y, z, o = {}) {
  const m = new THREE.Mesh(geo, o.mat || M(col, o.glow));
  m.position.set(x, y, z);
  if (o.ry) m.rotation.y = o.ry; if (o.rx) m.rotation.x = o.rx; if (o.rz) m.rotation.z = o.rz;
  if (o.sx) m.scale.set(o.sx, o.sy || o.sx, o.sz || o.sx);
  g.add(m); return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);
const sph = (r, s = 14) => new THREE.SphereGeometry(r, s, Math.max(6, s >> 1));
const cone = (r, h, s = 10) => new THREE.ConeGeometry(r, h, s);
function skyTex(top, mid, bot) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, top); g.addColorStop(0.5, mid); g.addColorStop(1, bot); x.fillStyle = g; x.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function skyDome(g, top, mid, bot, r = 50) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ map: skyTex(top, mid, bot), side: THREE.BackSide, depthWrite: false, fog: false }));
  m.renderOrder = -5; g.add(m); return m;
}
function checker(a, b, n) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = a; x.fillRect(0, 0, 128, 128); x.fillStyle = b; x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(n, n); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function planks() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  for (let i = 0; i < 8; i++) { x.fillStyle = ['#a8743c', '#b98650', '#9c6a36', '#b17c46'][i % 4]; x.fillRect(0, i * 32, 256, 31); x.fillStyle = 'rgba(60,30,10,0.35)'; x.fillRect(0, i * 32 + 31, 256, 1); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function art(seed) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 160; const x = c.getContext('2d');
  let s = seed * 9301 + 49297; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  x.fillStyle = ['#f4ead5', '#1e2a44', '#f2d9c4', '#d8e6da'][seed % 4]; x.fillRect(0, 0, 128, 160);
  for (let i = 0; i < 7; i++) { x.fillStyle = `hsl(${Math.floor(r() * 360)},70%,${40 + r() * 25}%)`; x.beginPath(); if (i % 2) x.arc(r() * 128, r() * 160, 12 + r() * 34, 0, 6.3); else x.rect(r() * 90, r() * 120, 18 + r() * 50, 14 + r() * 50); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function room(g, w, h, d, floorMat, wallCol, ceilCol) {
  add(g, new THREE.PlaneGeometry(w, d), 0, 0, -1.6, 0, { mat: floorMat, rx: -Math.PI / 2 });
  add(g, new THREE.PlaneGeometry(w, d), ceilCol, 0, h - 1.6, 0, { rx: Math.PI / 2 });
  const wm = M(wallCol);
  add(g, new THREE.PlaneGeometry(w, h), 0, 0, h / 2 - 1.6, -d / 2, { mat: wm });
  add(g, new THREE.PlaneGeometry(w, h), 0, 0, h / 2 - 1.6, d / 2, { mat: wm, ry: Math.PI });
  add(g, new THREE.PlaneGeometry(d, h), 0, -w / 2, h / 2 - 1.6, 0, { mat: wm, ry: Math.PI / 2 });
  add(g, new THREE.PlaneGeometry(d, h), 0, w / 2, h / 2 - 1.6, 0, { mat: wm, ry: -Math.PI / 2 });
}
function tree(g, x, z, s = 1, col = 0x2f8f3a) {
  add(g, cyl(0.12 * s, 0.17 * s, 1.5 * s, 7), 0x6b4a2b, x, -1.6 + 0.75 * s, z);
  add(g, cone(0.9 * s, 1.6 * s, 8), col, x, -1.6 + 2.1 * s, z);
  add(g, cone(0.7 * s, 1.3 * s, 8), col + 0x081408, x, -1.6 + 2.8 * s, z);
}
function cloud(g, x, y, z, s) {
  [[0, 0, 0, 1], [1, 0.1, 0.2, 0.8], [-1, 0, -0.1, 0.8], [0.4, 0.5, 0, 0.7]].forEach(([dx, dy, dz, k]) => add(g, sph(1, 8), 0xffffff, x + dx * s, y + dy * s, z + dz * s, { sx: s * k, sy: s * k * 0.6, sz: s * k, mat: new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }) }));
}
const lightAmb = (g, col, k) => g.add(new THREE.AmbientLight(col, k));
const lightDir = (g, col, k, x, y, z) => { const l = new THREE.DirectionalLight(col, k); l.position.set(x, y, z); g.add(l); };

export const ENVS = [
  { name: 'Sala', build(g, S) {
    S.bg = 0x201a16;
    lightAmb(g, 0xfff1de, 1.0); lightDir(g, 0xffffff, 0.8, 2, 4, 3);
    room(g, 9, 3.4, 9, new THREE.MeshLambertMaterial({ map: planks() }), 0xe9dccb, 0xf6f0e8);
    add(g, cyl(2.0, 2.0, 0.02, 24), 0x7a8fb8, 0.2, -1.59, -1.2);
    add(g, box(2.6, 0.5, 1.0), 0x5d6b8a, 0.2, -1.35, -3.4); add(g, box(2.6, 0.7, 0.25), 0x56637f, 0.2, -1.0, -3.8);
    add(g, box(0.5, 0.45, 0.9), 0x5d6b8a, -1.3, -1.37, -3.4); add(g, box(0.5, 0.45, 0.9), 0x5d6b8a, 1.7, -1.37, -3.4);
    add(g, box(1.4, 0.07, 0.8), 0x7b5230, 0.2, -1.2, -1.8); [[-0.6, -1.5], [1.0, -1.5], [-0.6, -2.1], [1.0, -2.1]].forEach(([dx, dz]) => add(g, box(0.07, 0.4, 0.07), 0x5a3a20, dx + 0.1, -1.42, dz + 0.2 - 0.2));
    add(g, cyl(0.12, 0.12, 0.15, 10), 0xffcf70, 0.2, -1.1, -1.8, { glow: true });
    add(g, box(2.2, 1.25, 0.08), 0x101216, 0.2, 0.05, -4.43); add(g, box(2.1, 1.15, 0.02), 0x1a2740, 0.2, 0.05, -4.38, { glow: true });
    add(g, box(0.05, 1.5, 1.8), 0xbfe3ff, -4.45, 0.3, 1.2, { glow: true });
    add(g, cyl(0.04, 0.04, 1.6, 6), 0x333333, 3.4, -0.8, -2.6); add(g, cone(0.35, 0.35, 12), 0xffd58a, 3.4, 0.1, -2.6, { glow: true });
    add(g, cyl(0.2, 0.15, 0.4, 10), 0xb5623c, -3.3, -1.4, -3.6); [0, 1, 2, 3, 4].forEach((i) => add(g, sph(0.34, 8), 0x2f8f3a, -3.3 + Math.sin(i * 1.7) * 0.2, -0.9 + i * 0.12, -3.6 + Math.cos(i * 1.7) * 0.2));
    [[-2.6, 0.5], [3.4, 0.6]].forEach(([x, k], i) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.0), new THREE.MeshBasicMaterial({ map: art(i + 1) })); p.position.set(x, 0.4, -4.45); g.add(p); });
  } },
  { name: 'Museo', build(g, S) {
    S.bg = 0x15171c;
    lightAmb(g, 0xf0f0ff, 1.05); lightDir(g, 0xffffff, 0.7, 1, 5, 2);
    room(g, 16, 6, 16, new THREE.MeshLambertMaterial({ map: checker('#e8e6e1', '#9a978f', 8) }), 0xefebe3, 0xffffff);
    add(g, box(6, 0.05, 1.2), 0xffffff, 0, 4.3, 0, { glow: true });
    const shapes = [new THREE.TorusKnotGeometry(0.28, 0.09, 64, 8), sph(0.35, 16), new THREE.IcosahedronGeometry(0.38, 0), new THREE.OctahedronGeometry(0.4, 0)];
    [[-3.4, -3.2], [0, -4], [3.4, -3.2], [-3.4, 3.2], [3.4, 3.2], [0, 4.4]].forEach(([x, z], i) => {
      add(g, box(0.9, 1.1, 0.9), 0xdad7d0, x, -1.05, z); const o = add(g, shapes[i % 4], [0xc8963e, 0x4c7fd1, 0xc0453f, 0x3fae86][i % 4], x, -0.1, z); o.userData.spin = 0.4 + i * 0.1; S.spin.push(o);
      const sp = new THREE.PointLight(0xfff2d6, 0.9, 5); sp.position.set(x, 1.6, z); g.add(sp);
    });
    for (let i = 0; i < 5; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.75), new THREE.MeshBasicMaterial({ map: art(i + 3) })); p.position.set(-5 + i * 2.5, 0.7, -7.9); g.add(p); add(g, box(1.55, 1.9, 0.05), 0x3a2a18, -5 + i * 2.5, 0.7, -7.95); }
    for (let i = 0; i < 4; i++) { const p = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.75), new THREE.MeshBasicMaterial({ map: art(i + 9) })); p.position.set(-7.9, 0.7, -4 + i * 2.7); p.rotation.y = Math.PI / 2; g.add(p); }
    add(g, box(2.6, 0.45, 0.8), 0x8b5a2b, -2, -1.38, 1.6); add(g, box(2.6, 0.45, 0.8), 0x8b5a2b, 2, -1.38, 1.6);
  } },
  { name: 'Parque', build(g, S) {
    S.bg = 0x7ec8ff; S.fog = [0xbfe6ff, 22, 55];
    skyDome(g, '#4f9cff', '#9fd4ff', '#eaf6ff');
    lightAmb(g, 0xffffff, 0.95); lightDir(g, 0xfff4d6, 0.9, 5, 8, 3);
    add(g, new THREE.CircleGeometry(60, 28), 0x58b04a, 0, -1.6, 0, { rx: -Math.PI / 2 });
    add(g, new THREE.PlaneGeometry(2.2, 40), 0xd8c9a0, 0, -1.59, -8, { rx: -Math.PI / 2 });
    add(g, new THREE.CircleGeometry(5, 24), 0x3f9fd6, 9, -1.58, -3, { rx: -Math.PI / 2 });
    for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 8 + (i * 7) % 18; tree(g, Math.cos(a) * r, Math.sin(a) * r, 0.9 + (i % 4) * 0.25, [0x2f8f3a, 0x3da34a, 0x24783a][i % 3]); }
    add(g, box(1.6, 0.08, 0.5), 0x8b5a2b, -2.2, -1.1, -3.2); add(g, box(1.6, 0.5, 0.06), 0x8b5a2b, -2.2, -0.85, -3.45); [-2.9, -1.5].forEach((x) => add(g, box(0.06, 0.5, 0.4), 0x333333, x, -1.35, -3.2));
    [[-6, 14, -22, 2.6], [8, 12, -26, 3.2], [20, 16, 6, 2.8], [-18, 13, 10, 2.4]].forEach(([x, y, z, s]) => cloud(g, x, y, z, s));
    add(g, sph(2.2, 14), 0xfff3b0, -14, 22, -30, { mat: new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false }) });
  } },
  { name: 'Playa', build(g, S) {
    S.bg = 0x8fd3ff; S.fog = [0xd9f1ff, 30, 70];
    skyDome(g, '#2f86ea', '#8fd0ff', '#fff0d8', 60);
    lightAmb(g, 0xffffff, 1.0); lightDir(g, 0xffe9c4, 0.9, -4, 7, -5);
    add(g, new THREE.CircleGeometry(70, 28), 0xe8d29a, 0, -1.6, 0, { rx: -Math.PI / 2 });
    const sea = add(g, new THREE.PlaneGeometry(140, 60), 0x1fa6d9, 0, -1.55, -42, { rx: -Math.PI / 2 }); S.sea = sea;
    add(g, new THREE.PlaneGeometry(140, 4), 0xdff6ff, 0, -1.54, -13, { rx: -Math.PI / 2 });
    [[4, -5], [-6, -2], [9, 3]].forEach(([x, z], i) => { add(g, cyl(0.06, 0.1, 3.4, 7), 0x7a5a38, x, 0.1, z, { rz: 0.12 * (i - 1) }); for (let k = 0; k < 6; k++) add(g, new THREE.PlaneGeometry(2.2, 0.5), 0x2f9a4a, x + Math.cos(k) * 0.8, 1.9, z + Math.sin(k) * 0.8, { ry: -k, rx: -0.5, mat: new THREE.MeshLambertMaterial({ color: 0x2f9a4a, side: THREE.DoubleSide }) }); });
    add(g, cyl(0.03, 0.03, 2.2, 6), 0xdddddd, -2, -0.5, -2.6); add(g, cone(1.5, 0.55, 12), 0xff5a5a, -2, 0.7, -2.6); add(g, cone(1.0, 0.4, 12), 0xffffff, -2, 0.85, -2.6, { sx: 0.2 });
    add(g, box(1.1, 0.12, 2.0), 0x3f7fd9, 1.5, -1.5, -2.8); add(g, box(1.1, 0.12, 2.0), 0xff8c42, -3.8, -1.5, -1);
    [[-8, 12, -24, 2.8], [10, 14, -30, 3.2], [24, 13, -10, 2.6]].forEach(([x, y, z, s]) => cloud(g, x, y, z, s));
    add(g, sph(2.4, 14), 0xfff3b0, -16, 20, -34, { mat: new THREE.MeshBasicMaterial({ color: 0xfff3b0, fog: false }) });
  } },
  { name: 'Espacio', build(g, S) {
    S.bg = 0x02030a;
    lightAmb(g, 0x8890b8, 0.9); lightDir(g, 0xffffff, 1.0, 5, 3, 4);
    const N = 1500, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, r = Math.sqrt(1 - u * u), d = 40 + Math.random() * 10; pos[i * 3] = r * Math.cos(a) * d; pos[i * 3 + 1] = u * d; pos[i * 3 + 2] = r * Math.sin(a) * d; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, sizeAttenuation: false, fog: false })));
    const pl = add(g, sph(5, 24), 0xd9824a, -12, 3, -26); S.spin.push(pl); pl.userData.spin = 0.03;
    const ring = add(g, new THREE.RingGeometry(7, 10, 40), 0xe8c9a0, -12, 3, -26, { rx: 1.2, mat: new THREE.MeshBasicMaterial({ color: 0xe8c9a0, side: THREE.DoubleSide, transparent: true, opacity: 0.7 }) });
    add(g, sph(1.6, 16), 0xb8c4d8, 14, 6, -20); add(g, sph(3.2, 20), 0x3a6fd8, 20, -5, -30);
    add(g, cyl(3.2, 3.6, 0.3, 28), 0x30364a, 0, -1.8, 0); add(g, new THREE.RingGeometry(3.4, 3.6, 40), 0x6fd2ff, 0, -1.64, 0, { rx: -Math.PI / 2, mat: new THREE.MeshBasicMaterial({ color: 0x6fd2ff, side: THREE.DoubleSide }) });
    [[-6, 2, -14, 0x6a3fd9], [8, -3, -22, 0xd93f8a], [0, 8, -30, 0x3fd9c9]].forEach(([x, y, z, c]) => add(g, sph(6, 8), c, x, y, z, { mat: new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.12, depthWrite: false, fog: false }) }));
  } },
];

export function createEnvs(scene) {
  const groups = [];
  let cur = -1;
  const S = { spin: [] };
  function show(i) {
    for (const g of groups) if (g) g.visible = false;
    cur = i;
    if (i < 0) { scene.background = null; scene.fog = null; return; }
    if (!groups[i]) { const g = new THREE.Group(); g.userData.S = { spin: [] }; ENVS[i].build(g, g.userData.S); scene.add(g); groups[i] = g; }
    const g = groups[i], s = g.userData.S; g.visible = true;
    scene.background = new THREE.Color(s.bg || 0x000000);
    scene.fog = s.fog ? new THREE.Fog(s.fog[0], s.fog[1], s.fog[2]) : null;
  }
  function update(dt, now) {
    if (cur < 0) return;
    const s = groups[cur].userData.S;
    for (const o of s.spin) o.rotation.y += dt * (o.userData.spin || 0.3);
    if (s.sea) s.sea.position.y = -1.55 + Math.sin(now / 900) * 0.03;
  }
  return { show, update, get cur() { return cur; }, count: ENVS.length, name: (i) => (i < 0 ? 'Cámara' : ENVS[i].name) };
}
