/* Mano plana de color menta, como en el clip de referencia. Dibujo propio. */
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
    { x: 0.32, y: 0.16, L: 0.78, w: 0.2, a: -18 }     // menique
  ];
  const THUMB = { x: -0.4, y: -0.22, L: 0.82, w: 0.24, a: 64 };

  function create(isLeft, color) {
    const mat = new THREE.MeshBasicMaterial({ color: color || 0x35e8b2, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
    const group = new THREE.Group();
    const inner = new THREE.Group();
    group.add(inner);
    // El modelo base tiene el pulgar a la izquierda (mano derecha, pulgar hacia el centro).
    // La mano izquierda es el reflejo: el pulgar queda a la derecha, tambien hacia el centro.
    inner.scale.x = isLeft ? -1 : 1;
    const palm = new THREE.Mesh(new THREE.ShapeGeometry(palmShape(), 8), mat);
    palm.renderOrder = 20;
    inner.add(palm);

    const pivots = [];
    function addFinger(f, idx) {
      const pivot = new THREE.Group();
      pivot.position.set(f.x, f.y, 0);
      pivot.rotation.z = (f.a * Math.PI) / 180;
      const holder = new THREE.Group();
      const m = new THREE.Mesh(new THREE.ShapeGeometry(fingerShape(f.w, f.L), 8), mat);
      m.renderOrder = 20;
      holder.add(m);
      pivot.add(holder);
      inner.add(pivot);
      pivots[idx] = holder;
    }
    FINGERS.forEach((f, i) => addFinger(f, i + 1));
    addFinger(THUMB, 0);

    function setCurl(c) {
      // c[0] pulgar ... c[4] menique; el dedo se acorta al cerrarse
      for (let i = 0; i < 5; i++) {
        const k = Math.max(0, Math.min(1, c[i] || 0));
        pivots[i].scale.y = 1 - 0.62 * k;
        pivots[i].scale.x = 1 + 0.12 * k;
      }
    }
    return { group, setCurl, material: mat };
  }

  window.HandModel = { create };
})();
