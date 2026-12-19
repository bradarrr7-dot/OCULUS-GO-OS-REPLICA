/* Mundo: suelo, mini parkour de madera y arboles de fondo. Todo con cajas para que la colision sea simple. */
(function () {
  'use strict';

  function canvasTex(size, draw, rx, ry) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx || 1, ry || 1);
    t.anisotropy = 2;
    return t;
  }

  // numeros pseudoaleatorios repetibles
  let seed = 12345;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  function grassTex() {
    return canvasTex(256, (g, s) => {
      g.fillStyle = '#4a7a2e'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 2600; i++) {
        const v = rnd();
        g.fillStyle = v < 0.4 ? '#3d6a25' : v < 0.7 ? '#5b8f38' : '#6f6a3a';
        g.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 3, 2 + rnd() * 5);
      }
    }, 40, 40);
  }

  function woodTex(rx, ry) {
    return canvasTex(256, (g, s) => {
      g.fillStyle = '#a0623f'; g.fillRect(0, 0, s, s);
      const n = 8, w = s / n;
      for (let i = 0; i < n; i++) {
        const l = 0.85 + rnd() * 0.3;
        g.fillStyle = 'rgb(' + (160 * l | 0) + ',' + (98 * l | 0) + ',' + (63 * l | 0) + ')';
        g.fillRect(i * w, 0, w - 2, s);
        g.fillStyle = 'rgba(70,35,20,0.35)';
        g.fillRect(i * w + w - 3, 0, 3, s);
        for (let k = 0; k < 14; k++) {
          g.fillStyle = 'rgba(80,40,22,0.25)';
          g.fillRect(i * w + rnd() * (w - 4), rnd() * s, 1, 8 + rnd() * 40);
        }
      }
    }, rx, ry);
  }

  function build() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ed1ff);
    scene.fog = new THREE.Fog(0x8ed1ff, 35, 110);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a9a6a, 2.7));
    const sun = new THREE.DirectionalLight(0xfff2d6, 1.6);
    sun.position.set(20, 40, 10);
    scene.add(sun);

    const boxes = [];
    const gTex = grassTex();
    const gMat = new THREE.MeshLambertMaterial({ map: gTex });

    function addBox(min, max, kind, tint) {
      const sx = max[0] - min[0], sy = max[1] - min[1], sz = max[2] - min[2];
      let mat;
      if (kind === 'grass') mat = gMat;
      else mat = new THREE.MeshLambertMaterial({ map: woodTex(Math.max(1, Math.round(Math.max(sx, sz) / 1.5)), Math.max(1, Math.round(sy / 1.5))), color: tint || 0xffffff });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      mesh.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
      scene.add(mesh);
      boxes.push({ min, max });
      return mesh;
    }

    // suelo (la cara de arriba esta en y = 0)
    addBox([-70, -3, -90], [70, 0, 70], 'grass');

    // --- zona de practica cerca del inicio
    addBox([3, 0, -3], [4.2, 0.5, -1.8], 'wood');
    addBox([-4.6, 0, -4], [-3.4, 1.0, -2.8], 'wood');

    // --- escalera de plataformas
    addBox([-2, 0, -8], [2, 0.8, -5], 'wood');
    addBox([-2, 0, -12], [2, 1.8, -9], 'wood');
    addBox([-2, 0, -16], [2, 2.8, -13], 'wood');

    // --- salto sobre un hueco de 3 m
    addBox([-2, 0, -26], [2, 2.8, -19], 'wood');

    // --- muro alto para trepar (cara frontal en z = -26.5)
    addBox([-3, 0, -34], [3, 7.5, -26.5], 'wood', 0xe8d0b0);

    // --- plataforma final con la meta
    const goalMin = [-2.5, 0, -41], goalMax = [2.5, 7.5, -37];
    addBox(goalMin, goalMax, 'wood', 0xd9ffe9);

    // bandera de la meta (solo decoracion)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3, 8), new THREE.MeshLambertMaterial({ color: 0xeeeeee }));
    pole.position.set(0, 7.5 + 1.5, -39);
    scene.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), new THREE.MeshBasicMaterial({ color: 0x35e8b2, side: THREE.DoubleSide }));
    flag.position.set(0.7, 7.5 + 2.5, -39);
    scene.add(flag);

    // --- arboles de fondo (no colisionan): troncos y copas con instancias
    const trunkGeo = new THREE.CylinderGeometry(0.45, 0.6, 7, 7);
    const crownGeo = new THREE.ConeGeometry(2.6, 6, 8);
    const N = 70;
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x7a4b2d }), N);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0x2f6b34 }), N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      let x, z;
      do { x = (rnd() - 0.5) * 130; z = -90 + rnd() * 150; } while (Math.abs(x) < 9 && z < 10 && z > -50);
      const s = 0.8 + rnd() * 0.9;
      sc.set(s, s, s);
      p.set(x, 3.5 * s, z);
      m.compose(p, q, sc); trunks.setMatrixAt(i, m);
      p.set(x, 7 * s + 2.2 * s, z);
      m.compose(p, q, sc); crowns.setMatrixAt(i, m);
    }
    scene.add(trunks, crowns);

    return {
      scene, boxes,
      spawn: [0, 1.0, 0],
      goal: { min: goalMin, max: goalMax },
      flag
    };
  }

  window.World = { build };
})();
