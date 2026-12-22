// Mano 3D: modelo "generic-hand" de immersive-web/webxr-input-profiles (licencia MIT, ver hand3d/LICENSE.md).
// Se carga el .glb sin modificar y se mueve con los 21 puntos de MediaPipe (codigo propio).
import * as THREE from './lib/three.module.min.js';

async function loadGlb(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  const dv = new DataView(buf); let off = 12, json = null, bin = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004E4942) bin = buf.slice(off + 8, off + 8 + len);
    off += 8 + len;
  }
  const acc = (i) => {
    const a = json.accessors[i], bv = json.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type];
    const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType];
    const o = (bv.byteOffset || 0) + (a.byteOffset || 0);
    return { data: new T(bin, o, a.count * n), n };
  };
  return { json, acc };
}

export async function createHand3D(url) {
  const { json, acc } = await loadGlb(url);
  const nodes = json.nodes.map((nd) => {
    const o = new THREE.Bone(); o.name = nd.name || '';
    if (nd.translation) o.position.fromArray(nd.translation);
    if (nd.rotation) o.quaternion.fromArray(nd.rotation);
    if (nd.scale) o.scale.fromArray(nd.scale);
    return o;
  });
  json.nodes.forEach((nd, i) => (nd.children || []).forEach((c) => nodes[i].add(nodes[c])));
  const sk = json.skins[0], prim = json.meshes[0].primitives[0];
  const geo = new THREE.BufferGeometry();
  const PA = acc(prim.attributes.POSITION), N = acc(prim.attributes.NORMAL), J = acc(prim.attributes.JOINTS_0), Wt = acc(prim.attributes.WEIGHTS_0), I = acc(prim.indices);
  geo.setAttribute('position', new THREE.BufferAttribute(PA.data, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(N.data, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(J.data), 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(Wt.data, 4));
  geo.setIndex(new THREE.BufferAttribute(I.data, 1));
  const ibm = acc(sk.inverseBindMatrices).data;
  const bones = sk.joints.map((j) => nodes[j]);
  const inv = bones.map((_, i) => new THREE.Matrix4().fromArray(ibm, i * 16));
  const mat = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, roughness: 0.55, metalness: 0.0, side: THREE.DoubleSide, transparent: true, opacity: 1 });
  const mesh = new THREE.SkinnedMesh(geo, mat); mesh.frustumCulled = false;
  const scn = json.scenes[json.scene || 0];
  const rootObj = new THREE.Group();
  scn.nodes.forEach((n) => { if (json.nodes[n].mesh === undefined) rootObj.add(nodes[n]); });
  const meshNodeIdx = json.nodes.findIndex((n) => n.mesh !== undefined);
  const mn = json.nodes[meshNodeIdx];
  if (mn.translation) mesh.position.fromArray(mn.translation); if (mn.rotation) mesh.quaternion.fromArray(mn.rotation); if (mn.scale) mesh.scale.fromArray(mn.scale);
  rootObj.add(mesh); rootObj.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones, inv), mesh.matrixWorld);

  const wrist = bones[0];
  // en este modelo todas las articulaciones cuelgan de un mismo nodo: cada una se coloca directo en su posicion
  const rest = bones.map((b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld));
  const restQ = bones.map((b) => b.quaternion.clone());
  // landmark de MediaPipe de cada articulacion (orden WebXR). Los metacarpos no tienen landmark: se ubican entre la muneca y la falange proximal
  const LM = [0, 1, 2, 3, 4, -5, 5, 6, 7, 8, -9, 9, 10, 11, 12, -13, 13, 14, 15, 16, -17, 17, 18, 19, 20];
  const NEXT = [-1, 2, 3, 4, -1, 6, 7, 8, 9, -1, 11, 12, 13, 14, -1, 16, 17, 18, 19, -1, 21, 22, 23, 24, -1];   // hacia donde apunta el hueso
  const NEXT_FIX = NEXT.slice(); NEXT_FIX[1] = 2; NEXT_FIX[2] = 3; NEXT_FIX[3] = 4;
  NEXT_FIX[5] = 6; NEXT_FIX[10] = 11; NEXT_FIX[15] = 16; NEXT_FIX[20] = 21;
  const tFrac = [5, 10, 15, 20].map((m) => { const a = rest[0], b2 = rest[m + 1], p = rest[m]; const d = b2.clone().sub(a); return Math.max(0, Math.min(0.9, p.clone().sub(a).dot(d) / d.lengthSq())); });
  const restDir = bones.map((_, i) => (NEXT_FIX[i] < 0 ? null : rest[NEXT_FIX[i]].clone().sub(rest[i]).normalize()));
  function basis(a, b) {
    const x = a.clone().normalize(), z = new THREE.Vector3().crossVectors(a, b).normalize(), y = new THREE.Vector3().crossVectors(z, x);
    return new THREE.Matrix4().makeBasis(x, y, z);
  }
  const rBasis = basis(rest[11].clone().sub(rest[0]), rest[20].clone().sub(rest[6]));
  const restLen = rest[11].distanceTo(rest[0]);
  const Rp = new THREE.Quaternion(), mT = new THREE.Matrix4(), swing = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  const a1 = new THREE.Vector3(), b1 = new THREE.Vector3(), d1 = new THREE.Vector3(), d2 = new THREE.Vector3(), pos = new THREE.Vector3();
  const P = Array.from({ length: 25 }, () => new THREE.Vector3());
  const lastSwing = new THREE.Quaternion();
  // pts: 21 puntos (metros, espacio de la camara). Si un dedo tiene datos raros no revienta: se sigue con lo que haya.
  function pose(pts) {
    // posiciones de las 25 articulaciones
    for (let i = 0; i < 25; i++) {
      if (LM[i] >= 0 || i === 0) P[i].copy(pts[Math.abs(LM[i])]);
    }
    [5, 10, 15, 20].forEach((m, k) => P[m].copy(pts[0]).lerp(pts[Math.abs(LM[m])], tFrac[k]));
    // orientacion de la palma a partir de la muneca, el dedo medio y el ancho de la palma
    a1.copy(pts[9]).sub(pts[0]); b1.copy(pts[17]).sub(pts[5]);
    if (a1.lengthSq() < 1e-12 || b1.lengthSq() < 1e-12) return;
    mT.copy(basis(a1, b1)).multiply(new THREE.Matrix4().copy(rBasis).transpose());
    Rp.setFromRotationMatrix(mT);
    const s = a1.length() / restLen;
    for (let i = 0; i < 25; i++) {
      const b = bones[i];
      b.position.copy(P[i]); b.scale.setScalar(s);
      q2.copy(Rp).multiply(restQ[i]);
      if (restDir[i]) {
        d1.copy(restDir[i]).applyQuaternion(Rp);
        d2.copy(P[NEXT_FIX[i]]).sub(P[i]);
        if (d2.lengthSq() > 1e-12) { d2.normalize(); swing.setFromUnitVectors(d1, d2); lastSwing.copy(swing); } else swing.identity();
        b.quaternion.copy(swing).multiply(q2);
      } else {
        b.quaternion.copy(lastSwing).multiply(q2);   // las puntas siguen al hueso anterior
      }
    }
  }
  return { root: rootObj, mesh, mat, pose };
}
