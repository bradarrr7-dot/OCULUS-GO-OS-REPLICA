// Dibujo en el aire: mantene el gesto OK y mueve la mano; menu lateral con pinceles, tamano y color.
import * as THREE from './lib/three.module.min.js';

export const BRUSHES = [
  { id: 'liso', name: 'Liso', kind: 'tube', r: 1, mat: 'lambert' },
  { id: 'fino', name: 'Fino', kind: 'tube', r: 0.4, mat: 'lambert' },
  { id: 'grueso', name: 'Grueso', kind: 'tube', r: 2.2, mat: 'lambert' },
  { id: 'neon', name: 'Neón', kind: 'tube', r: 0.8, mat: 'additive', glow: true },
  { id: 'arcoiris', name: 'Arcoíris', kind: 'tube', r: 1, mat: 'basic', rainbow: true },
  { id: 'cinta', name: 'Cinta', kind: 'tube', r: 1.1, mat: 'lambert', wide: 4 },
  { id: 'humo', name: 'Humo', kind: 'tube', r: 2.8, mat: 'smoke' },
  { id: 'puntos', name: 'Puntos', kind: 'points', tex: 'dot', gap: 2.2, sz: 1.6 },
  { id: 'estrellas', name: 'Estrellas', kind: 'points', tex: 'star', gap: 3.5, sz: 3.2 },
  { id: 'rociador', name: 'Rociador', kind: 'points', tex: 'dot', gap: 0.7, sz: 0.55, scatter: 3.2 },
  { id: 'luz', name: 'Luz', kind: 'tube', r: 0.35, mat: 'additive', glow: true, white: true },
  { id: 'cristal', name: 'Cristal', kind: 'tube', r: 1.4, mat: 'glass' },
  { id: 'gotas', name: 'Gotas', kind: 'points', tex: 'dot', gap: 4.5, sz: 2.6 },
  { id: 'fuego', name: 'Fuego', kind: 'points', tex: 'soft', gap: 0.9, sz: 3.4, scatter: 1.6, fire: true, additive: true },
  { id: 'metal', name: 'Metal', kind: 'tube', r: 1.2, mat: 'phong' },
  { id: 'rayo', name: 'Rayo', kind: 'tube', r: 0.3, mat: 'additive', glow: true, white: true, jitter: 0.012 },
  { id: 'hilo', name: 'Hilo', kind: 'tube', r: 0.16, mat: 'basic' },
  { id: 'borrador', name: 'Borrador', kind: 'eraser' },
];
export const PER_PAGE = 9;

export function hsv(h, s, v) {
  const c = new THREE.Color(); c.setHSL(0, 0, 0);
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const m = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][((i % 6) + 6) % 6];
  c.setRGB(m[0], m[1], m[2]); return c;
}
const radius = (s01) => 0.003 + s01 * s01 * 0.04;

function dotTexture(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  if (kind === 'star') {
    x.fillStyle = '#fff'; x.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 11 : 28; x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
    x.closePath(); x.fill();
  } else {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 30);
    if (kind === 'soft') { g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); }
    else { g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.82, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); }
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c); return t;
}

