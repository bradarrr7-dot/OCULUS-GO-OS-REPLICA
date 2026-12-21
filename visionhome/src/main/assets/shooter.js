// Tiro al blanco: apuntas con la mano, el gesto OK dispara, aparecen blancos alrededor.
import * as THREE from './lib/three.module.min.js';
import { sfx } from './audio.js';

function targetTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const rings = ['#ffffff', '#e23b3b', '#ffffff', '#e23b3b', '#ffffff', '#e23b3b'];
  for (let i = 0; i < rings.length; i++) { x.fillStyle = rings[i]; x.beginPath(); x.arc(128, 128, 126 - i * 21, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = '#2a2a2a'; x.beginPath(); x.arc(128, 128, 14, 0, Math.PI * 2); x.fill();
  x.lineWidth = 6; x.strokeStyle = '#222'; x.beginPath(); x.arc(128, 128, 125, 0, Math.PI * 2); x.stroke();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}

export function createShooter(env) {
  const { scene, centerCam } = env;
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  group.add(new THREE.HemisphereLight(0xffffff, 0x5a6270, 1.7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(1, 3, 2); group.add(sun);
  const tTex = targetTexture();

  // ---------- pistola
  const gun = new THREE.Group();
  const dark = new THREE.MeshPhongMaterial({ color: 0x2b2f36, shininess: 90 }), mid = new THREE.MeshPhongMaterial({ color: 0x4c525c, shininess: 60 }), acc = new THREE.MeshPhongMaterial({ color: 0xff7a1a });
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.24), mid); slide.position.set(0, 0.02, -0.04); gun.add(slide);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.07, 12), dark); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.19); gun.add(barrel);
  const tipM = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.012, 12), acc); tipM.rotation.x = Math.PI / 2; tipM.position.set(0, 0.02, -0.228); gun.add(tipM);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.2), dark); frame.position.set(0, -0.015, -0.02); gun.add(frame);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.115, 0.055), dark); grip.position.set(0, -0.075, 0.06); grip.rotation.x = 0.22; gun.add(grip);
  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.004, 6, 14, Math.PI), dark); guard.rotation.set(0, 0, Math.PI); guard.rotation.y = Math.PI / 2; guard.position.set(0, -0.04, -0.01); gun.add(guard);
  const trig = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.03, 0.01), acc); trig.position.set(0, -0.035, 0.0); gun.add(trig);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.012, 0.01), acc); sight.position.set(0, 0.053, 0.06); gun.add(sight);
  const flashM = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 10), new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0, depthWrite: false }));
  flashM.rotation.x = -Math.PI / 2; flashM.position.set(0, 0.02, -0.29); gun.add(flashM);
  gun.traverse((o) => { if (o.isMesh) o.renderOrder = 8; });
  group.add(gun);

  const S = { score: 0, hits: 0, shots: 0, streak: 0, best: 0, running: false, diff: 1, version: 0 };
  const targets = [], fx = [], tracers = [];
  const bump = () => { S.version++; };
  let prevPinch = false, nextSpawn = 0, recoil = 0, flashT = 0;

  function spawn(now) {
    const d = [{ life: 9, move: 0, size: 0.55, cap: 3 }, { life: 6.5, move: 0.5, size: 0.42, cap: 4 }, { life: 4.5, move: 1.0, size: 0.32, cap: 5 }][S.diff];
    if (targets.length >= d.cap) return;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(centerCam.quaternion); const yaw = Math.atan2(-fwd.x, -fwd.z);
    const az = yaw + (Math.random() - 0.5) * 1.7, el = (Math.random() - 0.35) * 0.55, dist = 4 + Math.random() * 5;
    const p = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(env.eye);
    p.y = Math.max(p.y, env.eye.y - 1.0);
    const m = new THREE.Mesh(new THREE.CircleGeometry(d.size, 40), new THREE.MeshBasicMaterial({ map: tTex, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    m.position.copy(p); m.lookAt(env.eye); group.add(m);
    targets.push({ m, born: now, life: d.life * 1000, size: d.size, base: p.clone(), amp: d.move * (0.5 + Math.random()), ph: Math.random() * 6.28, axis: Math.random() < 0.5 ? 0 : 1 });
  }
  function burst(p, col) {
    const g = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false }));
    g.position.copy(p); group.add(g); fx.push({ m: g, t: 0 });
  }
  function fire(rr, now) {
    S.shots++; recoil = 1; flashT = 0.07; sfx.shot();
    const rc = new THREE.Raycaster(rr.origin, rr.direction, 0, 60);
    const hits = rc.intersectObjects(targets.map((t) => t.m), false);
    // trazo de la bala
    const end = hits.length ? hits[0].point : rr.at(25, new THREE.Vector3());
    const start = gun.localToWorld(new THREE.Vector3(0, 0.02, -0.24));
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const ln = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9 })); group.add(ln); tracers.push({ m: ln, t: 0 });
    if (hits.length) {
      const h = hits[0], ti = targets.findIndex((t) => t.m === h.object);
      const t = targets[ti];
      const local = h.point.clone().sub(t.m.position); const d = local.length() / t.size;   // 0 centro, 1 borde
      const pts = d < 0.12 ? 100 : d < 0.4 ? 50 : d < 0.7 ? 25 : 10;
      S.hits++; S.streak++; S.best = Math.max(S.best, S.streak); S.score += pts + Math.min(50, (S.streak - 1) * 5);
      burst(h.point, d < 0.12 ? 0xffd700 : 0xff5a3c); sfx.hit();
      group.remove(t.m); t.m.geometry.dispose(); t.m.material.dispose(); targets.splice(ti, 1);
      env.flash(d < 0.12 ? '¡Centro! +' + pts : '+' + pts, 700);
    } else { S.streak = 0; sfx.miss(); }
    bump();
  }

  const mkRay = env.mkRay;
  function update(dt, now, inp) {
    const down = inp.pinch && !prevPinch; prevPinch = inp.pinch;
    // la pistola sigue a la mano y apunta hacia donde apuntas
    const rr = mkRay(inp.vis ? inp.x : 0, inp.vis ? inp.y - 0.0 : -0.25);
    const dirv = rr.direction.clone();
    const posG = rr.origin.clone().addScaledVector(dirv, 0.55);
    const q = new THREE.Vector3(0.17, -0.13, 0).applyQuaternion(centerCam.quaternion); posG.add(q);
    recoil = Math.max(0, recoil - dt * 7);
    gun.position.copy(posG).addScaledVector(dirv, -0.05 * recoil);
    gun.up.set(0, 1, 0); gun.lookAt(posG.clone().sub(dirv)); gun.rotateX(0.35 * recoil);
    flashT = Math.max(0, flashT - dt); flashM.material.opacity = flashT > 0 ? 0.95 : 0;
    trig.position.z = recoil > 0.3 ? 0.01 : 0.0;

    if (down && inp.vis && !inp.overUI) { if (S.running) fire(rr, now); else { S.shots += 0; sfx.miss(); } }
    if (S.running) {
      if (now > nextSpawn) { spawn(now); nextSpawn = now + [1100, 800, 600][S.diff] * (0.7 + Math.random() * 0.6); }
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i], age = now - t.born;
        t.m.material.opacity = Math.min(1, age / 250, (t.life - age) / 300 + 0.05);
        const s = Math.sin(age / 1000 * (0.9 + t.amp) + t.ph) * t.amp;
        t.m.position.copy(t.base); if (t.axis === 0) t.m.position.x += s; else t.m.position.y += s * 0.5;
        t.m.lookAt(env.eye);
        if (age > t.life) { group.remove(t.m); t.m.geometry.dispose(); t.m.material.dispose(); targets.splice(i, 1); if (S.streak) { S.streak = 0; bump(); } }
      }
    }
    for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.t += dt; f.m.scale.setScalar(1 + f.t * 9); f.m.material.opacity = Math.max(0, 0.9 - f.t * 3); if (f.t > 0.3) { group.remove(f.m); f.m.geometry.dispose(); f.m.material.dispose(); fx.splice(i, 1); } }
    for (let i = tracers.length - 1; i >= 0; i--) { const f = tracers[i]; f.t += dt; f.m.material.opacity = Math.max(0, 0.9 - f.t * 9); if (f.t > 0.12) { group.remove(f.m); f.m.geometry.dispose(); f.m.material.dispose(); tracers.splice(i, 1); } }
  }
  function clearTargets() { for (const t of targets) { group.remove(t.m); t.m.geometry.dispose(); t.m.material.dispose(); } targets.length = 0; }
  return {
    S, group, update, bump, targetCount: () => targets.length,
    enter() { group.visible = true; prevPinch = true; clearTargets(); Object.assign(S, { score: 0, hits: 0, shots: 0, streak: 0, best: 0, running: false }); bump(); },
    exit() { clearTargets(); group.visible = false; S.running = false; },
    toggle() { S.running = !S.running; nextSpawn = performance.now() + 500; bump(); },
    reset() { clearTargets(); Object.assign(S, { score: 0, hits: 0, shots: 0, streak: 0, best: 0 }); bump(); },
    cycleDiff() { S.diff = (S.diff + 1) % 3; clearTargets(); bump(); },
  };
}
