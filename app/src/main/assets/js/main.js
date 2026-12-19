/* Gtag VR Box: render en doble pantalla, giroscopio, manos por camara, empujon por velocidad y mini parkour. */
(function () {
  'use strict';
  THREE.ColorManagement.enabled = false;
  const $ = (id) => document.getElementById(id);

  // ---------------- ajustes ----------------
  const DEF = {
    force: 1, dead: 1.2, smooth: 0.6, reach: 1,
    ipd: 0.064, fov: 95, k1: 0.22, k2: 0.06, lensX: 0, res: 1,
    mirrorX: false, rot180: false, swap: false, vr: true, touch: false, hud: true,
    model: '0', camRes: '320', trk: 'blob', sens: 1, bg: false, minHand: 0.02, handSize: 0.5
  };
  const KEY = 'gtagbox.v4';
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(Settings)); } catch (e) { } }
  const Settings = window.Settings = Object.assign({}, DEF, load());

  // ---------------- render ----------------
  const canvas = $('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(1);

  const W = World.build();
  const scene = W.scene, boxes = W.boxes;

  const head = new THREE.Group();
  scene.add(head);
  const camL = new THREE.PerspectiveCamera(Settings.fov, 1, 0.05, 200);
  const camR = new THREE.PerspectiveCamera(Settings.fov, 1, 0.05, 200);
  head.add(camL, camR);

  const handObj = [HandModel.create(true), HandModel.create(false)];
  handObj.forEach((o) => { o.group.visible = false; head.add(o.group); });

  let rt = null;
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadMat = new THREE.ShaderMaterial({
    uniforms: { tex: { value: null }, uAspect: { value: 1 }, k1: { value: 0 }, k2: { value: 0 }, lensX: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: [
      'varying vec2 vUv; uniform sampler2D tex; uniform float uAspect, k1, k2, lensX;',
      'void main(){',
      '  float eye = step(0.5, vUv.x);',
      '  vec2 e = vec2((vUv.x - 0.5 * eye) * 2.0, vUv.y);',
      '  vec2 ctr = vec2(0.5 + (eye < 0.5 ? lensX : -lensX), 0.5);',
      '  vec2 c = e - ctr;',
      '  vec2 cs = c * vec2(uAspect, 1.0);',
      '  float r2 = dot(cs, cs);',
      '  float f = 1.0 + k1 * r2 + k2 * r2 * r2;',
      '  vec2 s = c * f + ctr;',
      '  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }',
      '  gl_FragColor = texture2D(tex, vec2(s.x * 0.5 + 0.5 * eye, s.y));',
      '}'
    ].join('\n'),
    depthTest: false, depthWrite: false
  });
  quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMat));

  let vw = 0, vh = 0, resScale = Settings.res, lastAdapt = 0;
  function resize() {
    vw = Math.max(2, window.innerWidth); vh = Math.max(2, window.innerHeight);
    renderer.setSize(vw, vh, false);
    canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
    const rw = Math.max(64, Math.round(vw * resScale)), rh = Math.max(64, Math.round(vh * resScale));
    if (rt) rt.dispose();
    rt = new THREE.WebGLRenderTarget(rw, rh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    applyCameras();
  }
  function applyCameras() {
    const eyeAsp = Settings.vr ? (vw / 2) / vh : vw / vh;
    for (const c of [camL, camR]) { c.fov = Settings.fov; c.aspect = eyeAsp; c.updateProjectionMatrix(); }
    camL.position.x = Settings.vr ? -Settings.ipd / 2 : 0;
    camR.position.x = Settings.ipd / 2;
    quadMat.uniforms.uAspect.value = eyeAsp;
  }
  window.addEventListener('resize', resize);

  // ---------------- orientacion de la cabeza ----------------
  const orient = { a: 0, b: 0, g: 0, has: false };
  window.addEventListener('deviceorientation', (e) => {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    orient.a = e.alpha; orient.b = e.beta; orient.g = e.gamma; orient.has = true;
  });
  const look = { yaw: 0, pitch: 0 };
  const eul = new THREE.Euler(), q1 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), q0 = new THREE.Quaternion();
  const zee = new THREE.Vector3(0, 0, 1), yAxis = new THREE.Vector3(0, 1, 0);
  const qRaw = new THREE.Quaternion(), qOff = new THREE.Quaternion();
  function rawHead() {
    if (orient.has) {
      const d = Math.PI / 180;
      const ang = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
      eul.set(orient.b * d, orient.a * d, -orient.g * d, 'YXZ');
      qRaw.setFromEuler(eul);
      qRaw.multiply(q1);
      qRaw.multiply(q0.setFromAxisAngle(zee, -ang * d));
    } else {
      eul.set(look.pitch, look.yaw, 0, 'YXZ');
      qRaw.setFromEuler(eul);
    }
    return qRaw;
  }
  function recenter() {
    eul.setFromQuaternion(rawHead(), 'YXZ');
    qOff.setFromAxisAngle(yAxis, -eul.y);
  }

  // ---------------- jugador y fisica ----------------
  const EXT_MIN = [-0.3, -1.0, -0.3], EXT_MAX = [0.3, 0.1, 0.3];
  const P = { pos: W.spawn.slice(), vel: [0, 0, 0], grounded: false, started: false, t: 0, done: false, doneT: 0, pushing: 0 };
  const fwd = new THREE.Vector3(0, 0, -1), right = new THREE.Vector3(1, 0, 0), tmp = new THREE.Vector3();
  const qHead = new THREE.Quaternion();

  function overlap(b) {
    for (let i = 0; i < 3; i++) {
      if (!(P.pos[i] + EXT_MAX[i] > b.min[i] && P.pos[i] + EXT_MIN[i] < b.max[i])) return false;
    }
    return true;
  }

  function moveCollide(dt) {
    P.grounded = false;
    const order = [0, 2, 1];
    for (let k = 0; k < 3; k++) {
      const a = order[k];
      P.pos[a] += P.vel[a] * dt;
      for (const b of boxes) {
        if (!overlap(b)) continue;
        if (P.vel[a] > 0) P.pos[a] = b.min[a] - EXT_MAX[a] - 1e-4;
        else if (P.vel[a] < 0) { P.pos[a] = b.max[a] - EXT_MIN[a] + 1e-4; if (a === 1) P.grounded = true; }
        else continue;
        P.vel[a] = 0;
      }
    }
  }

  // hay suelo, pared o borde al alcance de los brazos?
  const reachInfo = { floor: false, wall: false, ledge: false, nx: 0, nz: 0 };
  function reachQuery() {
    const px = P.pos[0], py = P.pos[1], pz = P.pos[2];
    const feet = py + EXT_MIN[1], top = py + EXT_MAX[1];
    let floor = false, wall = false, ledge = false, bestGap = 9, nx = 0, nz = 0;
    for (const b of boxes) {
      if (px + 0.45 > b.min[0] && px - 0.45 < b.max[0] && pz + 0.45 > b.min[2] && pz - 0.45 < b.max[2]) {
        if (b.max[1] <= feet + 0.12 && b.max[1] >= feet - 0.9) floor = true;
      }
      if (b.max[1] > feet - 0.9 && b.min[1] < top) {
        const dx = Math.max(b.min[0] - (px + 0.3), (px - 0.3) - b.max[0], 0);
        const dz = Math.max(b.min[2] - (pz + 0.3), (pz - 0.3) - b.max[2], 0);
        const gap = Math.hypot(dx, dz);
        if (gap > 0 && gap <= 0.7 && gap < bestGap) {
          bestGap = gap;
          const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
          if (dx >= dz) { nx = px < cx ? -1 : 1; nz = 0; } else { nz = pz < cz ? -1 : 1; nx = 0; }
          // pared alta: se trepa; borde bajo o apenas debajo de los pies: se sube de un empujon
          if (b.max[1] - feet > 0.5) { wall = true; ledge = false; } else { ledge = !wall; }
        }
      }
    }
    reachInfo.floor = floor; reachInfo.wall = wall; reachInfo.ledge = ledge; reachInfo.nx = nx; reachInfo.nz = nz;
    return reachInfo;
  }

  const GRAV = 9.8, GAIN = 6.0, MAXV = 10;
  function applyPush(h, r, dt) {
    const dead = Settings.dead, g = GAIN * Settings.force;
    const can = r.floor || r.wall || r.ledge;
    let pushed = false;
    const down = Math.min(h.vy - dead, 9);
    if (down > 0 && can) {
      const m = g * down * dt;
      if (r.wall) {
        // trepar: barrer hacia abajo sube el cuerpo y lo pega un poco a la pared
        P.vel[1] += m;
        P.vel[0] -= r.nx * m * 0.2; P.vel[2] -= r.nz * m * 0.2;
      } else if (r.ledge && !r.floor) {
        // subirse al borde de una plataforma
        P.vel[1] += m * 0.8;
        P.vel[0] -= r.nx * m * 0.8; P.vel[2] -= r.nz * m * 0.8;
      } else {
        P.vel[0] += fwd.x * m * 0.55; P.vel[2] += fwd.z * m * 0.55; P.vel[1] += m * 0.75;
      }
      pushed = true;
    }
    const side = Math.min(Math.abs(h.vx) - dead, 9);
    if (side > 0 && can) {
      const m = g * side * dt * 0.8, s = h.vx > 0 ? -1 : 1;   // la mano va a un lado, el cuerpo al otro
      P.vel[0] += right.x * s * m; P.vel[2] += right.z * s * m; P.vel[1] += m * 0.12;
      pushed = true;
    }
    if (pushed) P.pushing = 0.15;
  }

  function physics(dt) {
    const r = reachQuery();
    P.pushing = Math.max(0, P.pushing - dt);
    for (const h of Tracker.hands) if (h.shown && (h.vx || h.vy)) applyPush(h, r, dt);

    // agarrado a una pared o un borde, el empujon sostiene parte del peso (trepar lento tambien funciona)
    P.vel[1] -= GRAV * dt * ((P.pushing > 0 && (r.wall || r.ledge)) ? 0.35 : 1);
    const hs = Math.hypot(P.vel[0], P.vel[2]);
    if (hs > MAXV) { P.vel[0] *= MAXV / hs; P.vel[2] *= MAXV / hs; }
    if (P.vel[1] > MAXV) P.vel[1] = MAXV;
    if (P.vel[1] < -25) P.vel[1] = -25;

    const air = Math.exp(-0.15 * dt);
    P.vel[0] *= air; P.vel[2] *= air;
    if ((r.wall || r.ledge) && P.vel[1] < 0 && P.pushing <= 0) P.vel[1] *= Math.exp(-2.5 * dt);   // resbalar por la pared

    moveCollide(dt);
    if (P.grounded && P.pushing <= 0) {
      const f = Math.exp(-4 * dt);
      P.vel[0] *= f; P.vel[2] *= f;
    }
    if (P.pos[1] < -30) resetPlayer(false);

    if (!P.started && (Math.hypot(P.vel[0], P.vel[2]) > 0.4 || P.vel[1] > 0.5)) { P.started = true; P.t = 0; }
    if (P.started && !P.done) P.t += dt;
    const g = W.goal;
    if (!P.done && P.grounded && P.pos[0] > g.min[0] && P.pos[0] < g.max[0] && P.pos[2] > g.min[2] && P.pos[2] < g.max[2] && P.pos[1] - 1.0 >= g.max[1] - 0.05) {
      P.done = true; P.doneT = P.t;
      toast('META! ' + P.t.toFixed(1) + ' s', 6000);
    }
  }

  function resetPlayer(center) {
    P.pos = W.spawn.slice(); P.vel = [0, 0, 0]; P.started = false; P.t = 0; P.done = false; P.pushing = 0;
    if (center !== false) recenter();
  }

  // ---------------- manos en pantalla ----------------
  const disp = [{ x: 0.5, y: 0.5, on: false }, { x: 0.5, y: 0.5, on: false }];
  function placeHands(dt) {
    const asp = Tracker.asp || 4 / 3;
    const spanX = 1.5 * Settings.reach, spanY = spanX / asp;
    const k = 1 - Math.exp(-dt * 22);      // el dibujo sigue a la mano sin saltos aunque el seguimiento vaya mas lento
    for (let i = 0; i < 2; i++) {
      const h = Tracker.hands[i], o = handObj[i], d = disp[i];
      if (!h.shown) { o.group.visible = false; d.on = false; continue; }
      if (!d.on) { d.x = h.x; d.y = h.y; d.on = true; } else { d.x += (h.x - d.x) * k; d.y += (h.y - d.y) * k; }
      o.group.visible = true;
      o.group.position.set((d.x - 0.5) * spanX, (0.5 - d.y) * spanY, -0.5);
      const s = 0.24 * (+Settings.handSize || 0.5) * Math.max(0.6, Math.min(1.5, 0.75 + (h.size / 0.18 - 1) * 0.5));
      o.group.scale.set(s, s, 1);
    }
  }

  // ---------------- bucle ----------------
  let running = false, lastT = 0, gfps = 0, gcnt = 0, gT = 0;
  function update(dt) {
    qHead.copy(rawHead()).premultiply(qOff);
    head.quaternion.copy(qHead);
    fwd.set(0, 0, -1).applyQuaternion(qHead); fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1); else fwd.normalize();
    right.crossVectors(fwd, yAxis).normalize();

    Tracker.update(dt);
    if (running) {
      const n = Math.max(1, Math.ceil(dt / 0.017));
      for (let i = 0; i < n; i++) physics(dt / n);
    }
    head.position.set(P.pos[0], P.pos[1], P.pos[2]);
    placeHands(dt);
    W.flag.rotation.y += dt * 1.5;
  }

  function render() {
    if (Settings.vr) {
      const w = rt.width, h = rt.height;
      renderer.setRenderTarget(rt);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
      renderer.clear();
      renderer.setScissorTest(true);
      renderer.setViewport(0, 0, w / 2, h); renderer.setScissor(0, 0, w / 2, h);
      renderer.render(scene, camL);
      renderer.setViewport(w / 2, 0, w / 2, h); renderer.setScissor(w / 2, 0, w / 2, h);
      renderer.render(scene, camR);
      renderer.setScissorTest(false);
      renderer.setRenderTarget(null);
      renderer.setViewport(0, 0, vw, vh);
      quadMat.uniforms.tex.value = rt.texture;
      quadMat.uniforms.k1.value = Settings.k1; quadMat.uniforms.k2.value = Settings.k2; quadMat.uniforms.lensX.value = Settings.lensX;
      renderer.render(quadScene, quadCam);
    } else {
      renderer.setRenderTarget(null);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, vw, vh);
      renderer.render(scene, camL);
    }
  }

  // mantiene el juego fluido: baja la calidad de imagen y la frecuencia del seguimiento si hace falta
  function adapt(now) {
    if (!running) return;
    Tracker.setLoad(gfps);
    if (gfps < 42 && resScale > 0.45 && now - lastAdapt > 2) { resScale = Math.max(0.45, resScale - 0.1); lastAdapt = now; resize(); }
    else if (gfps > 57 && resScale < Settings.res - 0.01 && now - lastAdapt > 6) { resScale = Math.min(Settings.res, resScale + 0.05); lastAdapt = now; resize(); }
  }

  function frame(ms) {
    requestAnimationFrame(frame);
    const now = ms / 1000;
    const dt = Math.min(0.05, lastT ? now - lastT : 0.016);
    lastT = now;
    gcnt++; if (now - gT >= 1) { gfps = gcnt / (now - gT); gcnt = 0; gT = now; adapt(now); hud(); }
    update(dt);
    render();
  }

  // ---------------- interfaz ----------------
  let toastTimer = 0;
  function toast(t, ms) {
    const m = $('msg'); m.textContent = t; m.style.opacity = 1;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { m.style.opacity = 0; }, ms || 2500);
  }
  function hud() {
    const el = $('hud');
    el.style.display = Settings.hud ? 'block' : 'none';
    if (!Settings.hud) return;
    const hl = Tracker.hands[0], hr = Tracker.hands[1];
    const track = Tracker.ready ? (Tracker.mode === 'blob' ? ('punto ' + Tracker.fps.toFixed(0) + ' fps, ' + Tracker.procMs.toFixed(1) + ' ms') : ('seguimiento ' + Tracker.fps.toFixed(0) + ' fps (cada ' + Tracker.interval.toFixed(0) + ' ms)')) : (Settings.touch ? 'toques' : 'sin camara');
    el.textContent = 'Manos ' + (hl.shown ? 'I' : '-') + (hr.shown ? 'D' : '-') + '  |  ' + track + '  |  juego ' + gfps.toFixed(0) + ' fps  |  ' +
      (P.started ? P.t.toFixed(1) + ' s' : 'listo') + '  |  alt ' + (P.pos[1] - 1).toFixed(1) + ' m' + (Tracker.error ? '  |  ' + Tracker.error : '');
  }

  const CTRL = [
    ['h', 'Empujón'],
    ['force', 'Fuerza del empujón', 0.3, 2.5, 0.05],
    ['dead', 'Velocidad mínima para empujar', 0.3, 4, 0.1],
    ['smooth', 'Suavizado de la mano', 0.3, 3, 0.1],
    ['reach', 'Alcance de las manos en pantalla', 0.5, 1.6, 0.05],
    ['h', 'Cámara y manos'],
    ['mirrorX', 'Espejar la cámara (izquierda y derecha)'],
    ['rot180', 'Girar la cámara 180°'],
    ['swap', 'Intercambiar mano izquierda y derecha'],
    ['sens', 'Sensibilidad del color de piel', 0.5, 1.8, 0.05],
    ['minHand', 'Tamaño mínimo para contar como mano (más alto = ignora lo lejano)', 0.005, 0.08, 0.005],
    ['handSize', 'Tamaño del dibujo de la mano', 0.2, 1.2, 0.05],
    ['bg', 'Ignorar lo que lleva 3 s sin moverse (paredes o muebles color piel)'],
    ['btn', 'Calibrar el color de piel de nuevo', 'recal'],
    ['touch', 'Tocar la pantalla simula las manos'],
    ['trk', 'Seguimiento de manos (reiniciar la app)', [['blob', 'Un punto por color de piel (liviano)'], ['mp', 'MediaPipe (pesado)']]],
    ['model', 'Detector de manos (reiniciar la app)', [['0', 'Rápido'], ['1', 'Preciso']]],
    ['camRes', 'Tamaño de la cámara (reiniciar la app)', [['320', 'Chico 320'], ['480', 'Medio 480'], ['640', 'Grande 640']]],
    ['h', 'Lentes del VR box'],
    ['vr', 'Modo VR (doble pantalla)'],
    ['ipd', 'Separación de ojos (m)', 0.04, 0.08, 0.001],
    ['fov', 'Campo de visión (grados)', 70, 120, 1],
    ['k1', 'Distorsión de lente k1', 0, 0.6, 0.01],
    ['k2', 'Distorsión de lente k2', 0, 0.3, 0.01],
    ['lensX', 'Centro de los lentes', -0.1, 0.1, 0.005],
    ['res', 'Calidad de imagen', 0.4, 1, 0.05],
    ['hud', 'Mostrar estado arriba']
  ];

  function buildSettings() {
    const box = $('sbody'); box.innerHTML = '';
    for (const c of CTRL) {
      if (c[0] === 'h') { const h = document.createElement('h3'); h.textContent = c[1]; box.appendChild(h); continue; }
      if (c[0] === 'btn') {
        const b = document.createElement('button'); b.textContent = c[1]; b.className = 'sbtn';
        b.onclick = () => { $('settings').style.display = 'none'; if (c[2] === 'recal') { if (Tracker.ready && Tracker.mode === 'blob') showCalib(true); else toast('Primero tocá Empezar', 2000); } };
        box.appendChild(b); continue;
      }
      const k = c[0], row = document.createElement('label'); row.className = 'row';
      const name = document.createElement('span'); name.textContent = c[1]; row.appendChild(name);
      let inp;
      if (typeof DEF[k] === 'boolean') {
        inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = !!Settings[k];
        inp.onchange = () => { Settings[k] = inp.checked; changed(k); };
      } else if (Array.isArray(c[2])) {
        inp = document.createElement('select');
        for (const o of c[2]) { const op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; inp.appendChild(op); }
        inp.value = String(Settings[k]);
        inp.onchange = () => { Settings[k] = inp.value; changed(k); };
      } else {
        inp = document.createElement('input'); inp.type = 'range'; inp.min = c[2]; inp.max = c[3]; inp.step = c[4]; inp.value = Settings[k];
        const val = document.createElement('b'); val.textContent = (+Settings[k]).toFixed(c[4] < 0.01 ? 3 : 2); row.appendChild(val);
        inp.oninput = () => { Settings[k] = +inp.value; val.textContent = (+inp.value).toFixed(c[4] < 0.01 ? 3 : 2); changed(k); };
      }
      row.appendChild(inp); box.appendChild(row);
    }
  }
  function changed(k) {
    save();
    if (['ipd', 'fov', 'vr'].indexOf(k) >= 0) applyCameras();
    if (k === 'res') { resScale = Settings.res; resize(); }
    if (k === 'touch') touchHint();
    if (k === 'hud') hud();
  }
  function touchHint() { if (Settings.touch) toast('Tocá la pantalla: la mitad izquierda es la mano izquierda y la derecha es la derecha', 3500); }

  $('btnReset').onclick = () => { resetPlayer(true); toast('Reiniciado', 1200); };
  $('btnSet').onclick = () => { buildSettings(); $('settings').style.display = 'block'; };
  $('sclose').onclick = () => { $('settings').style.display = 'none'; };
  $('sdef').onclick = () => { Object.assign(Settings, DEF); save(); buildSettings(); resScale = Settings.res; resize(); applyCameras(); };

  // modo "tocar la pantalla simula las manos" (sirve para probar sin camara)
  const ptr = new Map();
  function ptrPoint(e, active) {
    if (!Settings.touch) return;
    let slot = ptr.get(e.pointerId);
    if (slot === undefined) slot = e.clientX < vw / 2 ? 0 : 1;
    if (active) {
      ptr.set(e.pointerId, slot);
      Tracker.inject(slot, { x: e.clientX / vw, y: e.clientY / vh, size: 0.18 }, true);
    } else {
      ptr.delete(e.pointerId);
      Tracker.inject(slot, null, false);
    }
  }
  canvas.addEventListener('pointerdown', (e) => ptrPoint(e, true));
  canvas.addEventListener('pointermove', (e) => { if (ptr.has(e.pointerId)) ptrPoint(e, true); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(t, (e) => { if (ptr.has(e.pointerId)) ptrPoint(e, false); });

  // teclas: solo para probar en computadora
  window.addEventListener('keydown', (e) => {
    if (orient.has) return;
    if (e.key === 'ArrowLeft') look.yaw += 0.1; if (e.key === 'ArrowRight') look.yaw -= 0.1;
    if (e.key === 'ArrowUp') look.pitch = Math.min(1.4, look.pitch + 0.1); if (e.key === 'ArrowDown') look.pitch = Math.max(-1.4, look.pitch - 0.1);
  });

  // ---------------- inicio ----------------
  function beginCountdown() {
    try { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => { }); } catch (e) { }
    let n = 5;
    $('go').style.display = 'none'; $('touchGo').style.display = 'none';
    $('count').style.display = 'block';
    $('startMsg').textContent = 'Poné el celular en el VR box';
    const tick = () => {
      $('count').textContent = n;
      if (n-- <= 0) {
        $('start').style.display = 'none';
        recenter(); running = true;
        touchHint();
        return;
      }
      setTimeout(tick, 1000);
    };
    tick();
  }

  function showCalib(again) {
    if (again) { running = false; $('start').style.display = 'flex'; $('count').style.display = 'none'; }
    $('go').style.display = 'none'; $('touchGo').style.display = 'none';
    $('calib').style.display = 'block';
    $('startMsg').textContent = Tracker.calibrated ? 'Ya hay una calibración guardada. Podés calibrar otra vez o tocar Listo.' : 'Poné la palma abierta frente a la cámara trasera, dentro del cuadro blanco, y tocá Calibrar.';
    Tracker.setPreview($('prev'));
  }
  $('calBtn').onclick = () => {
    const r = Tracker.calibrate();
    $('startMsg').textContent = r.ok ? 'Calibrado con tu mano. Si los puntos rojos siguen a tus manos, tocá Listo.' : r.msg;
  };
  $('calDone').onclick = () => { Tracker.setPreview(null); $('calib').style.display = 'none'; beginCountdown(); };

  $('go').onclick = async () => {
    const btn = $('go'), note = $('startMsg');
    btn.disabled = true; $('touchGo').style.display = 'none';
    note.textContent = 'Pidiendo la cámara... si aparece una ventana, tocá Permitir';
    const ok = Tracker.ready ? true : await Tracker.start($('cam'));
    if (!ok) {
      btn.disabled = false; btn.textContent = 'Reintentar cámara';
      $('touchGo').style.display = 'inline-block';
      note.textContent = (Tracker.error || 'No se pudo iniciar el seguimiento') +
        '. Si nunca apareció la ventana de permiso, activá la Cámara en Ajustes del celular > Apps > Gtag VR Box > Permisos y tocá Reintentar.';
      return;
    }
    if (Tracker.mode === 'blob') showCalib(false); else beginCountdown();
  };
  $('touchGo').onclick = () => { Settings.touch = true; beginCountdown(); };

  // ---------------- arranque ----------------
  resize();
  recenter();
  hud();
  requestAnimationFrame(frame);

  // para pruebas automaticas
  window.__gtag = {
    Settings, P, boxes, look, resetPlayer, recenter, reachQuery,
    start() { running = true; $('start').style.display = 'none'; },
    step(dt, n) { for (let i = 0; i < (n || 1); i++) update(dt); },
    render, resize, applyCameras
  };
})();
