// Desarme: vista explosionada de un VR box y de un celular (cada pieza por separado, con nombre y explicacion).
// Modelo hecho con figuras simples (sin archivos externos). Las piezas son genericas, no el interior exacto de un modelo de celular.
import * as THREE from './lib/three.module.min.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

function rrShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function extr(shape, depth) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  return g;
}
function polyPath(pts) {
  const p = new THREE.Path(); p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
  p.closePath(); return p;
}
function circlePath(x, y, r) { const p = new THREE.Path(); p.absarc(x, y, r, 0, TAU, true); return p; }
function mesh(geo, color, o = {}) {
  const m = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
    color, shininess: o.sh || 45, specular: o.spec || 0x3a3a3a, transparent: !!o.op, opacity: o.op || 1,
    side: o.dbl ? THREE.DoubleSide : THREE.FrontSide, depthWrite: !o.op,
  }));
  if (o.pos) m.position.set(...o.pos);
  if (o.rot) m.rotation.set(...o.rot);
  if (o.scl) m.scale.set(...o.scl);
  return m;
}
const cylZ = (r1, r2, len, seg = 20, open = false) => { const g = new THREE.CylinderGeometry(r1, r2, len, seg, 1, open); g.rotateX(Math.PI / 2); return g; };
const boxG = (w, h, d) => new THREE.BoxGeometry(w, h, d);

function screenTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 120;
  const x = c.getContext('2d');
  x.fillStyle = '#05070c'; x.fillRect(0, 0, 256, 120);
  for (let i = 0; i < 2; i++) {
    const ox = i * 128 + 6;
    const g = x.createLinearGradient(0, 0, 0, 120); g.addColorStop(0, '#3a1f78'); g.addColorStop(0.6, '#ff7a59'); g.addColorStop(1, '#ffd36a');
    x.fillStyle = g; x.fillRect(ox, 8, 116, 104);
    x.fillStyle = '#10131c'; x.beginPath(); x.moveTo(ox, 112); x.lineTo(ox + 30, 80); x.lineTo(ox + 60, 100); x.lineTo(ox + 92, 70); x.lineTo(ox + 116, 100); x.lineTo(ox + 116, 112); x.closePath(); x.fill();
    x.fillStyle = '#fff6c8'; x.beginPath(); x.arc(ox + 78, 44, 12, 0, TAU); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; return t;
}

