// Mundo de fisicas: bloques fijos que construis, objetos que agarras y tiras, y caminar por el mundo.
import * as THREE from './lib/three.module.min.js';
import * as CANNON from './lib/cannon-es.js';

const CELL = 0.5, MAXB = 600, MAXD = 60, REACH = 9, EYE_H = 1.25, PR = 0.35;
const COLORS = [0xe8e8ee, 0xff5a5a, 0xffb347, 0xffe066, 0x62d26f, 0x4da3ff, 0xb07cff, 0x8a8f99];
export const COLOR_HEX = COLORS.map((c) => '#' + c.toString(16).padStart(6, '0'));
export const SHAPES = [
  { id: 'cubo', label: 'Cubo' }, { id: 'esfera', label: 'Esfera' }, { id: 'barra', label: 'Barra' },
  { id: 'tabla', label: 'Tabla' }, { id: 'pelota', label: 'Pelota' },
];
const SHAPE_DEF = {
  cubo: () => ({ geo: new THREE.BoxGeometry(0.4, 0.4, 0.4), shape: new CANNON.Box(new CANNON.Vec3(0.2, 0.2, 0.2)), mass: 1.0, mat: 'def' }),
  esfera: () => ({ geo: new THREE.SphereGeometry(0.22, 20, 14), shape: new CANNON.Sphere(0.22), mass: 0.8, mat: 'def' }),
  barra: () => ({ geo: new THREE.BoxGeometry(1.0, 0.12, 0.12), shape: new CANNON.Box(new CANNON.Vec3(0.5, 0.06, 0.06)), mass: 1.2, mat: 'def' }),
  tabla: () => ({ geo: new THREE.BoxGeometry(0.8, 0.06, 0.4), shape: new CANNON.Box(new CANNON.Vec3(0.4, 0.03, 0.2)), mass: 1.0, mat: 'def' }),
  pelota: () => ({ geo: new THREE.SphereGeometry(0.4, 24, 16), shape: new CANNON.Sphere(0.4), mass: 0.6, mat: 'ball' }),
};

function borderTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 128);
  x.fillStyle = 'rgba(0,0,0,0.20)'; x.fillRect(0, 0, 128, 6); x.fillRect(0, 122, 128, 6); x.fillRect(0, 0, 6, 128); x.fillRect(122, 0, 6, 128);
  x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(8, 8, 112, 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function createGame(env) {
  const { scene, centerCam, bgMat, camOk } = env;
  const group = new THREE.Group(); group.visible = false; scene.add(group);

  // ---------- luces y piso
  group.add(new THREE.HemisphereLight(0xffffff, 0x556070, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 8, 2); group.add(sun);
  const grid = new THREE.GridHelper(60, 120, 0xffffff, 0xffffff);
  grid.material.transparent = true; grid.material.opacity = 0.22; grid.material.depthWrite = false; grid.position.y = 0.003; group.add(grid);
  const floorVis = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0x20242c, transparent: true, opacity: 0.35, depthWrite: false }));
  floorVis.rotation.x = -Math.PI / 2; group.add(floorVis);

  // ---------- fisica
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = true; world.solver.iterations = 8;
  const mDef = new CANNON.Material('def'), mBall = new CANNON.Material('ball'), mPlayer = new CANNON.Material('player');
  world.defaultContactMaterial.friction = 0.45; world.defaultContactMaterial.restitution = 0.15;
  world.addContactMaterial(new CANNON.ContactMaterial(mDef, mDef, { friction: 0.45, restitution: 0.15 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mBall, mDef, { friction: 0.4, restitution: 0.72 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mBall, mBall, { friction: 0.3, restitution: 0.8 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mPlayer, mDef, { friction: 0, restitution: 0 }));
  world.addContactMaterial(new CANNON.ContactMaterial(mPlayer, mBall, { friction: 0, restitution: 0.1 }));
  const floorBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: mDef });
  floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0); world.addBody(floorBody);

  const player = new CANNON.Body({ mass: 4, shape: new CANNON.Sphere(PR), material: mPlayer, fixedRotation: true, linearDamping: 0.02, allowSleep: false });
  player.position.set(0, PR + 0.02, 0); world.addBody(player);
  let grounded = 0;

  // ---------- bloques fijos (una sola malla con instancias)
  const bTex = borderTexture();
  const bMat = new THREE.MeshLambertMaterial({ map: bTex });
  const bMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, CELL, CELL), bMat, MAXB);
  bMesh.count = 0; bMesh.frustumCulled = false;
  bMesh.setColorAt(0, new THREE.Color(1, 1, 1));
  group.add(bMesh);
  const blocks = [];                 // { ix, iy, iz, ci, body }
  const bKey = new Map();            // "ix,iy,iz" -> indice en blocks
  const key = (ix, iy, iz) => ix + ',' + iy + ',' + iz;
  const tmpM = new THREE.Matrix4(), tmpC = new THREE.Color();
  function writeInstance(i) {
    const b = blocks[i];
    tmpM.makeTranslation((b.ix + 0.5) * CELL, (b.iy + 0.5) * CELL, (b.iz + 0.5) * CELL);
    bMesh.setMatrixAt(i, tmpM); bMesh.setColorAt(i, tmpC.setHex(COLORS[b.ci]));
  }
  function touchBlocks() {
    bMesh.count = blocks.length; bMesh.instanceMatrix.needsUpdate = true;
    if (bMesh.instanceColor) bMesh.instanceColor.needsUpdate = true;
    bMesh.computeBoundingSphere(); saveSoon();
  }
  function addBlock(ix, iy, iz, ci, quiet) {
    if (blocks.length >= MAXB || iy < 0 || bKey.has(key(ix, iy, iz))) return false;
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(CELL / 2, CELL / 2, CELL / 2)), material: mDef });
    body.position.set((ix + 0.5) * CELL, (iy + 0.5) * CELL, (iz + 0.5) * CELL); world.addBody(body);
    blocks.push({ ix, iy, iz, ci, body }); bKey.set(key(ix, iy, iz), blocks.length - 1);
    writeInstance(blocks.length - 1);
    if (!quiet) touchBlocks();
    return true;
  }
  function removeBlock(i) {
    const b = blocks[i]; if (!b) return;
    world.removeBody(b.body); bKey.delete(key(b.ix, b.iy, b.iz));
    const last = blocks.length - 1;
    if (i !== last) { blocks[i] = blocks[last]; bKey.set(key(blocks[i].ix, blocks[i].iy, blocks[i].iz), i); writeInstance(i); }
    blocks.pop(); touchBlocks();
  }
  let saveT = 0;
  function saveSoon() { clearTimeout(saveT); saveT = setTimeout(save, 600); }
  function save() {
    try { localStorage.setItem('sh_world', JSON.stringify(blocks.map((b) => [b.ix, b.iy, b.iz, b.ci]))); } catch (e) { /* sin almacenamiento */ }
  }
  function load() {
    try {
      const a = JSON.parse(localStorage.getItem('sh_world') || '[]');
      if (Array.isArray(a)) for (const r of a) if (Array.isArray(r) && r.length === 4 && r.every(Number.isInteger) && r[3] >= 0 && r[3] < COLORS.length) addBlock(r[0], r[1], r[2], r[3], true);
      touchBlocks();
    } catch (e) { /* mundo vacio */ }
  }

  // ---------- objetos dinamicos
  const dyn = [];                    // { mesh, body }
  const dynMeshes = [];
  const dynMats = COLORS.map((c) => new THREE.MeshLambertMaterial({ color: c }));
  function spawn(shapeId, pos, ci) {
    const d = SHAPE_DEF[shapeId](); if (!d) return null;
    const body = new CANNON.Body({ mass: d.mass, shape: d.shape, material: d.mat === 'ball' ? mBall : mDef, linearDamping: 0.03, angularDamping: 0.12, allowSleep: true, sleepSpeedLimit: 0.15, sleepTimeLimit: 0.6 });
    body.position.set(pos.x, pos.y, pos.z); world.addBody(body);
    const mesh = new THREE.Mesh(d.geo, dynMats[ci % dynMats.length]);
    mesh.userData.body = body; group.add(mesh);
    dyn.push({ mesh, body }); dynMeshes.push(mesh);
    while (dyn.length > MAXD) dropDyn(0);
    return body;
  }
  function dropDyn(i) {
    const o = dyn[i]; if (!o) return;
    if (held && held.body === o.body) held = null;
    world.removeBody(o.body); group.remove(o.mesh); o.mesh.geometry.dispose();
    dyn.splice(i, 1); dynMeshes.splice(i, 1);
  }

  // ---------- vista previa del bloque a colocar
  const ghost = new THREE.Mesh(new THREE.BoxGeometry(CELL * 1.02, CELL * 1.02, CELL * 1.02), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false }));
  ghost.visible = false; ghost.renderOrder = 3; group.add(ghost);
  const ghostEdges = new THREE.LineSegments(new THREE.EdgesGeometry(ghost.geometry), new THREE.LineBasicMaterial({ color: 0xffffff }));
  ghost.add(ghostEdges);

  // ---------- estado
  const S = { active: false, mode: 'construir', shape: 'cubo', color: 1, bgCam: true, clearArm: 0, msg: '', version: 0 };
  const eye = new THREE.Vector3(0, PR + 0.02 + EYE_H, 0);
  const rc = new THREE.Raycaster(); rc.far = REACH;
  const fwd = new THREE.Vector3(), tgt = new THREE.Vector3(), tv = new THREE.Vector3();
  let held = null, prevPinch = false, prevJump = false, lastCell = '', lastPlaceT = 0, vx = 0, vz = 0, trk = false, ox = 0, oz = 0;

  function bump() { S.version++; }
  function aim(inp) {
    rc.setFromCamera({ x: inp.x, y: inp.y }, centerCam);
    return rc.ray;
  }
  function target(ray) {
    // celda a la que apunta el rayo: sobre un bloque o sobre el piso
    let best = null;
    rc.far = REACH;
    const hits = rc.intersectObject(bMesh, false);
    if (hits.length) {
      const h = hits[0]; const n = h.face ? h.face.normal.clone() : new THREE.Vector3(0, 1, 0);
      best = { p: h.point.clone(), n, dist: h.distance, bi: h.instanceId };
    }
    if (ray.direction.y < -0.001) {
      const t = -ray.origin.y / ray.direction.y;
      if (t > 0 && t < REACH && (!best || t < best.dist)) best = { p: ray.at(t, new THREE.Vector3()), n: new THREE.Vector3(0, 1, 0), dist: t, bi: -1 };
    }
    return best;
  }
  function cellOf(p, n) {
    return [Math.floor((p.x + n.x * 0.01) / CELL), Math.floor((p.y + n.y * 0.01) / CELL), Math.floor((p.z + n.z * 0.01) / CELL)];
  }
  function playerOverlaps(ix, iy, iz) {
    const cx = (ix + 0.5) * CELL, cy = (iy + 0.5) * CELL, cz = (iz + 0.5) * CELL, P = player.position;
    return Math.abs(cx - P.x) < CELL / 2 + PR && Math.abs(cz - P.z) < CELL / 2 + PR && cy + CELL / 2 > P.y - PR && cy - CELL / 2 < P.y + PR + 0.3;
  }

  function update(dt, now, inp) {
    if (!S.active) return;
    // --- caminar y saltar con la mano
    const ph = player;
    if (inp.walk) {
      fwd.set(0, 0, -1).applyQuaternion(centerCam.quaternion); fwd.y = 0;
      if (fwd.lengthSq() > 1e-4) { fwd.normalize(); tgt.copy(fwd).multiplyScalar(2.3); } else tgt.set(0, 0, 0);
    } else tgt.set(0, 0, 0);
    if (inp.track) {
      // 6DoF: el jugador va hacia donde estas realmente (los bloques lo frenan)
      if (!trk) { trk = true; ox = ph.position.x; oz = ph.position.z; }
      vx = Math.max(-7, Math.min(7, (ox + inp.track.x - ph.position.x) * 12));
      vz = Math.max(-7, Math.min(7, (oz + inp.track.z - ph.position.z) * 12));
    } else {
      trk = false;
      const k = 1 - Math.exp(-dt * 9);
      vx += (tgt.x - vx) * k; vz += (tgt.z - vz) * k;
    }
    ph.velocity.x = vx; ph.velocity.z = vz;
    grounded = Math.max(0, grounded - dt);
    if (ph.position.y < PR + 0.06) grounded = Math.max(grounded, 0.05);
    const jumpEdge = (inp.jump && !prevJump) || inp.jumpNow;
    if (jumpEdge && grounded > 0) { ph.velocity.y = 4.3; grounded = 0; }
    prevJump = inp.jump;

    // --- manos: construir / borrar / objetos
    const ray = inp.vis && !inp.overUI ? aim(inp) : null;
    const down = inp.pinch && !prevPinch, up = !inp.pinch && prevPinch;
    prevPinch = inp.pinch;
    let ghostOn = false;
    if (S.mode === 'construir' && ray && !held) {
      const t = target(ray);
      if (t && t.bi !== undefined) {
        const c = cellOf(t.p, t.n);
        const free = c[1] >= 0 && !bKey.has(key(c[0], c[1], c[2])) && !playerOverlaps(c[0], c[1], c[2]);
        ghost.position.set((c[0] + 0.5) * CELL, (c[1] + 0.5) * CELL, (c[2] + 0.5) * CELL);
        ghost.material.color.setHex(free ? COLORS[S.color] : 0xff3030); ghostEdges.material.color.setHex(free ? 0xffffff : 0xff3030); ghostOn = true;
        const ck = c.join(',');
        if (free && inp.pinch && (down || (ck !== lastCell && now - lastPlaceT > 260))) { if (addBlock(c[0], c[1], c[2], S.color)) { lastCell = ck; lastPlaceT = now; } }
      }
    } else if (S.mode === 'borrar' && ray) {
      const t = target(ray);
      if (t && t.bi >= 0) {
        const b = blocks[t.bi];
        ghost.position.set((b.ix + 0.5) * CELL, (b.iy + 0.5) * CELL, (b.iz + 0.5) * CELL);
        ghost.material.color.setHex(0xff3030); ghostEdges.material.color.setHex(0xff3030); ghostOn = true;
        if (down) removeBlock(t.bi);
      }
    } else if (S.mode === 'objetos') {
      if (down && ray) {
        rc.far = REACH;
        const hits = rc.intersectObjects(dynMeshes, false);
        if (hits.length) {
          const body = hits[0].object.userData.body;
          held = { body, dist: Math.max(0.6, Math.min(7, hits[0].distance)), hs0: Math.max(0.02, inp.size || 0.2) };
        } else {
          const p = ray.at(1.9, tv.set(0, 0, 0)); p.y = Math.max(0.3, p.y);
          spawn(S.shape, p, S.color);
        }
      }
      if (held && inp.pinch && inp.vis) {
        const r = aim(inp);
        const scale = Math.max(0.45, Math.min(2.4, held.hs0 / Math.max(0.02, inp.size || held.hs0)));
        r.at(held.dist * scale, tgt);
        tgt.y = Math.max(0.15, tgt.y);
        const b = held.body;
        b.wakeUp();
        b.velocity.set((tgt.x - b.position.x) * 14, (tgt.y - b.position.y) * 14, (tgt.z - b.position.z) * 14);
        const sp = b.velocity.length(); if (sp > 16) b.velocity.scale(16 / sp, b.velocity);
        b.angularVelocity.scale(0.9, b.angularVelocity);
      }
      if (held && (up || !inp.pinch)) held = null;
    }
    ghost.visible = ghostOn;
    if (S.mode !== 'objetos') held = null;

    // --- avanzar la fisica
    world.step(1 / 60, dt, 3);
    for (const c of world.contacts) {   // apoyado en algo: algun contacto del jugador empuja hacia arriba
      if (c.bi !== player && c.bj !== player) continue;
      const ny = c.bi === player ? -c.ni.y : c.ni.y;
      if (ny > 0.55) { grounded = 0.12; break; }
    }
    if (ph.position.y < -15 || !Number.isFinite(ph.position.y)) { ph.position.set(0, PR + 0.02, 0); ph.velocity.set(0, 0, 0); }
    for (const o of dyn) {
      o.mesh.position.copy(o.body.position); o.mesh.quaternion.copy(o.body.quaternion);
      if (o.body.position.y < -20) { o.body.position.set(0, 3, -1.5); o.body.velocity.set(0, 0, 0); }
    }
    eye.set(ph.position.x, ph.position.y + EYE_H + (inp.track ? Math.max(-0.6, Math.min(0.5, inp.track.y)) : 0), ph.position.z);
    if (S.clearArm && now > S.clearArm) { S.clearArm = 0; bump(); }
  }

  function setBg() { bgMat.uniforms.uHas.value = S.active && !S.bgCam ? 0 : (camOk() ? 1 : 0); }
  return {
    S, eye, update, bump, setBg, COLORS, COLOR_HEX,
    get active() { return S.active; },
    enter() {
      S.active = true; group.visible = true; load();
      player.position.set(0, PR + 0.02, 0); player.velocity.set(0, 0, 0); vx = vz = 0; held = null; prevPinch = true;
      eye.set(0, PR + 0.02 + EYE_H, 0); setBg(); bump();
    },
    exit() { S.active = false; group.visible = false; held = null; ghost.visible = false; save(); for (let i = blocks.length - 1; i >= 0; i--) { world.removeBody(blocks[i].body); } blocks.length = 0; bKey.clear(); bMesh.count = 0; for (let i = dyn.length - 1; i >= 0; i--) dropDyn(i); setBg(); },
    setMode(m) { S.mode = m; held = null; bump(); },
    setShape(s) { S.shape = s; bump(); },
    cycleColor() { S.color = (S.color + 1) % COLORS.length; bump(); },
    toggleBg() { S.bgCam = !S.bgCam; setBg(); bump(); },
    clearAll(now) {
      if (S.clearArm && now < S.clearArm) {
        for (let i = blocks.length - 1; i >= 0; i--) { world.removeBody(blocks[i].body); }
        blocks.length = 0; bKey.clear(); touchBlocks();
        for (let i = dyn.length - 1; i >= 0; i--) dropDyn(i);
        S.clearArm = 0; bump(); return true;
      }
      S.clearArm = now + 3500; bump(); return false;
    },
    blockCount: () => blocks.length,
    dynCount: () => dyn.length,
    _world: world, _player: player,
  };
}
