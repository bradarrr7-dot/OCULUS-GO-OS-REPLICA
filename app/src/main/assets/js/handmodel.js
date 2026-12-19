/* Mano plana de color menta, como en el clip de referencia. Dibujo propio.
 * Pose fija (sin dedos que se cierran) y un solo dibujo por mano para gastar lo minimo. */
(function () {
  'use strict';

  function fingerShape(w, L) {
    const s = new THREE.Shape();
    const r = w / 2;
    s.moveTo(-r, 0);
    s.lineTo(-r, L - r);
    s.absarc(0, L - r, r, Math.PI, 0, true);
    s.lineTo(r, 0);
    s.closePath();
    return s;
  }

  function palmShape() {
    const s = new THREE.Shape();
    s.moveTo(-0.34, -0.95);
    s.lineTo(0.34, -0.95);
    s.quadraticCurveTo(0.42, -0.6, 0.5, -0.05);
    s.lineTo(0.5, 0.3);
    s.lineTo(-0.5, 0.3);
    s.lineTo(-0.5, -0.05);
    s.quadraticCurveTo(-0.42, -0.6, -0.34, -0.95);
    return s;
  }

  // dedos de la mano que tiene el pulgar a la izquierda: base (x,y), largo, ancho, inclinacion en grados
  const FINGERS = [
    { x: -0.33, y: 0.22, L: 0.95, w: 0.21, a: 10 },   // indice
    { x: -0.11, y: 0.28, L: 1.08, w: 0.21, a: 2 },    // medio
    { x: 0.11, y: 0.26, L: 0.98, w: 0.21, a: -7 },    // anular
    { x: 0.32, y: 0.16, L: 0.78, w: 0.2, a: -18 },    // menique
    { x: -0.4, y: -0.22, L: 0.82, w: 0.24, a: 64 }    // pulgar
  ];

  // junta palma y dedos en una sola geometria
  function mergedGeometry() {
    const parts = [new THREE.ShapeGeometry(palmShape(), 6)];
    const axis = new THREE.Vector3(0, 0, 1), one = new THREE.Vector3(1, 1, 1);
    for (const f of FINGERS) {
      const g = new THREE.ShapeGeometry(fingerShape(f.w, f.L), 6);
      g.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(f.x, f.y, 0),
        new THREE.Quaternion().setFromAxisAngle(axis, (f.a * Math.PI) / 180),
        one));
      parts.push(g);
    }
    let vc = 0, ic = 0;
    for (const p of parts) { vc += p.attributes.position.count; ic += p.index.count; }
    const pos = new Float32Array(vc * 3), idx = new Uint16Array(ic);
    let vo = 0, io = 0;
    for (const p of parts) {
      pos.set(p.attributes.position.array, vo * 3);
      const pi = p.index.array;
      for (let i = 0; i < pi.length; i++) idx[io++] = pi[i] + vo;
      vo += p.attributes.position.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }

  const geo = mergedGeometry();

  function create(isLeft, color) {
    const mat = new THREE.MeshBasicMaterial({ color: color || 0x35e8b2, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 20;
    // el modelo base tiene el pulgar a la izquierda; la mano izquierda es el reflejo (pulgar hacia el centro en las dos)
    mesh.scale.x = isLeft ? -1 : 1;
    const group = new THREE.Group();
    group.add(mesh);
    return { group, material: mat };
  }

  window.HandModel = { create };
})();