export function createDisarm(env) {
  const { scene, centerCam } = env;
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  group.add(new THREE.HemisphereLight(0xffffff, 0x8a94aa, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(1.5, 3, 2); group.add(sun);
  const sun2 = new THREE.DirectionalLight(0x9fb8ff, 0.7); sun2.position.set(-2, -1, -2); group.add(sun2);

  const model = new THREE.Group(); group.add(model);              // gira con la mano
  const content = new THREE.Group(); model.add(content);          // se re-centra segun la vista
  const boxRoot = new THREE.Group(); content.add(boxRoot);
  const phoneRoot = new THREE.Group(); phoneRoot.position.set(0, 0, -0.04); content.add(phoneRoot);
  const phoneBase = V(0, 0, -0.04), phoneOff = V(0, 0.16, 0);

  const parts = [];
  function add(parent, grp, name, desc, base, off, build) {
    const g = new THREE.Group(); g.position.copy(base);
    build(g);
    const p = { name, desc, grp, g, base, off, mats: [], meshes: [] };
    g.traverse((o) => { if (o.isMesh) { p.meshes.push(o); if (o.material.emissive) p.mats.push(o.material); o.userData.pi = parts.length; } });
    parent.add(g); parts.push(p); return p;
  }

  // ------------------------------------------------------------------ VR box
  const W = 0.19, H = 0.095;
  add(boxRoot, 'VR box', 'Tapa frontal', 'Se abre para poner el celular y lo mantiene sujeto frente a los lentes. Tiene un hueco para que la cámara trasera siga viendo.',
    V(0, 0, -0.058), V(0, 0, -0.40), (g) => {
      const s = rrShape(W, H, 0.012); s.holes.push(polyPath([[-0.07, 0.02], [-0.04, 0.02], [-0.04, 0.036], [-0.07, 0.036]]));
      g.add(mesh(extr(s, 0.004), 0x35c3d6, { sh: 70 }));
    });
  add(boxRoot, 'VR box', 'Carcasa', 'Estructura de plástico que le da forma al visor y bloquea la luz de afuera para que veas solo la pantalla.',
    V(0, 0, 0), V(0, -0.17, -0.06), (g) => {
      const c = 0xe9edf3;
      g.add(mesh(boxG(W, 0.004, 0.1), c, { pos: [0, H / 2, 0] })); g.add(mesh(boxG(W, 0.004, 0.1), c, { pos: [0, -H / 2, 0] }));
      g.add(mesh(boxG(0.004, H, 0.1), c, { pos: [-W / 2, 0, 0] })); g.add(mesh(boxG(0.004, H, 0.1), c, { pos: [W / 2, 0, 0] }));
    });
  add(boxRoot, 'VR box', 'Placa de lentes', 'Pared interna con dos agujeros donde van los lentes. Define la distancia entre ellos y deja pasar la imagen de cada mitad de la pantalla.',
    V(0, 0, -0.02), V(0, 0, -0.12), (g) => {
      const s = rrShape(W - 0.006, H - 0.006, 0.006); s.holes.push(circlePath(-0.032, 0, 0.028), circlePath(0.032, 0, 0.028));
      g.add(mesh(extr(s, 0.003), 0x3a3f4a));
    });
  add(boxRoot, 'VR box', 'Divisor central', 'Separa la imagen de cada ojo para que lo que ve un ojo no se mezcle con lo que ve el otro.',
    V(0, 0, 0.005), V(0, -0.07, 0.02), (g) => { g.add(mesh(boxG(0.002, 0.09, 0.07), 0xffffff)); });
  for (const sd of [-1, 1]) {
    const nm = sd < 0 ? 'izquierdo' : 'derecho';
    add(boxRoot, 'VR box', 'Portalentes ' + nm, 'Anillo que sostiene el lente en su lugar y lo mantiene centrado frente al ojo.',
      V(sd * 0.032, 0, 0.004), V(sd * 0.03, 0, 0.10), (g) => {
        g.add(mesh(new THREE.TorusGeometry(0.03, 0.005, 8, 24), 0x15171c, { sh: 80 }));
        g.add(mesh(cylZ(0.034, 0.034, 0.014, 20, true), 0x22252d, { dbl: true }));
      });
    add(boxRoot, 'VR box', 'Lente ' + nm, 'Lente convexo (de aumento). La pantalla está a pocos centímetros de tu ojo, y el lente la enfoca para que la veas nítida y grande.',
      V(sd * 0.032, 0, 0.004), V(sd * 0.045, 0, 0.20), (g) => {
        g.add(mesh(new THREE.SphereGeometry(0.028, 20, 12), 0x9cd8ff, { op: 0.5, sh: 140, spec: 0xffffff, scl: [1, 1, 0.22] }));
      });
  }
  add(boxRoot, 'VR box', 'Espuma facial', 'Se apoya en tu cara: da comodidad, tapa la luz que entra y tiene un hueco para la nariz.',
    V(0, 0, 0.056), V(0, 0, 0.32), (g) => {
      const s = rrShape(W, H, 0.014);
      s.holes.push(polyPath([[-0.075, -0.03], [-0.014, -0.03], [-0.01, -0.041], [0.01, -0.041], [0.014, -0.03], [0.075, -0.03], [0.075, 0.03], [-0.075, 0.03]]));
      g.add(mesh(extr(s, 0.018), 0x1b1b20, { sh: 10, spec: 0x111111 }));
    });
  add(boxRoot, 'VR box', 'Correa elástica', 'Sujeta el visor a tu cabeza. Una banda rodea la nuca y otra pasa por arriba.',
    V(0, 0, 0), V(0, 0, 0.58), (g) => {
      const around = new THREE.CatmullRomCurve3([V(-0.095, 0, 0.04), V(-0.097, 0, 0.1), V(-0.088, 0, 0.2), V(-0.045, 0, 0.27), V(0, 0, 0.285), V(0.045, 0, 0.27), V(0.088, 0, 0.2), V(0.097, 0, 0.1), V(0.095, 0, 0.04)]);
      g.add(mesh(new THREE.TubeGeometry(around, 40, 0.011, 6, false), 0x2c3038, { scl: [1, 0.4, 1], sh: 15 }));
      const over = new THREE.CatmullRomCurve3([V(0, 0.0475, 0.04), V(0, 0.075, 0.1), V(0, 0.09, 0.17), V(0, 0.085, 0.24), V(0, 0.04, 0.28)]);
      g.add(mesh(new THREE.TubeGeometry(over, 24, 0.011, 6, false), 0xff8a3d, { scl: [0.4, 1, 1], sh: 15 }));
    });
  add(boxRoot, 'VR box', 'Hebillas de la correa', 'Unen los extremos de la correa al cuerpo del visor y permiten ajustar el largo.',
    V(0, 0, 0.045), V(0, 0, 0.42), (g) => {
      for (const sd of [-1, 1]) g.add(mesh(boxG(0.008, 0.026, 0.018), 0xb7bcc6, { pos: [sd * 0.098, 0, 0], sh: 90 }));
    });

  // ------------------------------------------------------------------ celular (local, vista apaisada)
  const PW = 0.16, PH = 0.075;
  add(phoneRoot, 'Celular', 'Tapa trasera', 'Cubre y protege todo el interior del celular.',
    V(0, 0, -0.0045), V(0, 0, -0.26), (g) => { g.add(mesh(extr(rrShape(PW, PH, 0.008), 0.001), 0x3b5bdb, { sh: 90, spec: 0x888888 })); });
  add(phoneRoot, 'Celular', 'Módulo de cámara trasera', 'Es la cámara que mira hacia afuera: en Spatial Home ve tus manos y la habitación para mostrarte el entorno real.',
    V(-0.062, 0.022, -0.0058), V(-0.03, 0.045, -0.34), (g) => {
      g.add(mesh(extr(rrShape(0.032, 0.032, 0.006), 0.002), 0x15171c));
      for (const [lx, ly] of [[-0.007, 0.007], [0.007, 0.007], [0, -0.008]]) {
        g.add(mesh(cylZ(0.0058, 0.0058, 0.003, 16), 0x6b7280, { pos: [lx, ly, -0.002], sh: 100 }));
        g.add(mesh(cylZ(0.0036, 0.0036, 0.0032, 14), 0x2a6fdb, { pos: [lx, ly, -0.002], sh: 140, spec: 0xffffff }));
      }
    });
  add(phoneRoot, 'Celular', 'Batería', 'Guarda la energía del celular. Con pantalla, cámara y procesador trabajando a la vez se gasta rápido.',
    V(0.03, 0, -0.0018), V(0.03, -0.03, -0.17), (g) => {
      g.add(mesh(extr(rrShape(0.07, 0.056, 0.004), 0.0035), 0x9aa3b2));
      g.add(mesh(boxG(0.05, 0.016, 0.0004), 0xffffff, { pos: [0, 0, 0.0018] }));
    });
  add(phoneRoot, 'Celular', 'Placa madre', 'Placa donde se conecta todo. Lleva el procesador, la memoria, los sensores y la conexión inalámbrica: es el cerebro del celular.',
    V(-0.042, 0, -0.0018), V(-0.03, 0, -0.12), (g) => { g.add(mesh(extr(rrShape(0.075, 0.06, 0.004), 0.0012), 0x1f8a4c)); });
  add(phoneRoot, 'Celular', 'Procesador (SoC)', 'Chip principal: calcula todo (CPU) y dibuja los gráficos (GPU). Aquí corren el seguimiento de manos y los gráficos 3D.',
    V(-0.05, 0.012, -0.0005), V(-0.02, 0.055, -0.07), (g) => {
      g.add(mesh(boxG(0.016, 0.016, 0.0018), 0xb9bec7, { sh: 100 })); g.add(mesh(boxG(0.009, 0.009, 0.0022), 0x2a2d35, { pos: [0, 0, 0.0004] }));
    });
  add(phoneRoot, 'Celular', 'Memoria', 'Chips de memoria. La RAM guarda lo que la app usa en el momento y el almacenamiento guarda tus archivos y apps.',
    V(-0.03, -0.014, -0.0005), V(0.0, -0.06, -0.07), (g) => {
      g.add(mesh(boxG(0.014, 0.018, 0.0016), 0x20232b)); g.add(mesh(boxG(0.012, 0.01, 0.0016), 0x20232b, { pos: [0.014, -0.004, 0] }));
    });
  add(phoneRoot, 'Celular', 'Sensores de movimiento', 'Giroscopio y acelerómetro: miden cómo giras la cabeza. Con eso la imagen se mueve cuando miras a los lados.',
    V(-0.068, -0.022, -0.0006), V(-0.05, -0.02, -0.07), (g) => { g.add(mesh(boxG(0.006, 0.006, 0.0014), 0xc9a24a, { sh: 110 })); });
  add(phoneRoot, 'Celular', 'Altavoz', 'Reproduce el sonido de las apps.',
    V(0.07, 0.028, -0.003), V(0.05, 0.075, -0.10), (g) => { g.add(mesh(boxG(0.022, 0.009, 0.005), 0x1b1d23)); g.add(mesh(boxG(0.018, 0.005, 0.0012), 0x555a66, { pos: [0, 0, 0.0027] })); });
  add(phoneRoot, 'Celular', 'Motor de vibración', 'Pequeño motor con una pesa descentrada: al girar hace vibrar el celular.',
    V(0.07, -0.026, -0.003), V(0.05, -0.085, -0.10), (g) => { g.add(mesh(cylZ(0.0065, 0.0065, 0.004, 16), 0x9ca3af, { sh: 100 })); });
  add(phoneRoot, 'Celular', 'Puerto de carga', 'Entrada del cable para cargar el celular y pasar datos.',
    V(0.0755, 0, -0.003), V(0.10, 0, -0.12), (g) => { g.add(mesh(boxG(0.008, 0.012, 0.004), 0xc4c9d2, { sh: 100 })); g.add(mesh(boxG(0.0085, 0.008, 0.002), 0x111216)); });
  add(phoneRoot, 'Celular', 'Marco interno', 'Esqueleto rígido de metal o plástico duro. Sostiene las piezas y le da resistencia al celular.',
    V(0, 0, 0), V(0, 0, 0), (g) => {
      const s = rrShape(PW - 0.002, PH - 0.002, 0.007); s.holes.push(polyPath([[-0.07, -0.03], [0.07, -0.03], [0.07, 0.03], [-0.07, 0.03]]));
      g.add(mesh(extr(s, 0.003), 0x2b2f38, { sh: 70 }));
    });
  const scrTex = screenTexture();
  add(phoneRoot, 'Celular', 'Pantalla', 'Muestra la imagen dividida en dos mitades, una para cada ojo. Los lentes del visor la agrandan y la enfocan.',
    V(0, 0, 0.0038), V(0, 0, 0.14), (g) => {
      g.add(mesh(extr(rrShape(PW - 0.004, PH - 0.004, 0.007), 0.0012), 0x05070c, { sh: 120, spec: 0xaaaaaa }));
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(PW - 0.012, PH - 0.01), new THREE.MeshBasicMaterial({ map: scrTex }));
      pl.position.z = 0.0007; g.add(pl);
    });

  // ------------------------------------------------------------------ estado y calculo
  const S = { version: 0, e: 0, target: 0, sel: -1, hover: -1, auto: true, view: 0 };   // view: 0 todo, 1 solo VR box, 2 solo celular
  const bump = () => { S.version++; };
  let yaw = 0.7, pitch = 0.12, yawV = 0, lastBumpE = 0, prevPinch = true, dragging = false, dragMoved = 0, lx = 0, ly = 0, lastDuo = -1, downHit = -1;
  const ease = (t) => t * t * (3 - 2 * t);

  function layout() {
    const k = ease(S.e);
    for (const p of parts) { p.g.position.copy(p.base).addScaledVector(p.off, k); p.g.position.z -= p.off.z * k * 0.3; }
    phoneRoot.position.copy(phoneBase).addScaledVector(phoneOff, k);
    const sc = 2.7 * (1 - 0.3 * S.e);
    model.scale.setScalar(sc);
    content.position.y = S.view === 2 ? -0.16 * k : (S.view === 0 ? -0.08 * k : 0);
    boxRoot.visible = S.view !== 2; phoneRoot.visible = S.view !== 1;
  }

  // etiqueta flotante
  const lc = document.createElement('canvas'); lc.width = 512; lc.height = 112;
  const lctx = lc.getContext('2d'), ltex = new THREE.CanvasTexture(lc);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: ltex, transparent: true, depthTest: false, depthWrite: false }));
  label.scale.set(0.42, 0.092, 1); label.renderOrder = 50; label.visible = false; group.add(label);
  let labelFor = -2;
  function setLabel(i) {
    if (i === labelFor) return; labelFor = i;
    if (i < 0) { label.visible = false; return; }
    const x = lctx; x.clearRect(0, 0, 512, 112);
    x.fillStyle = 'rgba(14,16,24,0.88)'; x.beginPath(); x.roundRect ? x.roundRect(4, 8, 504, 96, 28) : x.rect(4, 8, 504, 96); x.fill();
    x.lineWidth = 4; x.strokeStyle = parts[i].grp === 'Celular' ? '#ffd36a' : '#6ee0f0'; x.stroke();
    x.fillStyle = '#fff'; x.font = '700 42px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(parts[i].name, 256, 58, 470); ltex.needsUpdate = true; label.visible = true;
  }

  const rc = new THREE.Raycaster(); rc.far = 12;
  const hitV = new THREE.Vector3();
  function pick(inp) {
    const r = env.mkRay(inp.x, inp.y); rc.ray.copy(r);
    const list = [];
    for (const p of parts) if ((p.grp === 'Celular' ? S.view !== 1 : S.view !== 2)) for (const m of p.meshes) list.push(m);
    const h = rc.intersectObjects(list, false);
    if (h.length) { hitV.copy(h[0].point); return h[0].object.userData.pi; }
    return -1;
  }

  function setE(v) { S.e = Math.max(0, Math.min(1, v)); S.target = S.e; layout(); if (Math.abs(S.e - lastBumpE) > 0.01) { lastBumpE = S.e; bump(); } }

  function update(dt, now, inp) {
    // animacion de armar / desarmar
    if (Math.abs(S.target - S.e) > 0.001) {
      const st = Math.sign(S.target - S.e) * dt * 0.55;
      S.e = Math.abs(S.target - S.e) < Math.abs(st) ? S.target : S.e + st;
      layout(); if (Math.abs(S.e - lastBumpE) > 0.01 || S.e === S.target) { lastBumpE = S.e; bump(); }
    }
    // dos manos (gesto OK): separar = desarmar, juntar = armar
    if (inp.duo) {
      if (lastDuo >= 0) { const d = (inp.duoDist - lastDuo) * 3.2; if (d) setE(S.e + d); }
      lastDuo = inp.duoDist; dragging = false;
    } else lastDuo = -1;

    const down = inp.pinch && !prevPinch, up = !inp.pinch && prevPinch; prevPinch = inp.pinch;
    let hov = -1;
    if (inp.vis && !inp.overUI && !inp.duo) hov = pick(inp);
    if (hov !== S.hover) { S.hover = hov; }
    if (down && !inp.overUI && !inp.duo && inp.vis) { dragging = true; dragMoved = 0; lx = inp.x; ly = inp.y; downHit = hov; }
    if (dragging && inp.pinch && inp.vis) {
      const dx = inp.x - lx, dy = inp.y - ly; lx = inp.x; ly = inp.y; dragMoved += Math.abs(dx) + Math.abs(dy);
      if (dragMoved > 0.05) { yaw += dx * 3.4; pitch = Math.max(-1.2, Math.min(1.2, pitch - dy * 2.2)); yawV = dx * 3.4 / Math.max(dt, 0.008); }
    }
    if (up && dragging) {
      dragging = false;
      if (dragMoved < 0.05) { S.sel = downHit === S.sel ? -1 : downHit; bump(); }
    }
    if (!dragging && S.auto && !inp.duo) yaw += dt * 0.25;
    else if (!dragging) { yawV *= Math.exp(-dt * 3); yaw += yawV * dt * 0.2; }
    model.rotation.set(pitch, yaw, 0, 'YXZ');

    // resaltado
    const pulse = 0.5 + 0.5 * Math.sin(now / 220);
    for (let i = 0; i < parts.length; i++) {
      const em = i === S.sel ? 0.18 + 0.22 * pulse : (i === hov ? 0.2 : 0);
      for (const m of parts[i].mats) m.emissive.setRGB(em * 0.4, em * 0.75, em);
    }
    if (hov >= 0) { setLabel(hov); label.position.copy(group.worldToLocal(hitV.clone())); label.position.y += 0.11; }
    else if (S.sel >= 0) { setLabel(S.sel); const p = parts[S.sel].g.getWorldPosition(new THREE.Vector3()); label.position.copy(group.worldToLocal(p)); label.position.y += 0.16; }
    else setLabel(-1);
  }

  function place() {
    const eye = env.eye, dir = new THREE.Vector3(); centerCam.getWorldDirection(dir); dir.y = 0;
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1); dir.normalize();
    group.position.set(eye.x + dir.x * 1.5 - dir.z * 0.35, eye.y - 0.1, eye.z + dir.z * 1.5 + dir.x * 0.35);
    group.rotation.set(0, Math.atan2(-dir.x, -dir.z), 0);
  }

  return {
    S, group, parts, update, bump, setE,
    enter() { S.e = S.target = lastBumpE = 0; S.sel = -1; S.hover = -1; S.view = 0; yaw = 0.7; pitch = 0.12; prevPinch = true; dragging = false; lastDuo = -1; labelFor = -2; place(); layout(); group.visible = true; bump(); },
    exit() { group.visible = false; label.visible = false; },
    toggle() { S.target = S.target > 0.5 ? 0 : 1; bump(); },
    toggleAuto() { S.auto = !S.auto; bump(); },
    cycleView() { S.view = (S.view + 1) % 3; if (S.sel >= 0 && (S.view === 1 ? parts[S.sel].grp === 'Celular' : S.view === 2 && parts[S.sel].grp !== 'Celular')) S.sel = -1; labelFor = -2; layout(); bump(); },
    replace() { place(); bump(); },
    info() { const p = S.sel >= 0 ? parts[S.sel] : null; return p ? { name: p.name, desc: p.desc, grp: p.grp } : null; },
    viewName() { return ['Todo', 'Solo VR box', 'Solo celular'][S.view]; },
  };
}