class Tube {
  constructor(sides, max, mat, wide) {
    this.S = sides; this.max = max; this.wide = wide || 1;
    this.pos = new Float32Array(max * sides * 3); this.nor = new Float32Array(max * sides * 3); this.col = new Float32Array(max * sides * 3);
    const idx = [];
    for (let i = 0; i < max - 1; i++) for (let j = 0; j < sides; j++) {
      const a = i * sides + j, b = i * sides + (j + 1) % sides, c = (i + 1) * sides + j, d = (i + 1) * sides + (j + 1) % sides;
      idx.push(a, c, b, b, c, d);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(idx); this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false;
    this.n = new THREE.Vector3(); this.t = new THREE.Vector3(); this.b = new THREE.Vector3(); this.tmp = new THREE.Vector3();
  }
  update(pts, rad, cols) {
    const m = Math.min(pts.length, this.max), S = this.S, t = this.t, n = this.n, b = this.b;
    if (m < 2) { this.geo.setDrawRange(0, 0); return; }
    for (let i = 0; i < m; i++) {
      const a = pts[Math.max(0, i - 1)], c = pts[Math.min(m - 1, i + 1)];
      t.subVectors(c, a); if (t.lengthSq() < 1e-12) t.set(0, 0, -1); t.normalize();
      if (i === 0) { n.set(0, 1, 0); if (Math.abs(t.y) > 0.9) n.set(1, 0, 0); n.addScaledVector(t, -n.dot(t)).normalize(); }
      else { n.addScaledVector(t, -n.dot(t)); if (n.lengthSq() < 1e-10) n.set(1, 0, 0).addScaledVector(t, -t.x); n.normalize(); }
      b.crossVectors(t, n);
      const r = rad[i], cc = cols[i];
      for (let j = 0; j < S; j++) {
        const ang = j / S * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang), k = (i * S + j) * 3;
        const nx = n.x * ca + b.x * sa, ny = n.y * ca + b.y * sa, nz = n.z * ca + b.z * sa;
        const rw = r * (ca * ca > 0.5 ? this.wide : 1);
        this.pos[k] = pts[i].x + (n.x * ca * (this.wide > 1 ? this.wide : 1) + b.x * sa) * r;
        this.pos[k + 1] = pts[i].y + (n.y * ca * (this.wide > 1 ? this.wide : 1) + b.y * sa) * r;
        this.pos[k + 2] = pts[i].z + (n.z * ca * (this.wide > 1 ? this.wide : 1) + b.z * sa) * r;
        void rw;
        this.nor[k] = nx; this.nor[k + 1] = ny; this.nor[k + 2] = nz;
        this.col[k] = cc.r; this.col[k + 1] = cc.g; this.col[k + 2] = cc.b;
      }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.normal.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
    this.geo.setDrawRange(0, (m - 1) * S * 6);
  }
  dispose() { this.geo.dispose(); }
}

export function createDraw(env) {
  const { scene, centerCam } = env;
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  group.add(new THREE.HemisphereLight(0xffffff, 0x667080, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(2, 5, 3); group.add(sun);

  const tex = { dot: dotTexture('dot'), star: dotTexture('star'), soft: dotTexture('soft') };
  const mats = {
    lambert: () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    phong: () => new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, shininess: 120, specular: 0xffffff }),
    basic: () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    additive: () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.95 }),
    glow: () => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.28 }),
    smoke: () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.22, depthWrite: false }),
    glass: () => new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.45, shininess: 150, specular: 0xffffff, depthWrite: false }),
  };

  const S = { page: 0, brush: 0, size: 0.32, h: 0.6, s: 0.9, v: 1, history: [], clearArm: 0, version: 0 };
  const strokes = [];
  let cur = null, prevPinch = false, penDist = 1.0, hs0 = 0.2, lastPt = new THREE.Vector3(), smooth = new THREE.Vector3(), haveSmooth = false, lastKey = '';
  const tip = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }));
  tip.visible = false; tip.renderOrder = 4; group.add(tip);
  const color = () => hsv(S.h, S.s, S.v);
  function bump() { S.version++; }

  function newStroke(p) {
    const br = BRUSHES[S.brush], st = { br, color: color(), r: radius(S.size), pts: [p.clone()], rad: [], cols: [], layers: [], pointsGeo: null };
    const t = new THREE.Group(); st.group = t; group.add(t);
    if (br.kind === 'tube') {
      const wide = br.wide || 1, sides = 8, max = 1600;
      const main = new Tube(sides, max, mats[br.mat](), wide); t.add(main.mesh); st.layers.push(main);
      if (br.glow) { const o = new Tube(sides, max, mats.glow(), 1); o.mesh.scale.setScalar(1); t.add(o.mesh); st.layers.push({ tube: o, outer: true }); }
    } else if (br.kind === 'points') {
      const max = 4000, g = new THREE.BufferGeometry();
      st.ppos = new Float32Array(max * 3); st.pcol = new Float32Array(max * 3); st.pn = 0; st.pmax = max;
      g.setAttribute('position', new THREE.BufferAttribute(st.ppos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(st.pcol, 3).setUsage(THREE.DynamicDrawUsage));
      g.setDrawRange(0, 0);
      const m = new THREE.PointsMaterial({ size: st.r * 2 * br.sz, sizeAttenuation: true, map: tex[br.tex], transparent: true, alphaTest: 0.05, vertexColors: true, depthWrite: false, blending: br.additive ? THREE.AdditiveBlending : THREE.NormalBlending });
      const pts = new THREE.Points(g, m); pts.frustumCulled = false; t.add(pts); st.pointsGeo = g; st.pointsMesh = pts;
    }
    strokes.push(st); return st;
  }

  function addPoint(st, p) {
    const br = st.br;
    if (br.kind === 'points') {
      const n = st.pn; if (n >= st.pmax) return;
      const q = p.clone();
      if (br.scatter) q.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(st.r * br.scatter));
      st.ppos[n * 3] = q.x; st.ppos[n * 3 + 1] = q.y; st.ppos[n * 3 + 2] = q.z;
      let c = st.color;
      if (br.fire) c = new THREE.Color().setHSL(0.02 + Math.random() * 0.1, 1, 0.5 + Math.random() * 0.15);
      st.pcol[n * 3] = c.r; st.pcol[n * 3 + 1] = c.g; st.pcol[n * 3 + 2] = c.b; st.pn++;
      st.pointsGeo.setDrawRange(0, st.pn);
      st.pointsGeo.attributes.position.needsUpdate = true; st.pointsGeo.attributes.color.needsUpdate = true;
      st.pts.push(p.clone());
      return;
    }
    const q = p.clone();
    if (br.jitter) q.add(new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(br.jitter * 2));
    st.pts.push(q);
    rebuild(st);
  }
  function rebuild(st) {
    const br = st.br, n = st.pts.length; st.rad.length = n; st.cols.length = n;
    let len = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) len += st.pts[i].distanceTo(st.pts[i - 1]);
      const edge = Math.min(1, i / 5, (n - 1 - i) / 3 + 0.35);
      st.rad[i] = Math.max(0.0008, st.r * br.r * (0.25 + 0.75 * Math.max(0.15, edge)));
      let c = st.color;
      if (br.rainbow) c = hsv((len * 0.9) % 1, 0.9, 1);
      else if (br.white) c = new THREE.Color().copy(st.color).lerp(new THREE.Color(1, 1, 1), 0.7);
      st.cols[i] = c;
    }
    for (const L of st.layers) {
      if (L.tube) {
        L.tube.update(st.pts, st.rad.map((r) => r * 2.6), st.cols.map((c) => new THREE.Color(c).multiplyScalar(0.9)));
      } else L.update(st.pts, st.rad, st.cols);
    }
  }
  function disposeStroke(st) {
    group.remove(st.group);
    for (const L of st.layers) { if (L.tube) L.tube.dispose(); else L.dispose(); }
    if (st.pointsGeo) { st.pointsGeo.dispose(); st.pointsMesh.material.dispose(); }
  }
  function undo() { const st = strokes.pop(); if (st) disposeStroke(st); bump(); }
  function clearAll() { while (strokes.length) disposeStroke(strokes.pop()); cur = null; bump(); }
  function pushHistory(c) {
    const hex = '#' + c.getHexString();
    S.history = [hex, ...S.history.filter((h) => h !== hex)].slice(0, 8); bump();
  }

  function erase(p, rad) {
    for (let i = strokes.length - 1; i >= 0; i--) {
      const st = strokes[i];
      if (st === cur) continue;
      for (const q of st.pts) if (q.distanceToSquared(p) < rad * rad) { disposeStroke(st); strokes.splice(i, 1); break; }
    }
  }

  const ndcRay = env.mkRay;
  function update(dt, now, inp) {
    const down = inp.pinch && !prevPinch, up = !inp.pinch && prevPinch;
    prevPinch = inp.pinch;
    const br = BRUSHES[S.brush], r = radius(S.size);
    let showTip = false;
    if (inp.vis && !inp.overUI) {
      const rr = ndcRay(inp.x, inp.y);
      if (down) { penDist = 1.0; hs0 = Math.max(0.02, inp.size || 0.2); haveSmooth = false; }
      let dist = penDist;
      if (inp.pinch && !cur) dist = penDist;
      if (inp.pinch || cur) dist = penDist * Math.max(0.5, Math.min(2.4, hs0 / Math.max(0.02, inp.size || hs0)));
      else dist = 1.0;
      const target = rr.at(dist, new THREE.Vector3());
      if (!haveSmooth) { smooth.copy(target); haveSmooth = true; } else smooth.lerp(target, 0.55);
      tip.position.copy(smooth); tip.scale.setScalar(br.kind === 'eraser' ? 0.09 : Math.max(0.006, r * (br.r || 1))); showTip = true;
      tip.material.color.copy(color()); tip.material.opacity = br.kind === 'eraser' ? 0.25 : 0.75;
      if (inp.pinch && down) {
        if (br.kind === 'eraser') { /* se borra al mover */ } else { cur = newStroke(smooth); lastPt.copy(smooth); addPoint(cur, smooth); pushHistory(cur.color); }
      } else if (inp.pinch) {
        if (br.kind === 'eraser') erase(smooth, 0.09);
        else if (cur && smooth.distanceTo(lastPt) > Math.max(0.004, br.kind === 'points' ? r * (br.gap || 2) : r * br.r * 0.9)) { addPoint(cur, smooth); lastPt.copy(smooth); }
      }
    }
    if (up || (!inp.pinch && cur)) { if (cur && cur.pts.length < 2) { const i = strokes.indexOf(cur); if (i >= 0) { disposeStroke(cur); strokes.splice(i, 1); } } cur = null; haveSmooth = false; }
    tip.visible = showTip;
    if (S.clearArm && now > S.clearArm) { S.clearArm = 0; bump(); }
  }

  return {
    S, group, update, bump, undo, strokes: () => strokes.length,
    color: () => color(),
    enter() { group.visible = true; cur = null; prevPinch = true; bump(); },
    exit() { clearAll(); group.visible = false; tip.visible = false; },
    setBrush(i) { S.brush = i; bump(); },
    setPage(d) { const pages = Math.ceil(BRUSHES.length / PER_PAGE); S.page = (S.page + d + pages) % pages; bump(); },
    setSize01(v) { S.size = Math.max(0, Math.min(1, v)); bump(); },
    setHSV(h, s, v) { if (h != null) S.h = ((h % 1) + 1) % 1; if (s != null) S.s = Math.max(0, Math.min(1, s)); if (v != null) S.v = Math.max(0.05, Math.min(1, v)); bump(); },
    setFromHex(hex) { const c = new THREE.Color(hex), o = {}; c.getHSL(o); const mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b); S.v = mx || 0.05; S.s = mx ? (mx - mn) / mx : 0; S.h = o.h; bump(); },
    clearAll(now) { if (S.clearArm && now < S.clearArm) { clearAll(); S.clearArm = 0; return true; } S.clearArm = now + 3000; bump(); return false; },
  };
}
