import * as THREE from './lib/three.module.min.js';
import { createDraw, BRUSHES, PER_PAGE, hsv } from './draw.js';
import { createDisarm } from './disarm.js';
import { createGames, GAME_LIST } from './games.js';
import { createEnvs } from './env.js';
import { createHand3D } from './hand3d.js';

THREE.ColorManagement.enabled = false;

const Q = new URLSearchParams(location.search);
const MONO = Q.has('mono');                       // modo de prueba en PC: una sola vista, sin lentes
const NATIVE = typeof window.VH !== 'undefined';  // dentro del APK
const FOV = 80;          // campo de vision vertical de cada ojo
const IPD = 0.064;       // separacion entre ojos para el 3D del menu (metros)
const R = 2.2;           // distancia del menu (metros)
const TAU = Math.PI * 2;

const store = {
  get(k, d) { try { const v = localStorage.getItem('sh_' + k); return v === null ? d : parseFloat(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('sh_' + k, String(v)); } catch (e) { /* sin almacenamiento */ } },
};
let qAuto = 1, qT = 0;   // escala automatica de la imagen: baja sola si los cuadros por segundo caen
const cfg = { k1: store.get('k1', 0.20), sep: store.get('sep', 0.0), q: store.get('q4', 1.0) };
let handMode = store.get('hm', 2);
let soundOn = store.get('snd', 1) !== 0;
let tsc = store.get('tsc', 1), pinchK = store.get('pk', 1), handA = store.get('ha', 0.05);
let palmFlip = store.get('rev', 0) === 1;   // por si el telefono marca mano derecha/izquierda al reves   // 1 = una mano, 2 = dos manos (se elige en el menu de inicio)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ mensajes en pantalla
let errorMsg = '';
window.addEventListener('error', (e) => { errorMsg = 'Error: ' + String(e.message || e).slice(0, 60); });
window.addEventListener('unhandledrejection', (e) => { errorMsg = 'Error: ' + String((e.reason && e.reason.message) || e.reason).slice(0, 60); });

// ------------------------------------------------------------------ render
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.autoClear = false;
renderer.setClearColor(0x000000, 1);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const overlayScene = new THREE.Scene();
const envs = createEnvs(scene);
let envIdx = -1;
const eyeCams = [new THREE.PerspectiveCamera(FOV, 1, 0.05, 60), new THREE.PerspectiveCamera(FOV, 1, 0.05, 60)];
const centerCam = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
const overlayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);

let W = 1, H = 1, rtW = 1, rtH = 1, eyeAsp = 1;
const rts = [null, null];

// ------------------------------------------------------------------ fondo: camara trasera
const video = document.getElementById('cam');
let camReady = false;
const bgMat = new THREE.ShaderMaterial({
  uniforms: { tVideo: { value: null }, uHas: { value: 0 }, uEyeAsp: { value: 1 }, uVidAsp: { value: 16 / 9 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tVideo; uniform float uHas, uEyeAsp, uVidAsp;
    void main(){
      if (uHas < 0.5) { gl_FragColor = vec4(mix(vec3(0.07,0.09,0.13), vec3(0.30,0.26,0.24), vUv.y), 1.0); return; }
      vec2 s = uVidAsp > uEyeAsp ? vec2(uEyeAsp / uVidAsp, 1.0) : vec2(1.0, uVidAsp / uEyeAsp);
      vec2 uv = (vUv - 0.5) * s + 0.5;
      gl_FragColor = vec4(texture2D(tVideo, uv).rgb, 1.0);
    }`,
  depthTest: false, depthWrite: false,
});
const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
bg.frustumCulled = false; bg.renderOrder = -10;
scene.add(bg);

function coverScale() {
  const va = bgMat.uniforms.uVidAsp.value, ea = eyeAsp;
  return va > ea ? { sx: ea / va, sy: 1 } : { sx: 1, sy: va / ea };
}

// ------------------------------------------------------------------ post: correccion de lente (barril)
function makePost() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { tEye: { value: null }, uC: { value: new THREE.Vector2(0.5, 0.5) }, uK1: { value: 0.2 }, uK2: { value: 0.05 }, uAsp: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D tEye; uniform vec2 uC; uniform float uK1, uK2, uAsp;
      void main(){
        vec2 d = vUv - uC;
        vec2 p = vec2(d.x * uAsp, d.y) * 2.0;
        float r2 = dot(p, p);
        float f = 1.0 + uK1 * r2 + uK2 * r2 * r2;
        vec2 uv = vec2(0.5) + d * f;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }
        else { gl_FragColor = texture2D(tEye, uv); }
      }`,
    depthTest: false, depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  const sc = new THREE.Scene(); sc.add(mesh);
  return { scene: sc, material: mat };
}
const post = [makePost(), makePost()];
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);

function applyLensUniforms() {
  for (let i = 0; i < 2; i++) {
    const u = post[i].material.uniforms;
    u.uK1.value = cfg.k1;
    u.uK2.value = cfg.k1 * 0.25;
    u.uC.value.set(0.5 + (i === 0 ? cfg.sep : -cfg.sep), 0.5);
  }
}

function resize() {
  W = Math.max(2, innerWidth); H = Math.max(2, innerHeight);
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  const halfW = MONO ? W : Math.floor(W / 2);
  const sc = MONO ? 1 : cfg.q * qAuto;
  rtW = Math.round(halfW * sc); rtH = Math.round(H * sc);
  eyeAsp = rtW / rtH;
  for (const c of [eyeCams[0], eyeCams[1], centerCam]) { c.aspect = eyeAsp; c.updateProjectionMatrix(); }
  overlayCam.left = -eyeAsp; overlayCam.right = eyeAsp; overlayCam.updateProjectionMatrix();
  bgMat.uniforms.uEyeAsp.value = eyeAsp;
  handCv.width = Math.round(256 * eyeAsp); handCv.height = 256;
  if (handTex) handTex.dispose();
  handTex = new THREE.CanvasTexture(handCv); handTex.minFilter = THREE.LinearFilter; handTex.generateMipmaps = false;
  handMat.map = handTex; handMat.needsUpdate = true; handMesh.scale.x = eyeAsp; handDrawn = false; handMesh.visible = false;
  for (const r of rts) if (r) r.dispose();
  if (!MONO) {
    for (let i = 0; i < 2; i++) {
      rts[i] = new THREE.WebGLRenderTarget(rtW, rtH, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false });
      post[i].material.uniforms.tEye.value = rts[i].texture;
      post[i].material.uniforms.uAsp.value = halfW / H;
    }
  }
  applyLensUniforms();
}

// ------------------------------------------------------------------ iconos (dibujados en canvas)
function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
const WHITE = '#fff';
const G = {
  dibujo(c) {
    c.save(); c.translate(128, 128); c.rotate(0.78); c.fillStyle = WHITE; rr(c, -20, -78, 40, 112, 8); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.6)'; rr(c, -20, -78, 40, 24, 8); c.fill();
    c.fillStyle = WHITE; c.beginPath(); c.moveTo(-20, 38); c.lineTo(20, 38); c.lineTo(0, 78); c.closePath(); c.fill(); c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 9; c.lineCap = 'round'; c.beginPath(); c.moveTo(44, 190); c.bezierCurveTo(70, 150, 96, 220, 124, 186); c.stroke();
  },
  fondos(c) {
    c.fillStyle = 'rgba(255,255,255,0.95)'; c.beginPath(); c.arc(176, 92, 22, 0, TAU); c.fill();
    c.fillStyle = WHITE; c.beginPath(); c.moveTo(34, 196); c.lineTo(100, 106); c.lineTo(138, 154); c.lineTo(170, 126); c.lineTo(226, 196); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.6)'; c.beginPath(); c.moveTo(34, 196); c.lineTo(72, 150); c.lineTo(108, 196); c.closePath(); c.fill();
  },
  desarme(c) {
    c.fillStyle = WHITE; rr(c, 40, 118, 70, 44, 10); c.fill(); rr(c, 150, 118, 70, 44, 10); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.65)'; rr(c, 92, 54, 72, 40, 8); c.fill(); rr(c, 92, 186, 72, 40, 8); c.fill();
    c.fillStyle = '#2a63d8'; c.beginPath(); c.arc(75, 140, 9, 0, TAU); c.fill(); c.beginPath(); c.arc(185, 140, 9, 0, TAU); c.fill();
  },
  camara(c) {
    c.fillStyle = WHITE;
    rr(c, 44, 86, 168, 104, 22); c.fill();
    rr(c, 92, 66, 72, 36, 12); c.fill();
    c.fillStyle = '#3c4048'; c.beginPath(); c.arc(128, 138, 36, 0, TAU); c.fill();
    c.fillStyle = '#7d8696'; c.beginPath(); c.arc(128, 138, 24, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(118, 128, 8, 0, TAU); c.fill();
    c.fillStyle = '#ff5e62'; c.beginPath(); c.arc(188, 108, 7, 0, TAU); c.fill();
  },
  fotos(c) {
    c.fillStyle = WHITE; c.beginPath(); c.arc(100, 90, 17, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(54, 180); c.lineTo(104, 112); c.lineTo(140, 158); c.lineTo(164, 130); c.lineTo(204, 180); c.closePath(); c.fill();
  },
  musica(c) {
    c.fillStyle = WHITE; c.strokeStyle = WHITE; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.ellipse(96, 168, 21, 16, -0.3, 0, TAU); c.fill();
    c.beginPath(); c.ellipse(166, 152, 21, 16, -0.3, 0, TAU); c.fill();
    c.lineWidth = 11; c.beginPath(); c.moveTo(113, 164); c.lineTo(113, 80); c.lineTo(183, 64); c.lineTo(183, 148); c.stroke();
    c.lineWidth = 16; c.beginPath(); c.moveTo(113, 84); c.lineTo(183, 68); c.stroke();
  },
  videos(c) {
    c.fillStyle = WHITE; rr(c, 52, 80, 152, 100, 20); c.fill();
    c.fillStyle = '#3a45c9'; c.beginPath(); c.moveTo(114, 108); c.lineTo(114, 152); c.lineTo(152, 130); c.closePath(); c.fill();
  },
  navegador(c) {
    c.strokeStyle = WHITE; c.lineWidth = 9; c.beginPath(); c.arc(128, 124, 70, 0, TAU); c.stroke();
    c.save(); c.translate(128, 124); c.rotate(0.78);
    c.fillStyle = '#ff4a4a'; c.beginPath(); c.moveTo(0, -52); c.lineTo(15, 0); c.lineTo(-15, 0); c.closePath(); c.fill();
    c.fillStyle = WHITE; c.beginPath(); c.moveTo(0, 52); c.lineTo(15, 0); c.lineTo(-15, 0); c.closePath(); c.fill();
    c.restore();
  },
  mensajes(c) {
    c.fillStyle = WHITE; c.beginPath(); c.ellipse(128, 118, 74, 56, 0, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(78, 150); c.lineTo(62, 190); c.lineTo(112, 168); c.closePath(); c.fill();
  },
  correo(c) {
    c.fillStyle = WHITE; rr(c, 52, 88, 152, 108, 14); c.fill();
    c.strokeStyle = '#2f7bff'; c.lineWidth = 9; c.lineJoin = 'round'; c.beginPath(); c.moveTo(60, 100); c.lineTo(128, 150); c.lineTo(196, 100); c.stroke();
  },
  notas(c) {
    c.fillStyle = WHITE; rr(c, 62, 56, 132, 150, 14); c.fill();
    c.strokeStyle = '#e0b000'; c.lineWidth = 7; c.lineCap = 'round';
    for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(84, 96 + i * 27); c.lineTo(172, 96 + i * 27); c.stroke(); }
  },
  calendario(c) {
    c.fillStyle = '#ff3b30'; rr(c, 52, 50, 152, 40, 16); c.fill(); c.fillRect(52, 70, 152, 20);
    c.fillStyle = '#fff'; c.fillRect(52, 90, 152, 4);
    c.fillStyle = '#1c1c1e'; c.font = 'bold 84px system-ui, Roboto, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(new Date().getDate()), 128, 148);
  },
  mapas(c) {
    c.fillStyle = WHITE; c.beginPath(); c.arc(128, 104, 46, Math.PI, 0); c.lineTo(128, 190); c.closePath(); c.fill();
    c.fillStyle = '#25a244'; c.beginPath(); c.arc(128, 104, 17, 0, TAU); c.fill();
  },
  reloj(c) {
    c.fillStyle = WHITE; c.beginPath(); c.arc(128, 124, 72, 0, TAU); c.fill();
    c.strokeStyle = '#18181a'; c.lineCap = 'round'; c.lineWidth = 8;
    c.beginPath(); c.moveTo(128, 124); c.lineTo(128, 78); c.stroke();
    c.beginPath(); c.moveTo(128, 124); c.lineTo(160, 142); c.stroke();
  },
  archivos(c) {
    c.fillStyle = WHITE; rr(c, 52, 88, 152, 100, 14); c.fill();
    c.beginPath(); c.moveTo(52, 100); c.lineTo(52, 80); c.arcTo(52, 70, 62, 70, 10); c.lineTo(100, 70); c.lineTo(114, 90); c.lineTo(52, 90); c.closePath(); c.fill();
  },
  tienda(c) {
    c.fillStyle = WHITE; rr(c, 60, 94, 136, 100, 14); c.fill();
    c.strokeStyle = WHITE; c.lineWidth = 10; c.lineCap = 'round';
    c.beginPath(); c.arc(128, 94, 32, Math.PI, 0); c.stroke();
  },
  juegos(c) {
    c.fillStyle = WHITE; rr(c, 46, 94, 164, 80, 38); c.fill();
    c.fillStyle = '#6a35e0'; c.fillRect(78, 126, 38, 10); c.fillRect(92, 112, 10, 38);
    c.beginPath(); c.arc(160, 122, 8, 0, TAU); c.fill(); c.beginPath(); c.arc(180, 142, 8, 0, TAU); c.fill();
  },
  ajustes(c) {
    c.fillStyle = WHITE; c.save(); c.translate(128, 124);
    for (let i = 0; i < 8; i++) { c.rotate(TAU / 8); rr(c, -11, -66, 22, 30, 6); c.fill(); }
    c.beginPath(); c.arc(0, 0, 50, 0, TAU); c.fill(); c.restore();
    c.fillStyle = '#6b707a'; c.beginPath(); c.arc(128, 124, 22, 0, TAU); c.fill();
  },
  youtube(c) {
    c.strokeStyle = WHITE; c.lineWidth = 11; c.beginPath(); c.arc(128, 124, 68, 0, TAU); c.stroke();
    c.fillStyle = WHITE; c.beginPath(); c.moveTo(108, 92); c.lineTo(108, 156); c.lineTo(160, 124); c.closePath(); c.fill();
  },
  tiktok(c) {
    c.fillStyle = WHITE; c.strokeStyle = WHITE; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.ellipse(104, 164, 25, 20, -0.3, 0, TAU); c.fill();
    c.lineWidth = 14; c.beginPath(); c.moveTo(124, 160); c.lineTo(124, 66); c.stroke();
    c.beginPath(); c.moveTo(124, 66); c.quadraticCurveTo(128, 100, 172, 106); c.stroke();
  },
  netflix(c) {
    c.fillStyle = WHITE; rr(c, 50, 70, 156, 100, 16); c.fill();
    c.fillStyle = '#b3001b'; rr(c, 60, 80, 136, 80, 8); c.fill();
    c.fillStyle = WHITE; c.beginPath(); c.moveTo(112, 98); c.lineTo(112, 142); c.lineTo(150, 120); c.closePath(); c.fill();
    c.fillRect(100, 182, 56, 9);
  },
  calculadora(c) {
    c.fillStyle = WHITE; rr(c, 68, 48, 120, 156, 16); c.fill();
    c.fillStyle = '#4a5260'; rr(c, 80, 60, 96, 32, 6); c.fill();
    c.fillStyle = '#ff9f0a';
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) { rr(c, 80 + q * 34, 104 + r * 32, 28, 24, 6); c.fill(); }
  },
  google(c) {
    c.strokeStyle = '#3d7bf5'; c.lineWidth = 15; c.lineCap = 'round';
    c.beginPath(); c.arc(116, 112, 48, 0, TAU); c.stroke();
    c.beginPath(); c.moveTo(152, 148); c.lineTo(190, 186); c.stroke();
  },
  calidad(c) {
    c.strokeStyle = WHITE; c.fillStyle = WHITE; c.lineWidth = 9; rr(c, 52, 84, 152, 92, 20); c.stroke();
    c.font = '800 58px system-ui, Roboto, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('HD', 128, 132);
  },
  centrar(c) {
    c.strokeStyle = WHITE; c.fillStyle = WHITE; c.lineWidth = 9; c.lineCap = 'round';
    c.beginPath(); c.arc(128, 124, 46, 0, TAU); c.stroke();
    c.beginPath(); c.arc(128, 124, 10, 0, TAU); c.fill();
    for (const [x1, y1, x2, y2] of [[128, 52, 128, 76], [128, 172, 128, 196], [56, 124, 80, 124], [176, 124, 200, 124]]) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
  },
  lente(c, sign) {
    c.strokeStyle = WHITE; c.lineWidth = 10; c.lineCap = 'round';
    c.beginPath(); c.arc(128, 124, 56, 0, TAU); c.stroke();
    c.beginPath(); c.moveTo(106, 124); c.lineTo(150, 124); c.stroke();
    if (sign > 0) { c.beginPath(); c.moveTo(128, 102); c.lineTo(128, 146); c.stroke(); }
  },
  mano(c) {
    c.fillStyle = WHITE; rr(c, 84, 112, 92, 84, 30); c.fill();
    for (const [x, y, h] of [[84, 70, 56], [108, 52, 74], [132, 48, 78], [156, 62, 64]]) { rr(c, x, y, 20, h + 40, 10); c.fill(); }
    c.save(); c.translate(80, 150); c.rotate(-0.8); rr(c, -10, -6, 20, 56, 10); c.fill(); c.restore();
  },
  g_ritmo(c) {
    c.save(); c.translate(128, 124); c.rotate(0.5); c.fillStyle = WHITE; rr(c, -42, -42, 84, 84, 14); c.fill(); c.fillStyle = 'rgba(255,255,255,0.5)'; rr(c, -42, -42, 84, 26, 14); c.fill(); c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 9; c.lineCap = 'round';
    for (const r of [78, 100]) { c.beginPath(); c.arc(128, 124, r, -0.8, -0.15); c.stroke(); c.beginPath(); c.arc(128, 124, r, Math.PI + 0.15, Math.PI + 0.8); c.stroke(); }
  },
  g_globos(c) {
    c.fillStyle = WHITE; c.beginPath(); c.ellipse(128, 104, 48, 60, 0, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(116, 160); c.lineTo(140, 160); c.lineTo(128, 174); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(128, 174); c.bezierCurveTo(100, 192, 156, 206, 128, 226); c.stroke();
  },
  g_topos(c) {
    c.fillStyle = WHITE; c.beginPath(); c.arc(128, 120, 46, 0, TAU); c.fill();
    c.fillStyle = '#5a3b22'; c.beginPath(); c.arc(110, 110, 7, 0, TAU); c.fill(); c.beginPath(); c.arc(146, 110, 7, 0, TAU); c.fill();
    c.fillStyle = '#ff8aa0'; c.beginPath(); c.arc(128, 132, 9, 0, TAU); c.fill();
    c.fillStyle = 'rgba(0,0,0,0.5)'; c.beginPath(); c.ellipse(128, 176, 74, 22, 0, 0, TAU); c.fill();
    c.fillStyle = WHITE; c.beginPath(); c.ellipse(128, 166, 56, 14, 0, 0, Math.PI); c.fill();
  },
  g_frutas(c) {
    c.fillStyle = WHITE; c.beginPath(); c.arc(116, 140, 54, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.65)'; c.beginPath(); c.ellipse(124, 80, 26, 12, -0.5, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(40,40,50,0.8)'; c.lineWidth = 12; c.lineCap = 'round'; c.beginPath(); c.moveTo(186, 60); c.lineTo(62, 200); c.stroke();
    c.strokeStyle = WHITE; c.lineWidth = 5; c.beginPath(); c.moveTo(186, 60); c.lineTo(62, 200); c.stroke();
  },
  g_hockey(c) {
    c.fillStyle = WHITE; c.beginPath(); c.arc(92, 146, 44, 0, TAU); c.fill(); c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.arc(92, 146, 20, 0, TAU); c.fill();
    c.fillStyle = WHITE; c.beginPath(); c.ellipse(172, 96, 26, 16, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 6; c.lineCap = 'round'; c.setLineDash([2, 14]); c.beginPath(); c.moveTo(120, 134); c.lineTo(150, 108); c.stroke(); c.setLineDash([]);
  },
  g_simon(c) {
    [[98, 96, '#ff4d4d'], [158, 96, '#4cd964'], [98, 152, '#3d8bff'], [158, 152, '#ffd24a']].forEach((q) => { c.fillStyle = q[2]; c.beginPath(); c.arc(q[0], q[1], 27, 0, TAU); c.fill(); c.strokeStyle = WHITE; c.lineWidth = 4; c.stroke(); });
  },
  g_piano(c) {
    c.fillStyle = WHITE; for (let i = 0; i < 5; i++) { rr(c, 50 + i * 32, 68, 30, 124, 6); c.fill(); }
    c.fillStyle = '#26262c'; for (const i of [0, 1, 3]) { rr(c, 50 + i * 32 + 21, 68, 20, 76, 4); c.fill(); }
  },
  g_ladrillos(c) {
    for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) { c.fillStyle = r === 1 ? 'rgba(255,255,255,0.7)' : WHITE; rr(c, 46 + q * 41 + (r % 2) * 14, 58 + r * 28, 38, 22, 5); c.fill(); }
    c.fillStyle = WHITE; c.beginPath(); c.arc(128, 150, 11, 0, TAU); c.fill(); rr(c, 88, 190, 80, 14, 7); c.fill();
  },
  tienda(c) {
    c.fillStyle = WHITE; rr(c, 62, 94, 132, 112, 18); c.fill();
    c.strokeStyle = WHITE; c.lineWidth = 12; c.lineCap = 'round'; c.beginPath(); c.arc(128, 98, 32, Math.PI, 0); c.stroke();
    c.fillStyle = '#1f6fe0'; c.beginPath(); c.arc(100, 126, 8, 0, TAU); c.fill(); c.beginPath(); c.arc(156, 126, 8, 0, TAU); c.fill();
  },
  ajustes(c) {
    c.fillStyle = WHITE; for (let i = 0; i < 8; i++) { c.save(); c.translate(128, 124); c.rotate(i * Math.PI / 4); rr(c, -14, -78, 28, 36, 6); c.fill(); c.restore(); }
    c.beginPath(); c.arc(128, 124, 56, 0, TAU); c.fill(); c.fillStyle = '#5b616c'; c.beginPath(); c.arc(128, 124, 24, 0, TAU); c.fill();
  },
  separacion(c, sign) {
    c.strokeStyle = WHITE; c.lineWidth = 10; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(58, 124); c.lineTo(198, 124); c.stroke();
    const a = sign > 0 ? -1 : 1; // sign > 0: puntas hacia afuera
    for (const [x, dir] of [[58, 1], [198, -1]]) {
      const d = dir * a; c.beginPath(); c.moveTo(x + d * 24, 100); c.lineTo(x, 124); c.lineTo(x + d * 24, 148); c.stroke();
    }
  },
};

function makeIconCanvas(c1, c2, glyph, arg) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const c = cv.getContext('2d'); c.scale(2, 2);
  const g = c.createLinearGradient(0, 16, 0, 232); g.addColorStop(0, c1); g.addColorStop(1, c2);
  c.save(); c.shadowColor = 'rgba(0,0,0,0.38)'; c.shadowBlur = 16; c.shadowOffsetY = 7;
  c.fillStyle = g; c.beginPath(); c.arc(128, 124, 108, 0, TAU); c.fill(); c.restore();
  const h = c.createLinearGradient(0, 16, 0, 150); h.addColorStop(0, 'rgba(255,255,255,0.38)'); h.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = h; c.beginPath(); c.arc(128, 124, 108, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 3; c.beginPath(); c.arc(128, 124, 106, 0, TAU); c.stroke();
  glyph(c, arg);
  return cv;
}

function makeLabelCanvas(text) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const c = cv.getContext('2d'); c.scale(2, 2);
  c.font = '600 30px system-ui, Roboto, "Segoe UI", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = 8; c.shadowOffsetY = 2;
  c.fillStyle = '#fff'; c.fillText(text, 128, 34);
  return cv;
}

function makeHaloCanvas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 34, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.55, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  return cv;
}

function makePillCanvas(w, h) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d');
  rr(c, 3, 3, w - 6, h - 6, w / 2 - 3);
  c.fillStyle = 'rgba(46,48,56,0.55)'; c.fill();
  c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.3)'; c.stroke();
  return cv;
}

const MAXANI = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const texHQ = (cv) => { const t = new THREE.CanvasTexture(cv); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = MAXANI; return t; };
const tex = (cv) => { const t = new THREE.CanvasTexture(cv); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; return t; };

// ------------------------------------------------------------------ menu
const root = new THREE.Group();   // gira para quedar frente a la persona al centrar
scene.add(root);

const buttons = [];
const hitMeshes = [];
const haloTex = tex(makeHaloCanvas());

function addButton(o) {
  const mat = new THREE.MeshBasicMaterial({ map: texHQ(makeIconCanvas(o.c1, o.c2, o.glyph, o.arg)), transparent: true, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.size, o.size), mat);
  const th = o.theta * Math.PI / 180;
  const base = new THREE.Vector3(R * Math.sin(th), o.y, -R * Math.cos(th));
  mesh.position.copy(base); mesh.rotation.y = -th; mesh.renderOrder = 2;

  const halo = new THREE.Mesh(new THREE.PlaneGeometry(o.size * 1.45, o.size * 1.45),
    new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
  halo.position.z = -0.004; halo.renderOrder = 1; mesh.add(halo);

  const label = new THREE.Mesh(new THREE.PlaneGeometry(o.size * 1.5, o.size * 0.375),
    new THREE.MeshBasicMaterial({ map: texHQ(makeLabelCanvas(o.label)), transparent: true, depthTest: false, depthWrite: false }));
  label.position.set(0, -o.size * 0.66, 0.002); label.renderOrder = 3; mesh.add(label);

  root.add(mesh);
  const b = {
    mesh, halo, label, base, fwd: base.clone().negate().normalize(), id: o.label, onPress: o.onPress || null,
    h: 0, p: 0, bounce: 0,
  };
  mesh.userData.btn = b;
  buttons.push(b); hitMeshes.push(mesh);
  return b;
}

const appButtons = [], pageDots = [];
const APP_WIN = {
  Tienda: () => wins.tienda, Ajustes: () => wins.ajustes, Reloj: () => wins.reloj, Calculadora: () => wins.calc, Fotos: () => wins.fotos, Dibujo: () => wins.dibujo, Desarme: () => wins.desarme,
  YouTube: () => webApp('YouTube', 'https://m.youtube.com'), TikTok: () => webApp('TikTok', 'https://www.tiktok.com'),
  Netflix: () => webApp('Netflix', 'https://www.netflix.com'), Google: () => webApp('Google', 'https://www.google.com'),
};
const APPS = [
  ['YouTube', '#ff5a5a', '#c4121a', G.youtube], ['TikTok', '#2a2a30', '#050507', G.tiktok],
  ['Netflix', '#3a3a40', '#0c0c0e', G.netflix], ['Google', '#ffffff', '#dfe3ea', G.google],
  ['Tienda', '#4cc3ff', '#1f6fe0', G.tienda], ['Ajustes', '#a7adb8', '#5b616c', G.ajustes],
  ['Reloj', '#34343a', '#0c0c0e', G.reloj], ['Calculadora', '#ffb347', '#e07a00', G.calculadora],
  ['Fotos', '#ffb347', '#ff5e62', G.fotos], ['Dibujo', '#ff9ad5', '#9b4dff', G.dibujo],
  ['Desarme', '#7fe3f5', '#2a63d8', G.desarme], ['Fondos', '#8be28b', '#1c8f6b', G.fondos],
];
for (const gm of GAME_LIST) {
  APPS.push([gm.name, gm.c1, gm.c2, G['g_' + gm.id]]);
  APP_WIN[gm.name] = () => { gameApp.select(gm.id); return wins.juego; };
}
const ROWS = [
  { y: 0.7, thetas: [-24, -8, 8, 24] },
  { y: 0, thetas: [-24, -8, 8, 24] },
  { y: -0.7, thetas: [-24, -8, 8, 24] },
];
const PER_PG = 12, PAGE_SPAN = 62, NPAGES = Math.ceil(APPS.length / PER_PG);
let pageT = 0, pageTarget = 0;
const swipe = { x0: 0, p0: 0, act: false, vel: 0, lastX: 0 };
{
  APPS.forEach((a, k) => {
    const pg = Math.floor(k / PER_PG), sl = k % PER_PG, row = ROWS[Math.floor(sl / 4)], th = row.thetas[sl % 4];
    const ab = addButton({ label: a[0], c1: a[1], c2: a[2], glyph: a[3], theta: th, y: row.y, size: 0.52,
      onPress: () => { if (a[0] === 'Fondos') cycleEnv(); else if (APP_WIN[a[0]]) openApp(APP_WIN[a[0]]()); else flash(a[0] + ' (aún sin conectar)'); } });
    ab.page = pg; ab.slotTh = th; ab.slotY = row.y;
    appButtons.push(ab);
  });
}

// puntos de pagina
{
  const dc = document.createElement('canvas'); dc.width = dc.height = 32;
  const c = dc.getContext('2d'); c.fillStyle = '#fff'; c.beginPath(); c.arc(16, 16, 12, 0, TAU); c.fill();
  const dt = tex(dc);
  for (let i = 0; i < NPAGES; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.045, 0.045), new THREE.MeshBasicMaterial({ map: dt, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false }));
    m.position.set((i - (NPAGES - 1) / 2) * 0.09, -1.0, -R); m.renderOrder = 2; root.add(m); pageDots.push(m);
  }
}

// columna de controles a la izquierda (estos si funcionan)
const CTRL_THETA = -45;
const status = { text: '', until: 0 };
function flash(text, ms = 1400) { status.text = text; status.until = performance.now() + ms; }
function recenter() {
  if (typeof ar !== 'undefined' && ar.on) { ar.calibrated = false; ar.yawAcc = []; }
  // el menu queda justo donde estas mirando (izquierda/derecha y arriba/abajo)
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(headQ);
  root.rotation.order = 'YXZ';
  root.rotation.y = Math.atan2(-f.x, -f.z);
  root.rotation.x = clamp(Math.asin(clamp(f.y, -1, 1)), -0.9, 0.9);
}
{
  const CS = 0.28, GAP = 0.33;
  const defs = [
    ['Centrar', G.centrar, 0, () => { recenter(); flash('Menú centrado'); }],
    ['Lente +', G.lente, 1, () => { cfg.k1 = clamp(cfg.k1 + 0.03, 0, 0.7); store.set('k1', cfg.k1); applyLensUniforms(); flash('Lente: ' + cfg.k1.toFixed(2)); }],
    ['Lente -', G.lente, -1, () => { cfg.k1 = clamp(cfg.k1 - 0.03, 0, 0.7); store.set('k1', cfg.k1); applyLensUniforms(); flash('Lente: ' + cfg.k1.toFixed(2)); }],
    ['Ojos +', G.separacion, 1, () => { cfg.sep = clamp(cfg.sep - 0.01, -0.15, 0.15); store.set('sep', cfg.sep); applyLensUniforms(); flash('Separación: ' + (-cfg.sep * 100).toFixed(0)); }],
    ['Calidad', G.calidad, 0, () => { const qs = [0.7, 0.85, 1.0]; let i = qs.findIndex((v) => Math.abs(v - cfg.q) < 0.01); cfg.q = qs[(i + 1) % qs.length]; store.set('q4', cfg.q); resize(); flash('Calidad: ' + Math.round(cfg.q * 100) + '%'); }],
    ['Manos', G.mano, 0, () => { if (wins.inicio) openApp(wins.inicio); }],
    ['Ojos -', G.separacion, -1, () => { cfg.sep = clamp(cfg.sep + 0.01, -0.15, 0.15); store.set('sep', cfg.sep); applyLensUniforms(); flash('Separación: ' + (-cfg.sep * 100).toFixed(0)); }],
  ];
  const th = CTRL_THETA * Math.PI / 180;
  const ph = (defs.length - 1) * GAP + CS + 0.2;
  const pill = new THREE.Mesh(new THREE.PlaneGeometry(CS + 0.16, ph), new THREE.MeshBasicMaterial({ map: tex(makePillCanvas(128, Math.round(128 * ph / (CS + 0.16)))), transparent: true, depthTest: false, depthWrite: false }));
  pill.position.set(R * Math.sin(th), 0, -R * Math.cos(th)); pill.rotation.y = -th; pill.renderOrder = 0; root.add(pill);
  defs.forEach((d, i) => {
    const y = ((defs.length - 1) / 2 - i) * GAP;
    addButton({ label: d[0], c1: '#5a5e69', c2: '#2c2e35', glyph: d[1], arg: d[2], theta: CTRL_THETA, y, size: CS, onPress: d[3] });
  });
}


// ------------------------------------------------------------------ ventanas estilo visionOS
const FONT = 'system-ui, -apple-system, "SF Pro Display", Roboto, "Segoe UI", sans-serif';
const MONOF = 'ui-monospace, "SF Mono", Menlo, Consolas, "Droid Sans Mono", monospace';
const wins = {};
const winState = { cur: null };

function createWindow(def) {
  const cv = document.createElement('canvas'); cv.width = def.cw; cv.height = def.ch;
  const t = texHQ(cv);
  const worldH = def.worldW * def.ch / def.cw;
  const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(def.worldW, worldH), mat);
  if (def.theta != null) { const th = def.theta * Math.PI / 180; mesh.position.set((R - 0.12) * Math.sin(th), def.y || 0, -(R - 0.12) * Math.cos(th)); mesh.rotation.y = -th; }
  else mesh.position.set(0, def.y || 0, -(R - 0.12));
  mesh.renderOrder = 5; mesh.visible = false; root.add(mesh);
  const w = Object.assign({ cv, ctx: cv.getContext('2d'), tex: t, mesh, mat, worldH, regions: [], hover: null, press: null, dirty: true, anim: 0, open: false, scroll: 0, scrollV: 0, scrollMax: 0 }, def);
  wins[def.id] = w;
  return w;
}

function drawChrome(w) {
  const c = w.ctx, cw = w.cv.width, ch = w.cv.height;
  c.clearRect(0, 0, cw, ch);
  rr(c, 4, 4, cw - 8, ch - 8, 70);
  const g = c.createLinearGradient(0, 0, 0, ch); g.addColorStop(0, 'rgba(62,66,76,0.90)'); g.addColorStop(1, 'rgba(30,32,38,0.92)');
  c.fillStyle = g; c.fill(); c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,0.28)'; c.stroke();
  c.save(); rr(c, 4, 4, cw - 8, ch - 8, 70); c.clip();
  const h = c.createLinearGradient(0, 0, 0, ch * 0.3); h.addColorStop(0, 'rgba(255,255,255,0.14)'); h.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = h; c.fillRect(0, 0, cw, ch * 0.3); c.restore();
  w.regions = [];
  btn(w, 'close', cw / 2 - 70, ch - 156, 140, 140, 'rgba(255,255,255,0.26)', '#fff', null);
  c.strokeStyle = '#fff'; c.lineWidth = 14; c.lineCap = 'round';
  const cx = cw / 2, cy = ch - 86;
  c.beginPath(); c.moveTo(cx - 30, cy - 30); c.lineTo(cx + 30, cy + 30); c.moveTo(cx + 30, cy - 30); c.lineTo(cx - 30, cy + 30); c.stroke();
  if (!w.web) btn(w, 'close', cw - 320, 16, 290, 104, 'rgba(235,70,70,0.92)', '#fff', 'Salir  ✕', 46, { weight: 700 });   // boton grande arriba a la derecha
}

function btn(w, id, x, y, wd, ht, fill, fg, label, px, o) {
  o = o || {};
  const c = w.ctx, rad = o.rad != null ? o.rad : Math.min(wd, ht) / 2;
  rr(c, x, y, wd, ht, rad); c.fillStyle = fill; c.fill();
  const hv = w.hover === id, pr = w.press === id;
  if (hv || pr) { rr(c, x, y, wd, ht, rad); c.fillStyle = pr ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.20)'; c.fill(); }
  if (hv) { rr(c, x, y, wd, ht, rad); c.lineWidth = 5; c.strokeStyle = 'rgba(255,255,255,0.92)'; c.stroke(); }
  if (label) {
    c.font = (o.weight || 500) + ' ' + px + 'px ' + FONT; c.fillStyle = fg; c.textBaseline = 'middle';
    if (o.align === 'left') { c.textAlign = 'left'; c.fillText(label, x + (o.pad || 50), y + ht / 2 + px * 0.04); }
    else { c.textAlign = 'center'; c.fillText(label, x + wd / 2, y + ht / 2 + px * 0.04); }
  }
  if (!o.noRegion) w.regions.push({ id, x, y, w: wd, h: ht });
}

function redrawWin(w, now) {
  drawChrome(w); w.draw(w, now);
  w.tex.needsUpdate = true; w.dirty = false;
}

function openApp(w) {
  if (!w) return;
  if (winState.cur && winState.cur !== w) closeApp();
  if (winState.cur === w && w.open) return;
  winState.cur = w; w.open = true; w.mesh.visible = true; w.hover = w.press = null; w.dirty = true; w.scroll = 0; w.scrollV = 0;
  if (w.onOpen) w.onOpen(w);
}
function closeApp() {
  const w = winState.cur; if (!w) return;
  if (w.touching) { webSend(2, w); w.touching = false; }
  if (w.scrollTouch) { nativeCall('webTouch', 2, 0.5, w.sty); w.scrollTouch = false; }
  if (w.onClose) w.onClose(w);
  w.open = false; winState.cur = null;
}
function onWinRegion(w, id) {
  if (id === 'close') { closeApp(); return; }
  w.onRegion(id, w);
  w.dirty = true;
}

function updateWindows(dt, now) {
  for (const k in wins) {
    const w = wins[k];
    w.anim += ((w.open ? 1 : 0) - w.anim) * (1 - Math.exp(-dt * 12));
    if (!w.open && w.anim < 0.02) { w.anim = 0; w.mesh.visible = false; continue; }
    w.mat.opacity = w.anim;
    if (w.content) w.content.material.opacity = w.anim;
    w.us = w.us || 1; w.mesh.scale.setScalar((0.88 + 0.12 * w.anim) * w.us * tsc);
    if (w.open) {
      // inercia del desplazamiento
      if (w.autoDir && w.autoT > 0.3) { w.scrollV = 0; scrollWin(w, w.autoDir * 750 * dt); }
      if (!w.holding && Math.abs(w.scrollV) > 1) { scrollWin(w, w.scrollV * dt); w.scrollV *= Math.exp(-dt * 3.2); } else w.scrollV = 0;
      if (w.dirty || (w.tick && w.tick(w, now))) redrawWin(w, now);
    }
  }
}

function scrollWin(w, dpx) {
  if (!w.scrollMax && w.scrollMax !== 0) return;
  const ns = clamp(w.scroll + dpx, 0, w.scrollMax);
  if (ns !== w.scroll) { w.scroll = ns; w.dirty = true; } else w.scrollV = 0;
}

function winHit(ndcX, ndcY) {
  const w = winState.cur; if (!w || w.anim < 0.6) return null;
  ray.setFromCamera({ x: ndcX, y: ndcY }, centerCam);
  const h = ray.intersectObject(w.mesh, false)[0]; if (!h) return null;
  const x = h.uv.x * w.cv.width, y = (1 - h.uv.y) * w.cv.height;
  for (let i = w.regions.length - 1; i >= 0; i--) {
    const r = w.regions[i];
    if (x >= r.x - 6 && x <= r.x + r.w + 6 && y >= r.y - 6 && y <= r.y + r.h + 6) return r.id;
  }
  return 'bg';   // sobre la ventana, pero no sobre un boton
}
// canvas px que se desplazan por cada unidad de pantalla (NDC) que mueve la mano
function scrollGain(w) { return (w.cv.height / (w.worldH / ((R - 0.12) * Math.tan(FOV * Math.PI / 360)))) * 1.5; }

// ---------------- Reloj
const sw = { running: false, start: 0, acc: 0 };
const swMs = (now) => sw.acc + (sw.running ? now - sw.start : 0);
const pad2 = (n) => String(n).padStart(2, '0');
function handLine(c, ang, len, wd, col, tail) {
  c.save(); c.rotate(ang); c.strokeStyle = col; c.lineCap = 'round'; c.lineWidth = wd;
  c.beginPath(); c.moveTo(0, tail || 0); c.lineTo(0, -len); c.stroke(); c.restore();
}
// menu de inicio: elegir una o dos manos y la calidad
createWindow({
  id: 'inicio', cw: 1400, ch: 940, worldW: 2.3, y: 0.03,
  draw(w) {
    const c = w.ctx;
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 64px ' + FONT; c.fillText('Spatial Home', 700, 120);
    c.font = '500 40px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.8)'; c.fillText('¿Cómo querés usar las manos?', 700, 200);
    const on = (m) => handMode === m;
    btn(w, 'm1', 90, 260, 590, 300, on(1) ? 'rgba(10,132,255,0.60)' : 'rgba(255,255,255,0.14)', '#fff', null, 0, { rad: 48 });
    btn(w, 'm2', 720, 260, 590, 300, on(2) ? 'rgba(10,132,255,0.60)' : 'rgba(255,255,255,0.14)', '#fff', null, 0, { rad: 48 });
    c.fillStyle = '#fff'; c.font = '700 60px ' + FONT; c.fillText('1 mano', 385, 350); c.fillText('2 manos', 1015, 350);
    c.font = '500 31px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.85)';
    c.fillText('Zoom: puño cerrado y', 385, 430); c.fillText('acercar o alejar la mano', 385, 474);
    c.fillText('Zoom: gesto OK con las', 1015, 430); c.fillText('dos manos, separarlas', 1015, 474);
    c.font = '500 36px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.8)'; c.fillText('Calidad de imagen', 700, 640);
    [[0.7, 'Baja 70%'], [0.85, 'Media 85%'], [1, 'Alta 100%']].forEach((q, i) => {
      const a = Math.abs(cfg.q - q[0]) < 0.01;
      btn(w, 'q' + q[0], 130 + i * 400, 690, 380, 110, a ? 'rgba(10,132,255,0.60)' : 'rgba(255,255,255,0.14)', '#fff', q[1], 38, { weight: 600 });
    });
  },
  onRegion(id, w) {
    if (id === 'm1' || id === 'm2') { handMode = id === 'm1' ? 1 : 2; store.set('hm', handMode); flash(handMode === 1 ? 'Modo: 1 mano' : 'Modo: 2 manos'); closeApp(); return; }
    if (id.charAt(0) === 'q') { cfg.q = parseFloat(id.slice(1)); store.set('q4', cfg.q); resize(); flash('Calidad: ' + Math.round(cfg.q * 100) + '%'); }
  },
});

createWindow({
  id: 'reloj', cw: 1200, ch: 800, worldW: 2.2, y: 0.03,
  tick(w, now) {
    const sec = Math.floor(Date.now() / (sw.running ? 80 : 1000));
    if (sec !== w._last) { w._last = sec; return true; }
    return false;
  },
  draw(w, now) {
    const c = w.ctx, d = new Date();
    c.fillStyle = 'rgba(255,255,255,0.65)'; c.font = '600 36px ' + FONT; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText('Reloj', 70, 78);
    // esfera
    c.save(); c.translate(320, 380);
    c.beginPath(); c.arc(0, 0, 250, 0, TAU); c.fillStyle = 'rgba(14,14,18,0.92)'; c.fill();
    c.lineWidth = 5; c.strokeStyle = 'rgba(255,255,255,0.28)'; c.stroke();
    for (let i = 0; i < 60; i++) {
      const a = i * TAU / 60, big = i % 5 === 0;
      c.strokeStyle = big ? '#fff' : 'rgba(255,255,255,0.5)'; c.lineWidth = big ? 7 : 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(Math.sin(a) * (big ? 205 : 220), -Math.cos(a) * (big ? 205 : 220)); c.lineTo(Math.sin(a) * 236, -Math.cos(a) * 236); c.stroke();
    }
    c.fillStyle = '#fff'; c.font = '600 44px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let h = 1; h <= 12; h++) { const a = h * TAU / 12; c.fillText(String(h), Math.sin(a) * 160, -Math.cos(a) * 160 + 2); }
    const sec = d.getSeconds() + d.getMilliseconds() / 1000, min = d.getMinutes() + sec / 60, hr = (d.getHours() % 12) + min / 60;
    handLine(c, hr * TAU / 12, 120, 15, '#fff');
    handLine(c, min * TAU / 60, 195, 10, '#fff');
    handLine(c, sec * TAU / 60, 214, 5, '#ff9f0a', -42);
    c.fillStyle = '#ff9f0a'; c.beginPath(); c.arc(0, 0, 14, 0, TAU); c.fill();
    c.fillStyle = '#111'; c.beginPath(); c.arc(0, 0, 5, 0, TAU); c.fill();
    c.restore();
    // hora digital y fecha
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = '#fff';
    c.font = '200 150px ' + FONT; c.fillText(pad2(d.getHours()) + ':' + pad2(d.getMinutes()), 620, 230);
    c.font = '300 64px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillText(':' + pad2(d.getSeconds()), 1012, 230);
    c.font = '500 36px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.7)';
    let ds = ''; try { ds = d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }); } catch (e) { ds = d.toDateString(); }
    c.fillText(ds.charAt(0).toUpperCase() + ds.slice(1), 624, 290);
    // cronometro
    rr(c, 610, 330, 530, 320, 40); c.fillStyle = 'rgba(255,255,255,0.08)'; c.fill();
    c.fillStyle = 'rgba(255,255,255,0.6)'; c.font = '600 28px ' + FONT; c.fillText('Cronómetro', 650, 378);
    const ms = swMs(now), mm = Math.floor(ms / 60000), ss = Math.floor(ms / 1000) % 60, cs = Math.floor(ms / 10) % 100;
    c.fillStyle = '#fff'; c.font = '300 96px ' + MONOF; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(pad2(mm) + ':' + pad2(ss) + '.' + pad2(cs), 875, 470);
    btn(w, 'swreset', 680, 530, 220, 84, sw.running ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.22)', sw.running ? 'rgba(255,255,255,0.35)' : '#fff', 'Reiniciar', 32, { weight: 600 });
    btn(w, 'swgo', 920, 530, 200, 84, sw.running ? 'rgba(255,69,58,0.35)' : 'rgba(48,209,88,0.35)', sw.running ? '#ff6961' : '#5be07c', sw.running ? 'Detener' : 'Iniciar', 32, { weight: 600 });
  },
  onRegion(id) {
    const now = performance.now();
    if (id === 'swgo') { if (sw.running) { sw.acc = swMs(now); sw.running = false; } else { sw.start = now; sw.running = true; } }
    else if (id === 'swreset' && !sw.running) sw.acc = 0;
  },
});

// ---------------- Calculadora (como la de iOS)
const calc = { disp: '0', acc: null, op: null, fresh: true };
const CALC_KEYS = [
  ['ac', 'AC', 'f'], ['neg', '±', 'f'], ['pct', '%', 'f'], ['div', '÷', 'o'],
  ['7', '7', 'd'], ['8', '8', 'd'], ['9', '9', 'd'], ['mul', '×', 'o'],
  ['4', '4', 'd'], ['5', '5', 'd'], ['6', '6', 'd'], ['sub', '−', 'o'],
  ['1', '1', 'd'], ['2', '2', 'd'], ['3', '3', 'd'], ['add', '+', 'o'],
  ['0', '0', 'd'], ['.', ',', 'd'], ['eq', '=', 'o'],
];
function calcFmt(n) {
  if (!Number.isFinite(n)) return 'Error';
  if (Math.abs(n) >= 1e9 || (n !== 0 && Math.abs(n) < 1e-7)) return n.toExponential(3).replace('+', '');
  return String(parseFloat(n.toPrecision(9)));
}
function calcDo(a, b, op) {
  if (op === 'add') return a + b; if (op === 'sub') return a - b; if (op === 'mul') return a * b;
  return b === 0 ? NaN : a / b;
}
function calcPress(id) {
  const cl = calc;
  if (cl.disp === 'Error' && id !== 'ac') return;
  if (/^[0-9.]$/.test(id)) {
    if (cl.fresh) { cl.disp = id === '.' ? '0.' : id; cl.fresh = false; }
    else {
      if (id === '.' && cl.disp.includes('.')) return;
      if (cl.disp.replace(/[-.]/g, '').length >= 9) return;
      cl.disp = (cl.disp === '0' && id !== '.') ? id : cl.disp + id;
    }
  } else if (id === 'ac') {
    if (calcLabelAC() === 'C') { cl.disp = '0'; cl.fresh = true; } else { cl.disp = '0'; cl.acc = null; cl.op = null; cl.fresh = true; }
  } else if (id === 'neg') {
    if (cl.disp !== '0') cl.disp = cl.disp.startsWith('-') ? cl.disp.slice(1) : '-' + cl.disp;
  } else if (id === 'pct') {
    cl.disp = calcFmt(parseFloat(cl.disp) / 100); cl.fresh = true;
  } else if (id === 'eq') {
    if (cl.op !== null && cl.acc !== null) { cl.disp = calcFmt(calcDo(cl.acc, parseFloat(cl.disp), cl.op)); cl.acc = null; cl.op = null; cl.fresh = true; }
  } else {   // + - × ÷
    if (cl.op !== null && cl.acc !== null && !cl.fresh) { cl.acc = calcDo(cl.acc, parseFloat(cl.disp), cl.op); cl.disp = calcFmt(cl.acc); }
    else cl.acc = parseFloat(cl.disp);
    cl.op = id; cl.fresh = true;
  }
}
const calcLabelAC = () => ((calc.disp !== '0' && !calc.fresh) ? 'C' : 'AC');
createWindow({
  id: 'calc', cw: 820, ch: 1260, worldW: 1.25, y: 0.02,
  draw(w) {
    const c = w.ctx, cw = w.cv.width;
    let t = calc.disp.replace('.', ',');
    let px = 170; c.font = '300 ' + px + 'px ' + FONT;
    while (c.measureText(t).width > cw - 120 && px > 60) { px -= 8; c.font = '300 ' + px + 'px ' + FONT; }
    c.fillStyle = '#fff'; c.textAlign = 'right'; c.textBaseline = 'alphabetic'; c.fillText(t, cw - 70, 215);
    const D = 150, G = 20, x0 = (cw - (4 * D + 3 * G)) / 2, y0 = 255;
    CALC_KEYS.forEach((k, i) => {
      const r = Math.floor(i / 4), q = i % 4;
      let x = x0 + q * (D + G), y = y0 + r * (D + G), wd = D;
      if (k[0] === '0') wd = 2 * D + G;
      if (k[0] === '.') x = x0 + 2 * (D + G);
      if (k[0] === 'eq') x = x0 + 3 * (D + G);
      const active = k[2] === 'o' && k[0] === calc.op && calc.fresh;
      let fill = k[2] === 'f' ? '#a5a5a5' : k[2] === 'o' ? '#ff9f0a' : '#3b3b3f', fg = k[2] === 'f' ? '#111' : '#fff';
      if (active) { fill = '#fff'; fg = '#ff9f0a'; }
      const label = k[0] === 'ac' ? calcLabelAC() : k[1];
      btn(w, k[0], x, y, wd, D, fill, fg, label, k[2] === 'o' ? 76 : 64, k[0] === '0' ? { align: 'left', pad: 58, weight: 400 } : { weight: 400 });
    });
  },
  onRegion(id) { calcPress(id); },
});

// ---------------- Fotos (con desplazamiento, como la rueda del raton)
const photos = { n: 0, ids: [], access: true, imgs: new Map(), view: -1, demo: false };
const PH = { cols: 5, cell: 190, gap: 14, top: 140, bottom: 745 };
function endAuto(w) { if (w.autoDir && w.autoT < 0.3) w.scrollV = w.autoDir * 1100; w.autoDir = 0; w.autoT = 0; }
function demoUrl(id, size) {
  const cv = document.createElement('canvas'); cv.width = size; cv.height = Math.round(size * 0.75);
  const c = cv.getContext('2d'), hue = (parseInt(id, 10) * 47) % 360;
  const g = c.createLinearGradient(0, 0, cv.width, cv.height); g.addColorStop(0, 'hsl(' + hue + ',70%,60%)'); g.addColorStop(1, 'hsl(' + ((hue + 60) % 360) + ',70%,35%)');
  c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
  c.fillStyle = 'rgba(255,255,255,0.85)'; c.font = '700 ' + Math.round(size / 4) + 'px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(id, cv.width / 2, cv.height / 2);
  return cv.toDataURL('image/jpeg', 0.8);
}
function photoInit() {
  photos.ids = []; photos.view = -1;
  if (NATIVE) {
    try { photos.access = !!window.VH.photoAccess(); photos.n = photos.access ? window.VH.photoCount() : 0; } catch (e) { photos.access = false; photos.n = 0; }
  } else if (Q.has('demo')) { photos.access = true; photos.n = 61; photos.demo = true; }
  else { photos.access = false; photos.n = 0; }
}
window.__photosChanged = () => { if (wins.fotos && wins.fotos.open) { photoInit(); wins.fotos.dirty = true; } };
function photoId(i) {
  if (i < 0 || i >= photos.n) return null;
  if (photos.ids[i] === undefined) {
    const base = Math.floor(i / 30) * 30; let list = [];
    if (NATIVE) { try { list = String(window.VH.photoIds(base, 30)).split(',').filter(Boolean); } catch (e) { list = []; } }
    else for (let k = 0; k < 30 && base + k < photos.n; k++) list.push(String(base + k + 1));
    list.forEach((id, k) => { photos.ids[base + k] = id; });
    for (let k = 0; k < 30 && base + k < photos.n; k++) if (photos.ids[base + k] === undefined) photos.ids[base + k] = null;
  }
  return photos.ids[i];
}
function photoImg(id, size) {
  const key = id + ':' + size; let e = photos.imgs.get(key);
  if (!e) {
    const im = new Image(); e = { im, ok: false };
    im.onload = () => { e.ok = true; if (wins.fotos) wins.fotos.dirty = true; };
    im.src = NATIVE ? '/photo/' + id + '?s=' + size : demoUrl(id, size);
    photos.imgs.set(key, e);
    if (photos.imgs.size > 90) photos.imgs.delete(photos.imgs.keys().next().value);
  }
  return e.ok ? e.im : null;
}
function drawCover(c, im, x, y, s) {
  const m = Math.min(im.width, im.height), sx = (im.width - m) / 2, sy = (im.height - m) / 2;
  c.drawImage(im, sx, sy, m, m, x, y, s, s);
}
createWindow({
  id: 'fotos', cw: 1300, ch: 930, worldW: 2.4, y: 0.03,
  onOpen() { photoInit(); },
  draw(w) {
    const c = w.ctx, cw = w.cv.width;
    c.fillStyle = '#fff'; c.font = '700 58px ' + FONT; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('Fotos', 70, 84);
    if (!photos.n) {
      c.textAlign = 'center'; c.fillStyle = 'rgba(255,255,255,0.75)'; c.font = '500 38px ' + FONT;
      c.fillText(photos.access ? 'No hay fotos para mostrar' : 'Sin permiso para ver las fotos', cw / 2, 380);
      c.font = '400 28px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillText(photos.access ? '' : 'Activá el permiso de fotos en los ajustes de la app y volvé a abrirla', cw / 2, 440);
      w.scrollMax = 0; return;
    }
    const { cols, cell, gap, top, bottom } = PH, vh = bottom - top;
    const gridW = cols * cell + (cols - 1) * gap, x0 = (cw - gridW) / 2;
    if (photos.view >= 0) {   // visor
      const id = photoId(photos.view);
      btn(w, 'back', cw - 330, 44, 260, 70, 'rgba(255,255,255,0.18)', '#fff', '‹  Fotos', 32, { weight: 600 });
      c.textAlign = 'right'; c.fillStyle = 'rgba(255,255,255,0.6)'; c.font = '500 30px ' + FONT;
      const ay = 150, ah = 590, ax = 150, aw = cw - 300;
      const im = id ? photoImg(id, 1280) || photoImg(id, 256) : null;
      if (im) {
        const k = Math.min(aw / im.width, ah / im.height), dw = im.width * k, dh = im.height * k;
        c.save(); rr(c, ax + (aw - dw) / 2, ay + (ah - dh) / 2, dw, dh, 26); c.clip();
        c.drawImage(im, ax + (aw - dw) / 2, ay + (ah - dh) / 2, dw, dh); c.restore();
      }
      c.textAlign = 'center'; c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillText((photos.view + 1) + ' de ' + photos.n, cw / 2, 765);
      if (photos.view > 0) btn(w, 'vprev', 40, 395, 90, 90, 'rgba(255,255,255,0.18)', '#fff', '‹', 70, { weight: 300 });
      if (photos.view < photos.n - 1) btn(w, 'vnext', cw - 130, 395, 90, 90, 'rgba(255,255,255,0.18)', '#fff', '›', 70, { weight: 300 });
      w.scrollMax = 0; return;
    }
    const rows = Math.ceil(photos.n / cols), contentH = rows * cell + (rows - 1) * gap;
    w.scrollMax = Math.max(0, contentH - vh);
    w.scroll = clamp(w.scroll, 0, w.scrollMax);
    c.textAlign = 'right'; c.fillStyle = 'rgba(255,255,255,0.6)'; c.font = '500 30px ' + FONT; c.textBaseline = 'middle';
    c.fillText('Recientes  ·  ' + photos.n + (photos.n === 1 ? ' foto' : ' fotos'), cw - 70, 84);
    c.save(); c.beginPath(); c.rect(0, top, cw, vh); c.clip();
    for (let r = 0; r < rows; r++) {
      const y = top + r * (cell + gap) - w.scroll;
      if (y > bottom || y + cell < top) continue;
      for (let q = 0; q < cols; q++) {
        const i = r * cols + q; if (i >= photos.n) break;
        const x = x0 + q * (cell + gap), id = photoId(i);
        c.save(); rr(c, x, y, cell, cell, 22); c.clip();
        const im = id ? photoImg(id, 256) : null;
        if (im) drawCover(c, im, x, y, cell); else { c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(x, y, cell, cell); }
        c.restore();
        const hv = w.hover === 'p' + i;
        if (hv) { rr(c, x, y, cell, cell, 22); c.lineWidth = 6; c.strokeStyle = 'rgba(255,255,255,0.95)'; c.stroke(); }
        const ry = Math.max(y, top), rb = Math.min(y + cell, bottom);
        if (rb - ry > 40) w.regions.push({ id: 'p' + i, x, y: ry, w: cell, h: rb - ry });
      }
    }
    c.restore();
    if (w.scrollMax > 0) {   // barra de desplazamiento y botones para subir y bajar (apretar o mantener)
      const bh = Math.max(60, vh * vh / contentH), by = top + (vh - bh) * (w.scroll / w.scrollMax);
      rr(c, cw - 22, by, 9, bh, 4.5); c.fillStyle = 'rgba(255,255,255,0.45)'; c.fill();
      const bx = cw - 128, up = w.scroll > 1, dn = w.scroll < w.scrollMax - 1;
      btn(w, 'sup', bx, 300, 100, 100, up ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.07)', '#fff', null);
      btn(w, 'sdn', bx, 460, 100, 100, dn ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.07)', '#fff', null);
      c.fillStyle = up ? '#fff' : 'rgba(255,255,255,0.3)'; c.beginPath(); c.moveTo(bx + 50, 336); c.lineTo(bx + 24, 372); c.lineTo(bx + 76, 372); c.closePath(); c.fill();
      c.fillStyle = dn ? '#fff' : 'rgba(255,255,255,0.3)'; c.beginPath(); c.moveTo(bx + 50, 524); c.lineTo(bx + 24, 488); c.lineTo(bx + 76, 488); c.closePath(); c.fill();
    }
  },
  onRegion(id) {
    if (id === 'back') photos.view = -1;
    else if (id === 'vprev') photos.view = Math.max(0, photos.view - 1);
    else if (id === 'vnext') photos.view = Math.min(photos.n - 1, photos.view + 1);
    else if (id[0] === 'p') photos.view = parseInt(id.slice(1), 10);
  },
});



// ---------------- 6DoF con ARCore: la camara pasa a ARCore y de ahi llegan las imagenes y tu posicion
const ar = { on: false, wanted: false, ready: false, status: '', seq: 0, tok: 0, calibrated: false, yawAcc: [], p0: null, yaw: 0, startT: 0, tx: 0, ty: 0, tz: 0, sx: 0, sy: 0, sz: 0 };
const arCv = document.createElement('canvas'); arCv.width = 640; arCv.height = 480;
let arTex = null;
const AX_Y = new THREE.Vector3(0, 1, 0);
function arSetStatus(t) { if (ar.status !== t) { ar.status = t; modBump(); } }
function drawAr(bmp, rot) {
  const sw = rot % 180 === 0, cw = sw ? bmp.width : bmp.height, ch = sw ? bmp.height : bmp.width;
  if (arCv.width !== cw || arCv.height !== ch) { arCv.width = cw; arCv.height = ch; }
  const c = arCv.getContext('2d');
  c.save(); c.translate(cw / 2, ch / 2); c.rotate(rot * Math.PI / 180); c.drawImage(bmp, -bmp.width / 2, -bmp.height / 2); c.restore();
  if (!arTex) { arTex = new THREE.CanvasTexture(arCv); arTex.minFilter = THREE.LinearFilter; arTex.magFilter = THREE.LinearFilter; arTex.generateMipmaps = false; }
  arTex.needsUpdate = true;
  bgMat.uniforms.tVideo.value = arTex; bgMat.uniforms.uVidAsp.value = cw / ch;
  if (!ar.ready) { ar.ready = true; camReady = true; }
}
function arPose(p) {
  if (!ar.on) return;
  const qa = new THREE.Quaternion(p[3], p[4], p[5], p[6]);
  const fa = new THREE.Vector3(0, 0, -1).applyQuaternion(qa);
  if (!ar.calibrated) {
    const fh = new THREE.Vector3(0, 0, -1).applyQuaternion(headQ);
    if (Math.abs(fa.y) > 0.7 || Math.abs(fh.y) > 0.7) { arSetStatus('mirá al frente para calibrar'); return; }
    ar.yawAcc.push(Math.atan2(-fh.x, -fh.z) - Math.atan2(-fa.x, -fa.z));
    if (ar.yawAcc.length < 6) { arSetStatus('calibrando'); return; }
    let sx = 0, sz = 0; for (const y of ar.yawAcc) { sx += Math.sin(y); sz += Math.cos(y); }
    ar.yaw = Math.atan2(sx, sz); ar.p0 = [p[0], p[1], p[2]]; ar.calibrated = true; ar.yawAcc = [];
    ar.tx = ar.ty = ar.tz = ar.sx = ar.sy = ar.sz = 0;
    arSetStatus('tracking'); flash('6DoF listo: caminá de verdad para moverte', 3500);
    return;
  }
  const d = new THREE.Vector3(p[0] - ar.p0[0], p[1] - ar.p0[1], p[2] - ar.p0[2]).applyAxisAngle(AX_Y, ar.yaw);
  ar.tx = d.x; ar.ty = d.y; ar.tz = d.z;
}
async function arPump(tok) {
  let pollT = 0;
  while (ar.on && ar.tok === tok) {
    try {
      const r = await fetch('/arframe?after=' + ar.seq + '&t=' + Date.now(), { cache: 'no-store' });
      const st = r.headers.get('X-State') || '';
      if (st.startsWith('error')) { arFail('ARCore: ' + st.slice(6, 80)); return; }
      if (r.status === 200) {
        const sq = +r.headers.get('X-Seq'), rot = +r.headers.get('X-Rot') || 0;
        const pose = (r.headers.get('X-Pose') || '').split(',').map(Number);
        const bmp = await createImageBitmap(await r.blob());
        drawAr(bmp, rot); bmp.close(); ar.seq = sq;
        if (st === 'tracking' && pose.length === 7 && pose.every(Number.isFinite)) arPose(pose);
        else if (st === 'lost') arSetStatus('perdido');
      } else await new Promise((res) => setTimeout(res, 40));
    } catch (e) { await new Promise((res) => setTimeout(res, 200)); }
    if (!ar.calibrated && performance.now() - ar.startT > 14000) { arFail('No se pudo seguir tu posición (poca luz o pared lisa). Se usa el modo de gestos.'); return; }
  }
}
function arFail(msg) { flash(msg, 5000); arEnd(true); modBump(); }
async function arBegin() {
  if (!NATIVE || ar.on) return;
  ar.on = true; ar.ready = false; ar.calibrated = false; ar.yawAcc = []; ar.seq = 0; ar.startT = performance.now(); arSetStatus('iniciando');
  const tok = ++ar.tok;
  try { const st = video.srcObject; if (st) st.getTracks().forEach((t) => t.stop()); video.srcObject = null; } catch (e) { /* nada */ }
  await new Promise((res) => setTimeout(res, 600));
  if (!ar.on || ar.tok !== tok) return;
  let r = 'error:sin puente';
  try { r = String(window.VH.arStart(false)); } catch (e) { r = 'error:' + e; }
  if (r === 'ok') { arPump(tok); return; }
  if (r === 'sin_soporte') arFail('Este celular no soporta ARCore. Se usa el modo de gestos.');
  else if (r === 'instalar') arFail('Falta "Servicios de Google Play para RA". Instalalo desde Play Store y volvé a entrar.');
  else arFail('6DoF: ' + r.slice(0, 70));
}
function arEnd(restartCam) {
  if (!ar.on) return;
  ar.on = false; ar.tok++; ar.ready = false; ar.calibrated = false; ar.yawAcc = []; arSetStatus('apagado');
  try { window.VH.arStop(); } catch (e) { /* nada */ }
  if (restartCam) { camReady = false; startCamera(); }
}

// ---------------- Apps 3D: Dibujo y Desarme (motores en draw.js y disarm.js)
const eyePos = new THREE.Vector3();   // posicion de tu cabeza (con ARCore se mueve cuando caminas; si no, queda en el origen)
function mkRay(nx, ny) { ray.setFromCamera({ x: nx, y: ny }, centerCam); return new THREE.Ray(ray.ray.origin.clone(), ray.ray.direction.clone()); }
const appEnv = { scene, centerCam, eye: eyePos, mkRay, flash, oneHand: () => handMode === 1, sound: () => soundOn };
const drawApp = createDraw(appEnv), disarmApp = createDisarm(appEnv), gameApp = createGames(appEnv);
let curMod = null;
function modBump() { if (curMod) curMod.bump(); }
const arLine = () => (ar.on ? (ar.calibrated ? '6DoF activo' : '6DoF: ' + (ar.status || '...')) : '6DoF apagado');

function wrapText(c, text, x, y, maxW, lh) {
  const words = text.split(' '); let line = '';
  for (const w of words) { const t = line ? line + ' ' + w : w; if (c.measureText(t).width > maxW && line) { c.fillText(line, x, y); y += lh; line = w; } else line = t; }
  if (line) c.fillText(line, x, y);
  return y;
}

// ---- Dibujo (menu lateral con pinceles, tamano y color)
const wheelCv = document.createElement('canvas'); wheelCv.width = wheelCv.height = 260;
{
  const c = wheelCv.getContext('2d'), im = c.createImageData(260, 260);
  for (let y = 0; y < 260; y++) for (let x = 0; x < 260; x++) {
    const dx = x - 130, dy = y - 130, r = Math.hypot(dx, dy) / 130, k = (y * 260 + x) * 4;
    if (r > 1) { im.data[k + 3] = 0; continue; }
    const col = hsv(((Math.atan2(dy, dx) / TAU) + 1) % 1, r, 1);
    im.data[k] = col.r * 255; im.data[k + 1] = col.g * 255; im.data[k + 2] = col.b * 255; im.data[k + 3] = r > 0.985 ? 150 : 255;
  }
  c.putImageData(im, 0, 0);
}
const DX = { sx0: 60, sx1: 740, sy: 195, wcx: 230, wcy: 1075, wr: 130, vx: 400, vy0: 945, vy1: 1205 };
function brushIcon(c, br, x, y, w, h, col) {
  c.save(); rr(c, x, y, w, h, 18); c.clip();
  c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x, y, w, h);
  const hex = '#' + col.getHexString(), n = 30;
  const pt = (i) => [x + 22 + (w - 44) * i / n, y + h * 0.5 + Math.sin(i / n * 6.3 + 0.4) * h * 0.2];
  c.lineCap = 'round'; c.lineJoin = 'round';
  if (br.kind === 'eraser') {
    c.fillStyle = '#f2a8c0'; rr(c, x + w * 0.3, y + h * 0.28, w * 0.4, h * 0.36, 8); c.fill(); c.fillStyle = '#fff'; c.fillRect(x + w * 0.3, y + h * 0.28, w * 0.14, h * 0.36);
  } else if (br.kind === 'points') {
    for (let i = 0; i <= n; i += Math.max(1, Math.round(br.gap || 2))) {
      const [px, py] = pt(i);
      for (let k = 0; k < (br.scatter ? 4 : 1); k++) {
        const ox = br.scatter ? (Math.random() - 0.5) * 18 : 0, oy = br.scatter ? (Math.random() - 0.5) * 18 : 0;
        c.fillStyle = br.fire ? 'hsl(' + (10 + Math.random() * 30) + ',100%,55%)' : hex;
        if (br.tex === 'star') { c.beginPath(); for (let s = 0; s < 10; s++) { const a = -Math.PI / 2 + s * Math.PI / 5, rr2 = s % 2 ? 4 : 10; c.lineTo(px + ox + Math.cos(a) * rr2, py + oy + Math.sin(a) * rr2); } c.closePath(); c.fill(); }
        else { c.beginPath(); c.arc(px + ox, py + oy, br.scatter ? 2.5 : 5 + (br.sz || 1) * 1.5, 0, TAU); c.fill(); }
      }
    }
  } else {
    const lw = Math.max(2, 5 * br.r * 1.4);
    if (br.rainbow) { const gr = c.createLinearGradient(x, 0, x + w, 0); ['#f33', '#fa0', '#ee2', '#3c3', '#39f', '#93f'].forEach((q, i) => gr.addColorStop(i / 5, q)); c.strokeStyle = gr; }
    else c.strokeStyle = br.white ? '#fff' : hex;
    if (br.glow) { c.shadowColor = hex; c.shadowBlur = 18; }
    c.globalAlpha = br.mat === 'smoke' || br.mat === 'glass' ? 0.5 : 1; c.lineWidth = lw;
    c.beginPath(); for (let i = 0; i <= n; i++) { const [px, py] = pt(i); const jy = br.jitter ? (Math.random() - 0.5) * 12 : 0; if (i) c.lineTo(px, py + jy); else c.moveTo(px, py + jy); } c.stroke();
    if (br.id === 'cinta') { c.globalAlpha = 0.5; c.lineWidth = lw * 2; c.stroke(); }
  }
  c.restore();
}
createWindow({
  id: 'dibujo', cw: 800, ch: 1340, worldW: 1.25, y: 0, theta: -22, lastV: -1, dragIds: ['size', 'wheel', 'val'],
  onOpen(w) { curMod = drawApp; drawApp.enter(); w.lastV = -1; w.dirty = true; flash('Mantené el gesto OK y mové la mano para dibujar', 4500); if (ar.wanted) arBegin(); },
  onClose() { drawApp.exit(); curMod = null; arEnd(true); },
  tick(w) { if (w.lastV !== drawApp.S.version) { w.lastV = drawApp.S.version; return true; } return false; },
  draw(w, now) {
    const c = w.ctx, S = drawApp.S, col = drawApp.color();
    c.fillStyle = '#fff'; c.font = '700 46px ' + FONT; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('Dibujo', 50, 62);
    c.font = '600 30px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText('Tamaño', 50, 125);
    // control de tamano (trazo que engorda)
    const L = DX.sx1 - DX.sx0, hx = DX.sx0 + S.size * L;
    c.fillStyle = 'rgba(255,255,255,0.25)'; c.beginPath(); c.moveTo(DX.sx0, DX.sy - 2); c.lineTo(DX.sx1, DX.sy - 22); c.lineTo(DX.sx1, DX.sy + 22); c.lineTo(DX.sx0, DX.sy + 2); c.closePath(); c.fill();
    c.save(); c.beginPath(); c.rect(DX.sx0, 0, hx - DX.sx0, 400); c.clip(); c.fillStyle = '#' + col.getHexString();
    c.beginPath(); c.moveTo(DX.sx0, DX.sy - 2); c.lineTo(DX.sx1, DX.sy - 22); c.lineTo(DX.sx1, DX.sy + 22); c.lineTo(DX.sx0, DX.sy + 2); c.closePath(); c.fill(); c.restore();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(hx, DX.sy - 2 + (hx - DX.sx0) / L * -20 + 0, 20, 0, TAU); c.fill(); c.lineWidth = 5; c.strokeStyle = 'rgba(0,0,0,0.35)'; c.stroke();
    w.regions.push({ id: 'size', x: DX.sx0 - 20, y: DX.sy - 50, w: L + 40, h: 100 });
    if (w.hover === 'size') { rr(c, DX.sx0 - 20, DX.sy - 50, L + 40, 100, 30); c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,0.5)'; c.stroke(); }
    // pinceles
    c.font = '600 30px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.7)'; c.textAlign = 'left'; c.fillText('Pinceles', 50, 285);
    const pages = Math.ceil(BRUSHES.length / PER_PAGE);
    for (let i = 0; i < PER_PAGE; i++) {
      const bi = S.page * PER_PAGE + i; if (bi >= BRUSHES.length) break;
      const x = 50 + (i % 3) * 240, y = 315 + Math.floor(i / 3) * 170, br = BRUSHES[bi];
      brushIcon(c, br, x, y, 220, 120, col);
      c.fillStyle = '#fff'; c.font = '500 26px ' + FONT; c.textAlign = 'center'; c.fillText(br.name, x + 110, y + 143);
      w.regions.push({ id: 'b' + i, x, y, w: 220, h: 155 });
      if (S.brush === bi) { rr(c, x, y, 220, 125, 18); c.lineWidth = 6; c.strokeStyle = '#4da3ff'; c.stroke(); }
      else if (w.hover === 'b' + i) { rr(c, x, y, 220, 125, 18); c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,0.8)'; c.stroke(); }
    }
    btn(w, 'prev', 50, 830, 210, 64, 'rgba(255,255,255,0.18)', '#fff', '◀ Anterior', 28, { weight: 600 });
    btn(w, 'next', 540, 830, 210, 64, 'rgba(255,255,255,0.18)', '#fff', 'Siguiente ▶', 28, { weight: 600 });
    c.fillStyle = 'rgba(255,255,255,0.75)'; c.font = '600 28px ' + FONT; c.textAlign = 'center'; c.fillText((S.page + 1) + ' / ' + pages, 400, 864);
    // color
    c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = '600 30px ' + FONT; c.fillText('Color', 50, 930);
    c.drawImage(wheelCv, DX.wcx - 130, DX.wcy - 130);
    c.fillStyle = 'rgba(0,0,0,' + (1 - S.v) + ')'; c.beginPath(); c.arc(DX.wcx, DX.wcy, 130, 0, TAU); c.fill();
    const ma = S.h * TAU, mx = DX.wcx + Math.cos(ma) * S.s * 130, my = DX.wcy + Math.sin(ma) * S.s * 130;
    c.lineWidth = 6; c.strokeStyle = '#fff'; c.beginPath(); c.arc(mx, my, 14, 0, TAU); c.stroke(); c.lineWidth = 2; c.strokeStyle = '#000'; c.beginPath(); c.arc(mx, my, 17, 0, TAU); c.stroke();
    w.regions.push({ id: 'wheel', x: DX.wcx - 135, y: DX.wcy - 135, w: 270, h: 270 });
    const vg = c.createLinearGradient(0, DX.vy0, 0, DX.vy1), top = hsv(S.h, S.s, 1);
    vg.addColorStop(0, '#' + top.getHexString()); vg.addColorStop(1, '#000');
    rr(c, DX.vx, DX.vy0, 46, DX.vy1 - DX.vy0, 22); c.fillStyle = vg; c.fill();
    const vy = DX.vy0 + (1 - S.v) * (DX.vy1 - DX.vy0 - 0); c.fillStyle = '#fff'; c.beginPath(); c.arc(DX.vx + 23, clamp(vy, DX.vy0 + 6, DX.vy1 - 6), 17, 0, TAU); c.fill(); c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,0.4)'; c.stroke();
    w.regions.push({ id: 'val', x: DX.vx - 20, y: DX.vy0 - 10, w: 86, h: DX.vy1 - DX.vy0 + 20 });
    // color actual e historial
    c.fillStyle = 'rgba(255,255,255,0.6)'; c.font = '500 24px ' + FONT; c.textAlign = 'center'; c.fillText('Actual', 640, 960);
    c.fillStyle = '#' + col.getHexString(); c.beginPath(); c.arc(640, 1020, 46, 0, TAU); c.fill(); c.lineWidth = 5; c.strokeStyle = '#fff'; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillText('Anteriores', 640, 1100);
    for (let i = 0; i < 8; i++) {
      const hxx = 548 + (i % 4) * 62, hyy = 1140 + Math.floor(i / 4) * 62;
      c.fillStyle = S.history[i] || 'rgba(255,255,255,0.12)'; c.beginPath(); c.arc(hxx, hyy, 24, 0, TAU); c.fill();
      if (S.history[i]) w.regions.push({ id: 'h' + i, x: hxx - 27, y: hyy - 27, w: 54, h: 54 });
      if (w.hover === 'h' + i) { c.lineWidth = 4; c.strokeStyle = '#fff'; c.beginPath(); c.arc(hxx, hyy, 28, 0, TAU); c.stroke(); }
    }
    const armed = S.clearArm && now < S.clearArm;
    btn(w, 'undo', 50, 1232, 270, 70, 'rgba(255,255,255,0.18)', '#fff', 'Deshacer', 30, { weight: 600 });
    btn(w, 'clear', 480, 1232, 270, 70, armed ? 'rgba(255,90,90,0.9)' : 'rgba(255,255,255,0.18)', '#fff', armed ? '¿Seguro? Tocá' : 'Borrar todo', 30, { weight: 600 });
  },
  onDrag(w, id, p) {
    if (id === 'size') drawApp.setSize01((p.x - DX.sx0) / (DX.sx1 - DX.sx0));
    else if (id === 'wheel') { const dx = p.x - DX.wcx, dy = p.y - DX.wcy; drawApp.setHSV(Math.atan2(dy, dx) / TAU, Math.min(1, Math.hypot(dx, dy) / 130), null); }
    else if (id === 'val') drawApp.setHSV(null, null, 1 - (p.y - DX.vy0) / (DX.vy1 - DX.vy0));
    w.dirty = true;
  },
  onRegion(id, w) {
    const now = performance.now();
    if (/^b\d$/.test(id)) { const bi = drawApp.S.page * PER_PAGE + (+id.slice(1)); if (bi < BRUSHES.length) drawApp.setBrush(bi); }
    else if (id === 'prev') drawApp.setPage(-1);
    else if (id === 'next') drawApp.setPage(1);
    else if (/^h\d$/.test(id)) { const hx = drawApp.S.history[+id.slice(1)]; if (hx) drawApp.setFromHex(hx); }
    else if (id === 'undo') drawApp.undo();
    else if (id === 'clear') { if (drawApp.clearAll(now)) flash('Dibujo borrado', 2000); else flash('Tocá "Borrar todo" otra vez para confirmar', 3000); }
    w.dirty = true;
  },
});

// ---- Desarme (VR box y celular en vista explosionada, con 6DoF para caminar alrededor)
const DSX = { x0: 70, x1: 730, y: 318 };
createWindow({
  id: 'desarme', cw: 800, ch: 1060, worldW: 1.25, y: 0, theta: -27, lastV: -1, dragIds: ['ex'],
  onOpen(w) {
    curMod = disarmApp; disarmApp.enter(); w.lastV = -1; w.dirty = true;
   
    flash(handMode === 1 ? 'Una mano: cerrá el puño y acercalo o alejalo para desarmar. Pellizcá una pieza para ver qué es' : 'Dos manos en OK: separalas para desarmar. Pellizcá una pieza para ver qué es', 5500);
    if (ar.wanted) arBegin();
  },
  onClose() { disarmApp.exit(); curMod = null; arEnd(true); },
  tick(w) { if (w.lastV !== disarmApp.S.version) { w.lastV = disarmApp.S.version; return true; } return false; },
  draw(w) {
    const c = w.ctx, S = disarmApp.S, off = 'rgba(255,255,255,0.2)';
    c.fillStyle = '#fff'; c.font = '700 46px ' + FONT; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText('Desarme', 50, 56);
    c.font = '500 26px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.65)'; c.fillText('VR box y celular, pieza por pieza', 50, 100);
    btn(w, 'toggle', 50, 130, 700, 96, S.target > 0.5 ? 'rgba(255,140,60,0.9)' : 'rgba(60,150,255,0.9)', '#fff', S.target > 0.5 ? 'Armar' : 'Desarmar', 44, { weight: 700 });
    c.font = '600 28px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.75)'; c.textAlign = 'left'; c.fillText('Separación', 50, 262);
    const L = DSX.x1 - DSX.x0, hx = DSX.x0 + S.e * L;
    c.fillStyle = 'rgba(255,255,255,0.25)'; rr(c, DSX.x0, DSX.y - 8, L, 16, 8); c.fill();
    c.fillStyle = '#5ab0ff'; rr(c, DSX.x0, DSX.y - 8, Math.max(16, hx - DSX.x0), 16, 8); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(hx, DSX.y, 22, 0, TAU); c.fill(); c.lineWidth = 5; c.strokeStyle = 'rgba(0,0,0,0.35)'; c.stroke();
    w.regions.push({ id: 'ex', x: DSX.x0 - 24, y: DSX.y - 50, w: L + 48, h: 100 });
    if (w.hover === 'ex') { rr(c, DSX.x0 - 24, DSX.y - 50, L + 48, 100, 30); c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,0.5)'; c.stroke(); }
    btn(w, 'auto', 50, 380, 340, 76, S.auto ? 'rgba(80,200,120,0.85)' : off, '#fff', S.auto ? 'Girar solo: sí' : 'Girar solo: no', 30, { weight: 600 });
    btn(w, 'view', 410, 380, 340, 76, off, '#fff', 'Ver: ' + disarmApp.viewName(), 30, { weight: 600 });
    const inf = disarmApp.info();
    rr(c, 40, 490, 720, 380, 26); c.fillStyle = 'rgba(255,255,255,0.08)'; c.fill();
    c.textAlign = 'left';
    if (inf) {
      c.fillStyle = inf.grp === 'Celular' ? '#ffd36a' : '#6ee0f0'; c.font = '600 24px ' + FONT; c.fillText(inf.grp.toUpperCase(), 70, 530);
      c.fillStyle = '#fff'; c.font = '700 40px ' + FONT; c.fillText(inf.name, 70, 580);
      c.font = '500 30px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.92)'; wrapText(c, inf.desc, 70, 640, 650, 42);
    } else {
      c.fillStyle = 'rgba(255,255,255,0.8)'; c.font = '500 32px ' + FONT; wrapText(c, 'Pellizcá una pieza (rápido) para ver qué es y para qué sirve.', 70, 560, 650, 44);
    }
    c.font = '500 25px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.6)';
    wrapText(c, 'Pellizcá y arrastrá para girar. Con dos manos en OK, separalas para desarmar y juntalas para armar. Con una mano, cerrá el puño y acercalo o alejalo.', 50, 915, 700, 34);
  },
  onDrag(w, id, p) { if (id === 'ex') disarmApp.setE((p.x - DSX.x0) / (DSX.x1 - DSX.x0)); w.dirty = true; },
  onRegion(id, w) {
    if (id === 'toggle') disarmApp.toggle(); else if (id === 'auto') disarmApp.toggleAuto(); else if (id === 'view') disarmApp.cycleView();
    w.dirty = true;
  },
});

// ---- Juegos: un solo panel lateral para todos (puntos, tiempo, reiniciar)
createWindow({
  id: 'juego', cw: 640, ch: 940, worldW: 0.8, y: 0, theta: -36, lastV: -1,
  onOpen(w) { curMod = gameApp; gameApp.enter(); w.lastV = -1; w.dirty = true; },
  onClose() { gameApp.exit(); curMod = null; },
  tick(w) { if (w.lastV !== gameApp.S.version) { w.lastV = gameApp.S.version; return true; } return false; },
  draw(w) {
    const c = w.ctx, S = gameApp.S;
    c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.font = '700 44px ' + FONT; c.fillText(S.name, 40, 70);
    c.font = '500 28px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText('Puntos', 44, 156);
    c.fillStyle = '#fff'; c.font = '800 118px ' + FONT; c.fillText(String(S.score), 44, 236);
    c.font = '500 28px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText('Mejor: ' + S.best, 44, 316);
    if (S.state === 'play' && S.left > 0) c.fillText('Tiempo: ' + Math.ceil(S.left) + ' s', 44, 360);
    c.textAlign = 'left'; c.fillStyle = '#ffe27a'; c.font = '600 30px ' + FONT; wrapText(c, S.state === 'over' ? S.msg : S.info, 44, 416, 552, 38);
    c.fillStyle = 'rgba(255,255,255,0.78)'; c.font = '500 25px ' + FONT; wrapText(c, S.how, 44, 540, 552, 33);
    btn(w, 'reset', 44, 690, 552, 92, 'rgba(10,132,255,0.72)', '#fff', S.state === 'over' ? 'Jugar otra vez' : 'Reiniciar', 36, { weight: 700 });
  },
  onRegion(id) { if (id === 'reset') gameApp.restart(); },
});

// ---- Tienda: sitios utiles con un toque, o escribir un link propio con el teclado en pantalla
const SITES = [
  ['Wikipedia', 'https://es.m.wikipedia.org', 'Enciclopedia libre', '#6b7280', 'W'], ['Mapas', 'https://maps.google.com', 'Ver lugares y rutas', '#34a853', 'M'],
  ['Traductor', 'https://translate.google.com', 'Traducir textos', '#4285f4', 'T'], ['Spotify', 'https://open.spotify.com', 'Música en la web', '#1db954', 'S'],
  ['Twitch', 'https://m.twitch.tv', 'Juegos en vivo', '#9146ff', 'T'], ['Reddit', 'https://www.reddit.com', 'Comunidades', '#ff4500', 'R'],
  ['Noticias', 'https://news.google.com', 'Titulares del día', '#ea4335', 'N'], ['Clima', 'https://www.accuweather.com', 'Pronóstico', '#f5a623', 'C'],
  ['Archive', 'https://archive.org', 'Libros, videos y webs viejas', '#3d3d45', 'A'], ['Duolingo', 'https://www.duolingo.com', 'Aprender idiomas', '#58cc02', 'D'],
  ['Khan Academy', 'https://es.khanacademy.org', 'Clases gratis', '#14bf96', 'K'],
];
const KROWS = ['1234567890', 'qwertyuiop', 'asdfghjklñ', 'zxcvbnm.-_'];
function normUrl(t) {
  t = t.trim(); if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  if (/\s/.test(t) || !/\./.test(t)) return 'https://www.google.com/search?q=' + encodeURIComponent(t);
  return 'https://' + t;
}
createWindow({
  id: 'tienda', cw: 1500, ch: 1240, worldW: 2.5, y: 0.03, mode: 'grid', text: '',
  onOpen(w) { w.mode = 'grid'; w.text = ''; w.dirty = true; },
  draw(w) {
    const c = w.ctx, cw = w.cv.width;
    c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.font = '700 60px ' + FONT; c.fillText('Tienda', 60, 70);
    btn(w, 'mode', cw - 590, 24, 310, 72, 'rgba(255,255,255,0.20)', '#fff', w.mode === 'grid' ? 'Escribir un link' : 'Volver', 32, { weight: 600 });
    if (w.mode === 'grid') {
      c.font = '500 30px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText('Sitios útiles. Tocá uno para abrirlo, o escribí el link que quieras.', 60, 140);
      for (let i = 0; i <= SITES.length; i++) {
        const col = i % 4, row = Math.floor(i / 4), x = 60 + col * 345, y = 190 + row * 330, own = i === SITES.length, st = own ? ['Tu link', '', 'Escribí una dirección web', '#0a84ff', '+'] : SITES[i];
        btn(w, own ? 'own' : 's' + i, x, y, 325, 300, 'rgba(255,255,255,0.12)', '#fff', null, 0, { rad: 40 });
        const g = c.createLinearGradient(x, y + 30, x, y + 130); g.addColorStop(0, st[3]); g.addColorStop(1, 'rgba(0,0,0,0.45)');
        c.fillStyle = st[3]; c.beginPath(); c.arc(x + 162, y + 90, 56, 0, TAU); c.fill();
        c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '700 58px ' + FONT; c.fillText(st[4], x + 162, y + 94);
        c.font = '700 36px ' + FONT; c.fillText(own ? st[0] : st[0], x + 162, y + 188);
        c.font = '500 25px ' + FONT; c.fillStyle = 'rgba(255,255,255,0.75)'; c.fillText(st[2].length > 24 ? st[2].slice(0, 24) : st[2], x + 162, y + 232);
        if (st[2].length > 24) c.fillText(st[2].slice(24).trim(), x + 162, y + 262);
        c.textAlign = 'left';
      }
    } else {
      rr(c, 60, 140, 1380, 96, 26); c.fillStyle = 'rgba(0,0,0,0.38)'; c.fill();
      c.font = '500 40px ' + MONOF; c.fillStyle = '#fff'; c.textAlign = 'left';
      const shown = w.text.length > 44 ? '…' + w.text.slice(-43) : w.text;
      c.fillText(shown || 'Escribí un link o una búsqueda', 90, 190); if (!shown) { c.fillStyle = 'rgba(255,255,255,0.0)'; }
      const KW = 118, KG = 14;
      KROWS.forEach((row, r) => { const x0 = (1500 - (row.length * KW + (row.length - 1) * KG)) / 2; [...row].forEach((ch, i) => btn(w, 'k' + ch, x0 + i * (KW + KG), 270 + r * 128, KW, 112, 'rgba(255,255,255,0.18)', '#fff', ch, 46, { weight: 600, rad: 28 })); });
      const ex = [['www.', 150], ['.com', 150], ['/', 110], [':', 110], ['?', 110], ['=', 110], ['&', 110], ['@', 110]]; let xx = 60;
      const tw = ex.reduce((a, q) => a + q[1] + KG, -KG); xx = (1500 - tw) / 2;
      ex.forEach((q) => { btn(w, 'k' + q[0], xx, 270 + 4 * 128, q[1], 112, 'rgba(255,255,255,0.12)', '#fff', q[0], 38, { weight: 600, rad: 28 }); xx += q[1] + KG; });
      btn(w, 'kback', 60, 270 + 5 * 128 + 10, 250, 112, 'rgba(255,255,255,0.18)', '#fff', 'Borrar', 36, { weight: 600, rad: 28 });
      btn(w, 'kspace', 330, 270 + 5 * 128 + 10, 520, 112, 'rgba(255,255,255,0.18)', '#fff', 'Espacio', 36, { weight: 600, rad: 28 });
      btn(w, 'kclear', 870, 270 + 5 * 128 + 10, 250, 112, 'rgba(255,255,255,0.18)', '#fff', 'Limpiar', 36, { weight: 600, rad: 28 });
      btn(w, 'kgo', 1140, 270 + 5 * 128 + 10, 300, 112, 'rgba(10,132,255,0.85)', '#fff', 'Ir', 44, { weight: 700, rad: 28 });
    }
  },
  onRegion(id, w) {
    if (id === 'mode') { w.mode = w.mode === 'grid' ? 'link' : 'grid'; return; }
    if (id === 'own') { w.mode = 'link'; return; }
    if (id.charAt(0) === 's' && w.mode === 'grid') { const st = SITES[+id.slice(1)]; if (st) openApp(webApp(st[0], st[1])); return; }
    if (id === 'kback') { w.text = w.text.slice(0, -1); return; }
    if (id === 'kclear') { w.text = ''; return; }
    if (id === 'kspace') { w.text += ' '; return; }
    if (id === 'kgo') { const u = normUrl(w.text); if (u) openApp(webApp('Web', u)); else flash('Escribí un link primero'); return; }
    if (id.charAt(0) === 'k') { if (w.text.length < 300) w.text += id.slice(1); }
  },
});

// ---- Ajustes (como los de visionOS: lista a la izquierda y detalle a la derecha)
createWindow({
  id: 'ajustes', cw: 1500, ch: 920, worldW: 2.4, y: 0.03, tab: 1, _s: -1,
  onOpen(w) { w.tab = 1; w.dirty = true; },
  tick(w, now) { if (w.tab === 4) { const k = Math.floor(now / 1000); if (k !== w._s) { w._s = k; return true; } } return false; },
  draw(w) {
    const c = w.ctx, tabs = ['Manos', 'Pantalla', 'Texto', 'Menú', 'Acerca de'], x0 = 520;
    c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.font = '700 54px ' + FONT; c.fillText('Ajustes', 64, 72);
    rr(c, 40, 130, 420, 700, 40); c.fillStyle = 'rgba(255,255,255,0.07)'; c.fill();
    tabs.forEach((t, i) => btn(w, 't' + i, 58, 148 + i * 132, 384, 108, w.tab === i ? 'rgba(10,132,255,0.62)' : 'rgba(255,255,255,0.0)', '#fff', t, 38, { align: 'left', pad: 36, rad: 32, weight: w.tab === i ? 700 : 500 }));
    const sel = (on) => (on ? 'rgba(10,132,255,0.65)' : 'rgba(255,255,255,0.16)');
    const lab = (t, y) => { c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = 'rgba(255,255,255,0.8)'; c.font = '600 34px ' + FONT; c.fillText(t, x0, y); };
    const row = (id, y, opts, cur, fs) => opts.forEach((q, i) => { const bw = Math.floor((920 - (opts.length - 1) * 16) / opts.length); btn(w, id + q[0], x0 + i * (bw + 16), y, bw, 100, sel(Math.abs(cur - q[0]) < 0.001), '#fff', q[1], fs || 32, { weight: 600, rad: 30 }); });
    const small = (t, y, maxW) => { c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,0.75)'; c.font = '500 28px ' + FONT; wrapText(c, t, x0, y, maxW || 900, 38); };
    if (w.tab === 0) {
      lab('Cómo usar las manos', 120);
      btn(w, 'm1', x0, 160, 450, 100, sel(handMode === 1), '#fff', '1 mano', 40, { weight: 700, rad: 30 });
      btn(w, 'm2', x0 + 470, 160, 450, 100, sel(handMode === 2), '#fff', '2 manos', 40, { weight: 700, rad: 30 });
      lab('Zona de click (qué tanto juntar los dedos)', 330);
      row('p', 370, [[1, 'Normal'], [1.35, 'Amplia'], [1.7, 'Muy amplia']], pinchK);
      lab('Transparencia de la detección', 540);
      row('h', 580, [[0.05, 'Casi invisible'], [0.25, 'Suave'], [0.55, 'Media'], [1, 'Visible']], handA, 28);
      lab('Seguimiento: rápido o preciso', 700);
      row('k', 740, [[0, 'Rápido'], [1, 'Preciso (más lento)']], trackQ, 32);
    } else if (w.tab === 1) {
      lab('Calidad de imagen', 140);
      row('q', 190, [[0.7, 'Baja 70%'], [0.85, 'Media 85%'], [1, 'Alta 100%']], cfg.q, 34);
      lab('Lente (curvatura)', 360);
      btn(w, 'lm', x0, 410, 120, 100, 'rgba(255,255,255,0.16)', '#fff', '-', 56, { weight: 700, rad: 30 }); btn(w, 'lp', x0 + 450, 410, 120, 100, 'rgba(255,255,255,0.16)', '#fff', '+', 56, { weight: 700, rad: 30 });
      c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = '700 48px ' + FONT; c.fillText(cfg.k1.toFixed(2), x0 + 285, 462);
      lab('Separación de ojos', 590);
      btn(w, 'sm', x0, 640, 120, 100, 'rgba(255,255,255,0.16)', '#fff', '-', 56, { weight: 700, rad: 30 }); btn(w, 'sp', x0 + 450, 640, 120, 100, 'rgba(255,255,255,0.16)', '#fff', '+', 56, { weight: 700, rad: 30 });
      c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = '700 48px ' + FONT; c.fillText((-cfg.sep * 100).toFixed(0), x0 + 285, 692);
    } else if (w.tab === 2) {
      lab('Tamaño del texto', 140);
      row('z', 190, [[0.85, 'Chico'], [1, 'Normal'], [1.25, 'Grande'], [1.5, 'Muy grande']], tsc, 30);
      small('Agranda las ventanas y los nombres del menú. Así se ve el texto con el tamaño elegido.', 340);
    } else if (w.tab === 3) {
      lab('Menú', 140);
      btn(w, 'center', x0, 190, 700, 100, 'rgba(255,255,255,0.16)', '#fff', 'Centrar el menú donde miro', 36, { weight: 600, rad: 30 });
      lab('Centrar con la mano (medio segundo)', 350);
      btn(w, 'rev', x0, 390, 900, 100, 'rgba(255,255,255,0.16)', '#fff', palmFlip ? 'Pellizco con el dorso hacia la cámara' : 'Pellizco con la palma hacia la cámara', 34, { weight: 600, rad: 30 });
      btn(w, 'snd', x0, 530, 700, 100, soundOn ? 'rgba(10,132,255,0.62)' : 'rgba(255,255,255,0.16)', '#fff', 'Sonido de los juegos: ' + (soundOn ? 'sí' : 'no'), 36, { weight: 600, rad: 30 });
      btn(w, 'hsw', x0, 650, 900, 100, 'rgba(255,255,255,0.16)', '#fff', handSwap ? 'Manos 3D: izquierda y derecha cambiadas' : 'Manos 3D: izquierda y derecha normal', 32, { weight: 600, rad: 30 });
      small('Para cambiar de página del menú, pellizcá en un lugar vacío y deslizá la mano hacia los costados.', 790);
    } else {
      lab('Spatial Home', 140);
      small('Apps y juegos para VR box con la cámara de fondo y control con las manos. Los juegos son de 3 grados de libertad: giran con tu cabeza, no con tus pasos.', 200);
      c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillText('Imagen: ' + renderFps + ' fps   Manos: ' + handFps + ' por segundo (' + Math.round(trackMs) + ' ms cada una)', x0, 420);
    }
  },
  onRegion(id, w) {
    if (id.charAt(0) === 't') { w.tab = +id.slice(1); return; }
    if (id === 'm1' || id === 'm2') { handMode = id === 'm1' ? 1 : 2; store.set('hm', handMode); flash(handMode === 1 ? 'Modo: 1 mano' : 'Modo: 2 manos'); return; }
    if (id.charAt(0) === 'q') { cfg.q = parseFloat(id.slice(1)); store.set('q4', cfg.q); resize(); flash('Calidad: ' + Math.round(cfg.q * 100) + '%'); return; }
    if (id.charAt(0) === 'p') { pinchK = parseFloat(id.slice(1)); store.set('pk', pinchK); flash('Zona de click ajustada'); return; }
    if (id.charAt(0) === 'k') { trackQ = parseInt(id.slice(1), 10); store.set('tq', trackQ); flash(trackQ ? 'Seguimiento preciso' : 'Seguimiento rápido'); return; }
    if (id.charAt(0) === 'h') { handA = parseFloat(id.slice(1)); store.set('ha', handA); handMat.opacity = handA; return; }
    if (id.charAt(0) === 'z') { tsc = parseFloat(id.slice(1)); store.set('tsc', tsc); return; }
    if (id === 'lp' || id === 'lm') { cfg.k1 = clamp(cfg.k1 + (id === 'lp' ? 0.03 : -0.03), 0, 0.7); store.set('k1', cfg.k1); applyLensUniforms(); return; }
    if (id === 'sp' || id === 'sm') { cfg.sep = clamp(cfg.sep + (id === 'sp' ? -0.01 : 0.01), -0.15, 0.15); store.set('sep', cfg.sep); applyLensUniforms(); return; }
    if (id === 'center') { recenter(); flash('Menú centrado'); return; }
    if (id === 'rev') { palmFlip = !palmFlip; store.set('rev', palmFlip ? 1 : 0); return; }
    if (id === 'hsw') { handSwap = !handSwap; store.set('hs', handSwap ? 1 : 0); return; }
    if (id === 'snd') { soundOn = !soundOn; store.set('snd', soundOn ? 1 : 0); }
  },
});
let modIn = null;


// ---------------- Navegador interno (Chromium en una pantalla virtual; la imagen llega como cuadros)
const webLog = []; window.__webLog = webLog;
function nativeCall(name, ...a) {
  if (NATIVE) { try { window.VH[name](...a); } catch (e) { /* sin esa funcion */ } }
  else webLog.push([name, ...a]);
}
function webApp(title, url) { const w = wins.web; w.title = title; w.url = url; return w; }
const WEBR = { x: 60, y: 120, w: 1280, h: 720 };
function winXY(w, ndcX, ndcY) {
  ray.setFromCamera({ x: ndcX, y: ndcY }, centerCam);
  const h = ray.intersectObject(w.mesh, false)[0]; if (!h) return null;
  return { x: h.uv.x * w.cv.width, y: (1 - h.uv.y) * w.cv.height };
}
let lastXY = { x: WEBR.x + WEBR.w / 2, y: WEBR.y + WEBR.h / 2 };
function webSend(action, w) {
  const p = winXY(w, cur.x, cur.y); if (p) lastXY = p;
  nativeCall('webTouch', action, clamp((lastXY.x - WEBR.x) / WEBR.w, 0, 1), clamp((lastXY.y - WEBR.y) / WEBR.h, 0, 1));
}
function applyFrame(w, buf, fw, fh) {
  if (!w.ftex || w.ftex.image.width !== fw || w.ftex.image.height !== fh) {
    const t = new THREE.DataTexture(buf, fw, fh, THREE.RGBAFormat);
    t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.wrapT = THREE.RepeatWrapping; t.repeat.y = -1; t.offset.y = 1;
    w.ftex = t; w.content.material.map = t; w.content.material.color.set(0xffffff); w.content.material.needsUpdate = true;
  } else w.ftex.image.data = buf;
  w.ftex.needsUpdate = true;
}
async function webPump(w, tok) {
  let errT = 0;
  while (w.open && w.pumpTok === tok) {
    try {
      const r = await fetch('/webframe?after=' + w.seq + '&t=' + Date.now(), { cache: 'no-store' });
      if (r.status === 200) {
        const fw = +r.headers.get('X-W'), fh = +r.headers.get('X-H'), sq = +r.headers.get('X-Seq');
        const buf = new Uint8Array(await r.arrayBuffer());
        if (buf.length === fw * fh * 4) { applyFrame(w, buf, fw, fh); w.seq = sq; }
      } else {
        await new Promise((res) => setTimeout(res, 30));
        if (NATIVE && performance.now() - errT > 1500) { errT = performance.now(); try { const e = window.VH.webError(); if (e) flash('Web: ' + String(e).slice(0, 70), 4000); } catch (e) { /* nada */ } }
      }
    } catch (e) { await new Promise((res) => setTimeout(res, 250)); }
  }
}
{
  const w = createWindow({
    id: 'web', cw: 1400, ch: 1000, worldW: 2.6, y: 0.03, title: '', url: '', seq: 0, pumpTok: 0,
    onOpen(w) {
      w.seq = 0; w.pumpTok++;
      if (w.ftex) { w.content.material.map = null; w.content.material.color.set(0x111111); w.content.material.needsUpdate = true; w.ftex.dispose(); w.ftex = null; }
      nativeCall('webStart', w.url);
      webPump(w, w.pumpTok);
    },
    onClose(w) { w.pumpTok++; nativeCall('webStop'); },
    draw(w) {
      const c = w.ctx, cw = w.cv.width;
      c.fillStyle = '#fff'; c.font = '700 48px ' + FONT; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(w.title, 70, 70);
      btn(w, 'back', cw - 460, 34, 180, 72, 'rgba(255,255,255,0.20)', '#fff', 'Atrás', 32, { weight: 600 });
      btn(w, 'reload', cw - 260, 34, 200, 72, 'rgba(255,255,255,0.20)', '#fff', 'Recargar', 32, { weight: 600 });
      c.fillStyle = '#000'; rr(c, WEBR.x - 4, WEBR.y - 4, WEBR.w + 8, WEBR.h + 8, 22); c.fill();
      w.regions.push({ id: 'web', x: WEBR.x, y: WEBR.y, w: WEBR.w, h: WEBR.h });
    },
    onRegion(id) { if (id === 'back') nativeCall('webCmd', 'back'); else if (id === 'reload') nativeCall('webCmd', 'reload'); },
  });
  const cm = new THREE.Mesh(new THREE.PlaneGeometry(WEBR.w / w.cv.width * w.worldW, WEBR.h / w.cv.height * w.worldH),
    new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
  cm.position.set(((WEBR.x + WEBR.w / 2) / w.cv.width - 0.5) * w.worldW, (0.5 - (WEBR.y + WEBR.h / 2) / w.cv.height) * w.worldH, 0.004);
  cm.renderOrder = 6; w.mesh.add(cm); w.content = cm; w.web = true;
}

// ------------------------------------------------------------------ superposicion (cursor y mensajes)
const cursorMat = new THREE.ShaderMaterial({
  uniforms: { uPinch: { value: 0 }, uPress: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `varying vec2 vUv; uniform float uPinch, uPress;
    void main(){
      vec2 p = vUv * 2.0 - 1.0; float r = length(p);
      float R = mix(0.82, 0.42, uPinch);
      float ring = smoothstep(0.075, 0.0, abs(r - R) - 0.045);
      float fill = uPress * smoothstep(R, R - 0.06, r) * 0.55;
      float shadow = smoothstep(0.13, 0.0, abs(r - R) - 0.07) * 0.35;
      float a = max(ring * 0.95, fill);
      vec3 col = mix(vec3(0.0), vec3(1.0), step(0.01, a));
      gl_FragColor = vec4(col, max(a, shadow * (1.0 - a)));
    }`,
  transparent: true, depthTest: false, depthWrite: false,
});
const cursorMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cursorMat);
cursorMesh.scale.setScalar(0.2); cursorMesh.visible = false; cursorMesh.renderOrder = 10;
overlayScene.add(cursorMesh);

const hudCv = document.createElement('canvas'); hudCv.width = 640; hudCv.height = 80;
const hudTex = tex(hudCv);
const hudMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.1625), new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, depthTest: false, depthWrite: false }));
hudMesh.position.set(0, -0.84, 0); hudMesh.visible = false; hudMesh.renderOrder = 9;
overlayScene.add(hudMesh);
let hudShown = '';
function setHud(text) {
  if (text === hudShown) return;
  hudShown = text;
  hudMesh.visible = !!text;
  if (!text) return;
  const c = hudCv.getContext('2d');
  c.clearRect(0, 0, 640, 80);
  rr(c, 4, 6, 632, 68, 34); c.fillStyle = 'rgba(30,32,38,0.72)'; c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.3)'; c.lineWidth = 2; c.stroke();
  c.font = '600 30px system-ui, Roboto, "Segoe UI", sans-serif'; c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, 320, 41);
  hudTex.needsUpdate = true;
}

// ------------------------------------------------------------------ fondos 3D (la app Fondos no abre ventana: cambia el fondo)
let handSwap = store.get('hs', 0) === 1;
const hands3d = { ready: false, loading: false, list: [], group: new THREE.Group() };
scene.add(hands3d.group);
async function loadHands3d() {
  if (hands3d.ready || hands3d.loading) return;
  hands3d.loading = true;
  try {
    for (let k = 0; k < 2; k++) {
      const h = await createHand3D('hand3d/right.glb');
      const wrap = new THREE.Group(); wrap.add(h.root); wrap.visible = false; hands3d.group.add(wrap);
      hands3d.list.push({ h, wrap });
    }
    hands3d.ready = true;
  } catch (e) { handsErr = 'Mano 3D: ' + String(e && e.message || e).slice(0, 40); }
}
function cycleEnv() {
  envIdx = envIdx + 1 >= envs.count ? -1 : envIdx + 1;
  envs.show(envIdx); bg.visible = envIdx < 0;
  if (envIdx >= 0) loadHands3d();
  flash('Fondo: ' + envs.name(envIdx));
}
const _pc = [], _p3 = new THREE.Vector3();
for (let i = 0; i < 21; i++) _pc.push(new THREE.Vector3());
const euro3 = [0, 1].map(() => Array.from({ length: 21 }, () => [{}, {}, {}]));
let h3Last = 0;
function updateHands3d(now) {
  if (!hands3d.ready) { if (hand.ever && !hands3d.loading) loadHands3d(); hands3d.group.visible = false; return; }
  const dt3 = Math.min(0.1, (now - h3Last) / 1000); h3Last = now;
  hands3d.group.visible = true;
  hands3d.group.position.copy(centerCam.position); hands3d.group.quaternion.copy(headQ);
  const live = hand.SS && now - hand.t < 350;
  const inEnv = envIdx >= 0, D = inEnv ? 0.45 : 1.5, tn = Math.tan(FOV * Math.PI / 360), cs = coverScale();
  const kz = 2 * tn * eyeAsp * D / Math.max(0.3, cs.sx);
  hands3d.list.forEach((o, k) => {
    const S = live ? hand.SS[k] : null;
    if (!S) { o.wrap.visible = false; o.was = false; return; }
    const fresh = !o.was; o.was = true; o.wrap.visible = true;
    o.h.setMode(!inEnv, 0.18 + handA * 0.6);
    const lab = hand.labs && hand.labs[k];
    const right = lab ? ((lab === 'Left') !== handSwap) : true;
    for (let i = 0; i < 21; i++) {
      const f3 = euro3[k][i], q0 = S[i];
      const q = { x: oneEuro(f3[0], q0.x, now, 1.6, 10), y: oneEuro(f3[1], q0.y, now, 1.6, 10), z: oneEuro(f3[2], q0.z || 0, now, 0.5, 4) };   // la profundidad es la mas ruidosa: se suaviza mas
      const n = handToNdc(q.x, q.y), dd = Math.max(0.15, D + (q.z || 0) * kz * 0.7);
      _pc[i].set(n.x * tn * eyeAsp * dd * (right ? 1 : -1), n.y * tn * dd, -dd);
    }
    o.wrap.scale.x = right ? 1 : -1;
    o.h.pose(_pc, dt3, fresh);
  });
}

// ------------------------------------------------------------------ botones en la palma izquierda (modo 2 manos)
// Con la palma izquierda abierta hacia la camara salen dos botones. Se aprietan tocandolos con el dedo indice de la otra mano.
let menuHidden = false;
const palmUI = { vis: false, rects: {}, prog: { hide: 0, center: 0 }, lock: false, texCache: {}, meshes: {} };
palmUI.toImg = (id) => { const r = palmUI.rects[id], cs = coverScale(); return { x: 0.5 + ((r[0] + r[2]) / 2 / eyeAsp) * cs.sx / 2, y: 0.5 - ((r[1] + r[3]) / 2) * cs.sy / 2 }; };
function palmTex(label, active) {
  const k = label + (active ? '1' : '0');
  if (palmUI.texCache[k]) return palmUI.texCache[k];
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 120; const c = cv.getContext('2d');
  rr(c, 6, 6, 308, 108, 54); c.fillStyle = active ? 'rgba(10,132,255,0.92)' : 'rgba(24,26,34,0.72)'; c.fill();
  c.lineWidth = 5; c.strokeStyle = 'rgba(255,255,255,0.85)'; c.stroke();
  c.fillStyle = '#fff'; c.font = '700 46px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, 160, 62);
  return (palmUI.texCache[k] = tex(cv));
}
for (const id of ['hide', 'center']) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.375), new THREE.MeshBasicMaterial({ map: palmTex(id === 'hide' ? 'Ocultar menú' : 'Recentrar', false), transparent: true, depthTest: false, depthWrite: false }));
  m.visible = false; m.renderOrder = 9; overlayScene.add(m); palmUI.meshes[id] = m;
}
function isLeftHand(h) { const right = h.lab ? ((h.lab === 'Left') !== handSwap) : true; return !right; }
function updatePalmUI(dt, now) {
  const hs = hand.hs, live = handMode === 2 && hs && now - hand.t < 350;
  const lp = live ? hs.find((h) => h.palm && h.open && isLeftHand(h)) : null;
  palmUI.vis = !!lp;
  for (const id of ['hide', 'center']) palmUI.meshes[id].visible = !!lp;
  if (!lp) { palmUI.prog.hide = palmUI.prog.center = 0; palmUI.lock = false; return; }
  const cs = coverScale(), n = handToNdc(lp.px, lp.py);
  const Lh = Math.max(0.3, lp.sz * 2 / cs.sy), bw = 0.95 * Lh, bh = bw * 0.375;
  const cx = n.x * eyeAsp, cy = n.y;
  const defs = { hide: [cx, cy + bh * 0.62], center: [cx, cy - bh * 0.62] };
  const other = hs.find((h) => h !== lp);
  let insideAny = false;
  for (const id of ['hide', 'center']) {
    const [bx, by] = defs[id], m = palmUI.meshes[id];
    palmUI.rects[id] = [bx - bw / 2, by - bh / 2, bx + bw / 2, by + bh / 2];
    let inside = false;
    if (other) { const t = handToNdc(other.tx, other.ty), ox = t.x * eyeAsp, oy = t.y, mg = bh * 0.15; inside = ox > bx - bw / 2 - mg && ox < bx + bw / 2 + mg && oy > by - bh / 2 - mg && oy < by + bh / 2 + mg; }
    if (inside) insideAny = true;
    if (inside && !palmUI.lock) palmUI.prog[id] = Math.min(1, palmUI.prog[id] + dt / 0.28); else palmUI.prog[id] = Math.max(0, palmUI.prog[id] - dt / 0.15);
    const lbl = id === 'hide' ? (menuHidden ? 'Mostrar menú' : 'Ocultar menú') : 'Recentrar';
    m.material.map = palmTex(lbl, palmUI.prog[id] > 0.05); m.material.needsUpdate = false;
    m.position.set(bx, by, 0); m.scale.set(bw, bw, 1);
    const pulse = 1 + 0.12 * palmUI.prog[id]; m.scale.set(bw * pulse, bw * pulse, 1);
  }
  if (!insideAny) palmUI.lock = false;   // hay que sacar el dedo del boton antes de poder apretar otro
  for (const id of ['hide', 'center']) {
    if (palmUI.prog[id] >= 1 && !palmUI.lock) {
      palmUI.lock = true; palmUI.prog[id] = 0;
      if (id === 'hide') { menuHidden = !menuHidden; root.visible = !menuHidden; flash(menuHidden ? 'Menú oculto' : 'Menú visible'); }
      else { if (menuHidden) { menuHidden = false; root.visible = true; } recenter(); flash('Menú centrado'); }
    }
  }
}

// ------------------------------------------------------------------ mano gris (como en Quest)
let handCv = document.createElement('canvas');
let handTex = null;
const handMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: handA, depthTest: false, depthWrite: false });
const handMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), handMat);
handMesh.visible = false; handMesh.renderOrder = 8;
overlayScene.add(handMesh);
let handDrawn = false;
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16], [17, 18], [18, 19], [19, 20], [0, 5], [5, 9], [9, 13], [13, 17], [0, 17]];
const PALM = [0, 1, 5, 9, 13, 17];
function boneW(a, b, size) {
  if (a <= 4 && b <= 4 && a !== 0) return size * 0.21;       // pulgar
  if (a === 0 || b === 0 || (a % 4 === 1 && b % 4 === 1)) return size * 0.20; // palma
  const k = (a - 1) % 4;                                      // 0 base, 1, 2 punta
  return size * (0.19 - 0.015 * k);
}
function strokeShape(c, pts, size, extra) {
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const [a, b] of BONES) { c.lineWidth = boneW(a, b, size) + extra; c.beginPath(); c.moveTo(pts[a].x, pts[a].y); c.lineTo(pts[b].x, pts[b].y); c.stroke(); }
  c.beginPath(); PALM.forEach((i, k) => (k ? c.lineTo(pts[i].x, pts[i].y) : c.moveTo(pts[i].x, pts[i].y))); c.closePath();
  c.lineWidth = size * 0.16 + extra; c.stroke(); c.fill();
}
// Estilo Quest: contorno claro con velo gris por dentro, en un solo lienzo chico (3 pasadas, sin copiar lienzos)
function drawOneHand(S, lit, c) {
  const cw = handCv.width, ch = handCv.height;
  const pts = S.map((q) => { const n = handToNdc(q.x, q.y); return { x: (n.x * 0.5 + 0.5) * cw, y: (0.5 - n.y * 0.5) * ch }; });
  const size = Math.max(6, Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y));
  const t = Math.max(1.5, size * 0.035);
  c.globalCompositeOperation = 'source-over'; c.strokeStyle = c.fillStyle = 'rgba(255,255,255,0.95)'; strokeShape(c, pts, size, t * 2);
  c.globalCompositeOperation = 'destination-out'; c.strokeStyle = c.fillStyle = '#000'; strokeShape(c, pts, size, 0);
  c.globalCompositeOperation = 'source-over'; c.strokeStyle = c.fillStyle = 'rgba(70,72,80,0.28)'; strokeShape(c, pts, size, 0);
  if (lit) {
    c.fillStyle = 'rgba(255,255,255,0.9)';
    for (const i of [4, 8]) { c.beginPath(); c.arc(pts[i].x, pts[i].y, size * 0.06, 0, TAU); c.fill(); }
  }
}
function drawHand() {
  const cw = handCv.width, ch = handCv.height, c = handCv.getContext('2d');
  c.clearRect(0, 0, cw, ch);
  hand.SS.forEach((S, k) => drawOneHand(S, hand.pinch || (hand.lit && hand.lit[k]), c));
  handTex.needsUpdate = true;
  handMesh.visible = true; handDrawn = true;
}
function updateHandVisual(now) {
  updateHands3d(now);
  if (hands3d.ready) { if (handDrawn) { handMesh.visible = false; handDrawn = false; } return; }
  const live = hand.S && now - hand.t < 350;
  if (live && hand.dirty) { hand.dirty = false; drawHand(); }
  else if (!live && handDrawn) { handCv.getContext('2d').clearRect(0, 0, handCv.width, handCv.height); handTex.needsUpdate = true; handMesh.visible = false; handDrawn = false; }
}

// contador de cuadros (se ve los primeros segundos para ajustar el rendimiento)
const dbgCv = document.createElement('canvas'); dbgCv.width = 384; dbgCv.height = 48;
const dbgTex = tex(dbgCv);
const dbgMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.08), new THREE.MeshBasicMaterial({ map: dbgTex, transparent: true, depthTest: false, depthWrite: false }));
dbgMesh.position.set(0, 0.88, 0); dbgMesh.renderOrder = 9; overlayScene.add(dbgMesh);
let fpsFrames = 0, fpsT = performance.now(), renderFps = 0;
function updateDbg(now) {
  fpsFrames++;
  if (now - fpsT < 1000) return;
  renderFps = Math.round(fpsFrames * 1000 / (now - fpsT)); handFps = handCount; handCount = 0; fpsFrames = 0; fpsT = now;
  if (!MONO && now > 6000 && now - qT > 3000) {
    if (!curMod) { if (qAuto < 1) { qAuto = 1; qT = now; resize(); } }
    else if (renderFps < 30 && qAuto > 0.76) { qAuto = Math.round((qAuto - 0.05) * 100) / 100; qT = now; resize(); }
    else if (renderFps > 54 && qAuto < 1 && now - qT > 9000) { qAuto = Math.min(1, Math.round((qAuto + 0.05) * 100) / 100); qT = now; resize(); }
  }
  const c = dbgCv.getContext('2d'); c.clearRect(0, 0, 384, 48);
  if (now > 30000) { dbgMesh.visible = false; return; }
  c.font = '600 21px system-ui, Roboto, sans-serif'; c.fillStyle = 'rgba(255,255,255,0.85)'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 6;
  c.fillText(renderFps + ' fps | manos ' + handFps + '/s | ' + Math.round(trackMs) + ' ms', 192, 26);
  dbgTex.needsUpdate = true;
}

// ------------------------------------------------------------------ orientacion de la cabeza
const headQ = new THREE.Quaternion();
const basis = new THREE.Matrix4();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
let poseOk = false, dragYaw = 0, dragPitch = 0;
function readPose() {
  if (NATIVE) {
    let s = '';
    try { s = window.VH.pose(); } catch (e) { s = ''; }
    if (!s) return;
    const a = s.split(',').map(Number);
    if (a.length < 9 || !a.every(Number.isFinite)) return;
    basis.makeBasis(v1.set(a[0], a[1], a[2]), v2.set(a[3], a[4], a[5]), v3.set(a[6], a[7], a[8]));
    headQ.setFromRotationMatrix(basis);
  } else {
    headQ.setFromEuler(new THREE.Euler(dragPitch, dragYaw, 0, 'YXZ'));
  }
  if (!poseOk) { poseOk = true; recenter(); setTimeout(recenter, 1500); } // otra vez al estabilizarse el sensor
}

// ------------------------------------------------------------------ camara + manos
const hand = { t: 0, x: 0, y: 0, pinch: false, ratio: 1, ok: false, ever: false, S: null, dirty: false };
let handCount = 0, handFps = 0, trackMs = 0, trackQ = store.get('tq', 0), trackQApplied = trackQ;
// filtro One Euro: quita el temblor cuando la mano esta quieta y casi no agrega retraso cuando se mueve rapido
function oneEuro(f, x, t, minCut, beta) {
  const al = (c, dt) => { const r = 2 * Math.PI * c * dt; return r / (r + 1); };
  if (!f.t || t - f.t > 350) { f.x = x; f.dx = 0; f.t = t; return x; }
  const dt = Math.max(0.001, (t - f.t) / 1000);
  const dx = (x - f.x) / dt; f.dx += (dx - f.dx) * al(1, dt);
  const c = minCut + beta * Math.abs(f.dx);
  f.x += (x - f.x) * al(c, dt); f.t = t; return f.x;
}
const euroX = {}, euroY = {};
let handsErr = '';

function onHands(res) {
  let list = (res && res.multiHandLandmarks) || [];
  if (!list.length) return;
  let labs = ((res && res.multiHandedness) || []).map((h) => h && h.label);
  if (list.length > 2) { list = list.slice(0, 2); labs = labs.slice(0, 2); }
  if (list.length === 2 && list[0][0].x > list[1][0].x) { list = [list[1], list[0]]; labs = [labs[1], labs[0]]; }   // orden estable: izquierda a derecha de la imagen
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.5);
  const ext = (L, tip, pip) => d(L[tip], L[0]) > d(L[pip], L[0]);
  const an = list.map((L, i) => {
    const size = Math.max(1e-4, d(L[0], L[9]));
    const others = (ext(L, 12, 10) ? 1 : 0) + (ext(L, 16, 14) ? 1 : 0) + (ext(L, 20, 18) ? 1 : 0);
    const cr = (L[5].x - L[0].x) * (L[17].y - L[0].y) - (L[5].y - L[0].y) * (L[17].x - L[0].x), lab = labs[i];
    // palma hacia la camara (mano "al reves"): segun la mano marcada por MediaPipe y hacia donde gira la palma
    const palm = lab ? (((lab === 'Left') === (cr < 0)) !== palmFlip) : false;
    return { L, size, palm, raw: d(L[4], L[8]) / size, others, ok: others >= 2, cx: (L[4].x + L[8].x) / 2, cy: (L[4].y + L[8].y) / 2 };
  });
  // dos manos haciendo el gesto OK a la vez: modo "cambiar tamano" (se separan o se juntan las manos)
  const lim = (hand.duoOn ? 0.46 : 0.34) * pinchK;
  const duoNow = an.length === 2 && an.every((a) => a.raw < lim && a.ok);
  hand.duoN = duoNow ? Math.min(6, (hand.duoN || 0) + 1) : Math.max(0, (hand.duoN || 0) - 2);
  hand.duoOn = hand.duoN >= 3 && an.length === 2;
  hand.lit = an.map((a) => a.raw < 0.34 * pinchK && a.ok);
  if (hand.duoOn) {
    const va = (typeof video !== 'undefined' && video.videoWidth) ? video.videoWidth / video.videoHeight : 4 / 3;
    hand.duoDist = Math.hypot((an[0].cx - an[1].cx) * va, an[0].cy - an[1].cy);
  }
  // mano principal (la que mueve el cursor): la que estaba antes o, si hay una sola, esa
  let pi = 0;
  if (an.length === 2) {
    if (hand.duoOn) pi = 0;
    else if (hand.ever && performance.now() - hand.t < 350) pi = Math.hypot(an[0].cx - hand.x, an[0].cy - hand.y) <= Math.hypot(an[1].cx - hand.x, an[1].cy - hand.y) ? 0 : 1;
  }
  const L = an[pi].L, size = an[pi].size, raw = an[pi].raw, others = an[pi].others;
  hand.ratio = hand.ever ? hand.ratio * 0.5 + raw * 0.5 : raw;
  hand.sz = (hand.sz && performance.now() - hand.t < 350) ? hand.sz * 0.6 + size * 0.4 : size;
  hand.ok = an[pi].ok;
  const rc = an[pi].palm && raw < 0.34 * pinchK && an[pi].ok;   // pellizco con la palma hacia la camara: centrar el menu
  hand.recenN = rc ? Math.min(8, (hand.recenN || 0) + 1) : Math.max(0, (hand.recenN || 0) - 2);
  hand.recen = hand.recenN >= 3;
  // gesto de desplazar (rueda del raton): indice y medio juntos y estirados, anular y menique cerrados
  const two = ext(L, 8, 6) && ext(L, 12, 10) && !ext(L, 16, 14) && !ext(L, 20, 18) && d(L[8], L[12]) / size < 0.6;
  hand.twoN = two ? Math.min(6, (hand.twoN || 0) + 1) : Math.max(0, (hand.twoN || 0) - 2);
  const e4 = ext(L, 8, 6) + ext(L, 12, 10) + ext(L, 16, 14) + ext(L, 20, 18);
  const isOpen = e4 === 4 && d(L[4], L[17]) / size > 0.9;
  const isFist = e4 === 0 && d(L[12], L[0]) / size < 1.15 && d(L[8], L[0]) / size < 1.25;
  hand.openN = isOpen ? Math.min(6, (hand.openN || 0) + 1) : Math.max(0, (hand.openN || 0) - 2);
  hand.fistN = isFist ? Math.min(6, (hand.fistN || 0) + 1) : Math.max(0, (hand.fistN || 0) - 2);
  // modo 1 mano: puno cerrado + acercar o alejar la mano = el mismo zoom que el gesto de dos manos (no en la app Camara, que usa el puno para sacar la foto)
  if (handMode === 1 && an.length === 1) {
    hand.duoOn = hand.fistN >= (hand.duoOn ? 1 : 3);
    if (hand.duoOn) hand.duoDist = hand.sz * 3;
  } else if (handMode === 1) hand.duoOn = false;
  hand.open = hand.openN >= 2 && !hand.duoOn; hand.fist = hand.fistN >= 2 && !hand.duoOn;
  hand.scroll = hand.twoN >= 3 && !hand.duoOn;
  if (hand.scroll || hand.duoOn || hand.recenN >= 2) hand.pinch = false;
  else if (!hand.pinch && hand.ratio < 0.30 * pinchK && hand.ok) hand.pinch = true;
  else if (hand.pinch && (hand.ratio > 0.45 * pinchK || others === 0)) hand.pinch = false;
  const px = hand.x, py = hand.y, dtm = performance.now() - hand.t;
  if (hand.duoOn && an.length === 2) { hand.x = (an[0].cx + an[1].cx) / 2; hand.y = (an[0].cy + an[1].cy) / 2; }
  else if (hand.scroll) { hand.x = (L[8].x + L[12].x) / 2; hand.y = (L[8].y + L[12].y) / 2; }
  else { hand.x = an[pi].cx; hand.y = an[pi].cy; } // punto donde se juntan pulgar e indice
  if (!hand.duoOn) { const tn = performance.now(); hand.x = oneEuro(euroX, hand.x, tn, 2.5, 14); hand.y = oneEuro(euroY, hand.y, tn, 2.5, 14); }
  if (hand.ever && dtm > 0 && dtm < 300) { hand.vx = (hand.vx || 0) * 0.5 + ((hand.x - px) / dtm) * 0.5; hand.vy = (hand.vy || 0) * 0.5 + ((hand.y - py) / dtm) * 0.5; } else { hand.vx = hand.vy = 0; }
  const nowT = performance.now();
  // posturas suavizadas de cada mano (para dibujarlas)
  const fresh = !hand.SS || hand.SS.length !== an.length || nowT - hand.t > 350;
  if (fresh) hand.SS = an.map((a) => a.L.map((q) => ({ x: q.x, y: q.y, z: q.z || 0 })));
  else an.forEach((a, k) => { const S = hand.SS[k]; for (let i2 = 0; i2 < 21; i2++) { const dd = Math.hypot(a.L[i2].x - S[i2].x, a.L[i2].y - S[i2].y), kk = Math.min(0.9, 0.35 + dd * 18); S[i2].x += (a.L[i2].x - S[i2].x) * kk; S[i2].y += (a.L[i2].y - S[i2].y) * kk; S[i2].z += ((a.L[i2].z || 0) - S[i2].z) * kk; } });
  hand.S = hand.SS[Math.min(pi, hand.SS.length - 1)];
  hand.n = an.length; hand.labs = labs.slice(0, an.length);
  hand.hs = an.map((a, k) => ({ lab: labs[k], palm: a.palm, open: a.ok, tx: a.L[8].x, ty: a.L[8].y, px: (a.L[0].x + a.L[5].x + a.L[9].x + a.L[13].x + a.L[17].x) / 5, py: (a.L[0].y + a.L[5].y + a.L[9].y + a.L[13].y + a.L[17].y) / 5, x: a.cx, y: a.cy, sz: a.size, pin: a.raw < 0.34 * pinchK && a.ok, gx: a.L[8].x, gy: a.L[8].y }));
  hand.dirty = true;
  hand.t = nowT; hand.ever = true; handCount++;
}
window.__feedHand = (L, L2, lab) => onHands({ multiHandLandmarks: L2 ? [L, L2] : [L], multiHandedness: lab ? (Array.isArray(lab) ? lab.map((l) => ({ label: l })) : [{ label: lab }, { label: lab }]) : undefined }); // para pruebas

let handsStarted = false;
async function startCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false,
    });
    video.srcObject = stream;
    await video.play();
    await new Promise((res) => { if (video.videoWidth) res(); else video.addEventListener('loadedmetadata', res, { once: true }); });
    const vt = new THREE.VideoTexture(video);
    vt.minFilter = THREE.LinearFilter; vt.magFilter = THREE.LinearFilter; vt.generateMipmaps = false;
    bgMat.uniforms.tVideo.value = vt;
    bgMat.uniforms.uVidAsp.value = video.videoWidth / video.videoHeight;
    bgMat.uniforms.uHas.value = 1;
    camReady = true;
  } catch (e) {
    errorMsg = 'Sin cámara: ' + (e && e.name ? e.name : e);
    return;
  }
  if (!Q.has('nohands') && !handsStarted) { handsStarted = true; startHands(); }
}

// Seguimiento de manos de siempre (MediaPipe Hands): se manda cada imagen apenas termina la anterior, sin pausas ni imagen reducida.
// Con 1 mano busca menos (mas rapido); se pasa a 2 manos solo cuando hay una ventana o app abierta (gesto de dos manos).
async function startHands() {
  try {
    const hands = new window.Hands({ locateFile: (f) => 'lib/mediapipe/' + f });
    let want = 1;
    hands.setOptions({ maxNumHands: want, modelComplexity: trackQ, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5, selfieMode: false });
    hands.onResults(onHands);
    await hands.initialize();
    const loop = async () => {
      const need = (handMode === 2 && winState.cur && winState.cur.id !== 'inicio') ? 2 : 1;
      if (need !== want) { want = need; hands.setOptions({ maxNumHands: want }); }
      if (trackQ !== trackQApplied) { trackQApplied = trackQ; hands.setOptions({ modelComplexity: trackQ }); }
      if (ar.on ? ar.ready : (video.readyState >= 2 && video.videoWidth)) {
        try { const t0 = performance.now(); await hands.send({ image: ar.on ? arCv : video }); trackMs = trackMs ? trackMs * 0.8 + (performance.now() - t0) * 0.2 : performance.now() - t0; } catch (e) { handsErr = 'Manos: ' + String(e && e.message || e).slice(0, 50); }
      }
      setTimeout(loop, 0);
    };
    loop();
  } catch (e) {
    handsErr = 'No se pudo iniciar el seguimiento de manos';
  }
}

// ------------------------------------------------------------------ entrada de prueba con mouse (solo en PC)
const mouse = { active: false, down: false, x: 0, y: 0 };
if (!NATIVE) {
  addEventListener('mousemove', (e) => {
    mouse.active = true;
    const w = MONO ? W : W / 2;
    mouse.x = (e.clientX / w) * 2 - 1; mouse.y = -((e.clientY / H) * 2 - 1);
  });
  addEventListener('wheel', (e) => { const w = winState.cur; if (w) scrollWin(w, e.deltaY); });
  addEventListener('mousedown', () => { mouse.down = true; });
  addEventListener('mouseup', () => { mouse.down = false; });
  addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') dragYaw += 0.08; if (e.key === 'ArrowRight') dragYaw -= 0.08;
    if (e.key === 'ArrowUp') dragPitch = clamp(dragPitch + 0.06, -1.4, 1.4); if (e.key === 'ArrowDown') dragPitch = clamp(dragPitch - 0.06, -1.4, 1.4);
  });
}

// ------------------------------------------------------------------ interaccion
const cur = { x: 0, y: 0, vis: false, pinchT: 0, pressT: 0 };
const ray = new THREE.Raycaster();
let hovered = null, pressedBtn = null, prevPinch = false;
let duoWin = null, duoPrev = false, duoD0 = 1, duoS0 = 1, duoShown = 1;
let pressedReg = null, pressedWin = null, holdT = 0, holdDone = false, holdX = 0, holdY = 0, scrollPrev = null, scrollLastT = 0;

function handToNdc(x, y) {
  const { sx, sy } = coverScale();
  return { x: ((x - 0.5) / sx) * 2, y: ((0.5 - y) / sy) * 2 };
}

function hitTest(ndcX, ndcY, sticky) {
  if (menuHidden) return null;
  ray.setFromCamera({ x: ndcX, y: ndcY }, centerCam);
  const hits = ray.intersectObjects(hitMeshes, false);
  for (const h of hits) {
    const dd = Math.hypot(h.uv.x - 0.5, h.uv.y - 0.5);
    const b = h.object.userData.btn;
    if (!h.object.visible) continue;
    if (dd < 0.5 || (sticky === b && dd < 0.66)) return b;
  }
  return null;
}

function updateInteraction(dt, now) {
  let ok = false, pinch = false, tx = cur.x, ty = cur.y, closeness = 0, base = 0.35;
  if (!NATIVE && mouse.active) {
    ok = true; pinch = mouse.down; tx = mouse.x; ty = mouse.y; closeness = pinch ? 1 : 0;
  } else if (now - hand.t < 350) {
    ok = true; pinch = hand.pinch; const ah = Math.min(90, now - hand.t), pr = pinch ? 0.5 : 1; const n = handToNdc(hand.x + (hand.vx || 0) * ah * pr, hand.y + (hand.vy || 0) * ah * pr); tx = n.x; ty = n.y;   // se adelanta un poco la posicion con la velocidad: se siente mas fluido aunque la deteccion sea lenta
    closeness = clamp((0.9 - hand.ratio) / 0.6, 0, 1);
    if (hand.ratio < 0.7 || pinch) base = 0.10;           // al cerrar los dedos el cursor casi no se mueve, asi no se corre al hacer clic
  }
  const inView = ok && Math.abs(tx) < 1.08 && Math.abs(ty) < 1.08;
  if (inView) {
    if (!cur.vis) { cur.x = tx; cur.y = ty; }
    const dist = Math.hypot(tx - cur.x, ty - cur.y);
    const a = 1 - Math.pow(1 - Math.min(1, base + dist * 6), dt * 60);
    cur.x += (tx - cur.x) * a; cur.y += (ty - cur.y) * a;
  }
  cur.vis = inView;
  cur.pinchT += (closeness - cur.pinchT) * (1 - Math.exp(-dt * 20));
  cur.pressT += ((pinch ? 1 : 0) - cur.pressT) * (1 - Math.exp(-dt * 25));

  // desplazar con dos dedos (como la rueda del raton): el contenido sigue a tu mano
  const live = now - hand.t < 350;
  const scrolling = NATIVE || !mouse.active ? (live && hand.scroll) : false;
  const ww = winState.cur;
  const duo = live && hand.duoOn && (NATIVE || !mouse.active);
  if (duo) { pinch = false; if (cur.vis) cur.pinchT = 0; }
  if (duo && ww && !curMod) {
    if (!duoPrev || duoWin !== ww) { duoD0 = hand.duoDist; duoS0 = ww.us || 1; duoWin = ww; }
    const k = clamp(hand.duoDist / Math.max(1e-3, duoD0), 0.25, 4);
    const target = clamp(duoS0 * k, 0.55, 2.2);
    ww.us = (ww.us || 1) + (target - (ww.us || 1)) * (1 - Math.exp(-dt * 14));
    if (Math.abs(target - duoShown) > 0.01) { duoShown = target; }
  }
  duoPrev = duo;
  if (ww) ww.holding = scrolling;
  if (scrolling && ww && ww.web) {
    // desplazar la pagina: se imita un dedo que arrastra, sube o baja junto con tu mano
    if (hand.t !== scrollLastT) {
      const ny = handToNdc(hand.x, hand.y).y;
      if (scrollPrev !== null) {
        if (!ww.scrollTouch) { ww.scrollTouch = true; ww.sty = 0.5; nativeCall('webTouch', 0, 0.5, 0.5); }
        ww.sty -= (ny - scrollPrev) * 1.9;
        if (ww.sty < 0.12 || ww.sty > 0.88) { nativeCall('webTouch', 2, 0.5, clamp(ww.sty, 0, 1)); ww.sty = 0.5; nativeCall('webTouch', 0, 0.5, 0.5); }
        nativeCall('webTouch', 1, 0.5, ww.sty);
      }
      scrollPrev = ny; scrollLastT = hand.t;
    }
  } else if (scrolling) {
    if (hand.t !== scrollLastT) {
      const ny = handToNdc(hand.x, hand.y).y;
      if (scrollPrev !== null && ww && ww.scrollMax > 0) {
        const dpx = (ny - scrollPrev) * scrollGain(ww);
        const dtH = Math.max(0.016, (hand.t - scrollLastT) / 1000);
        scrollWin(ww, dpx);
        ww.scrollV = ww.scrollV * 0.5 + (dpx / dtH) * 0.5;
      }
      scrollPrev = ny; scrollLastT = hand.t;
    }
  } else { scrollPrev = null; }
  if (!scrolling && ww && ww.scrollTouch) { nativeCall('webTouch', 2, 0.5, ww.sty); ww.scrollTouch = false; }

  hovered = cur.vis && !scrolling ? hitTest(cur.x, cur.y, hovered) : null;
  let hr = null;
  if (ww && cur.vis && !hovered && !scrolling) hr = winHit(cur.x, cur.y);
  if (ww) { const hv = (hr && hr !== 'bg') ? hr : null; if (ww.hover !== hv) { ww.hover = hv; ww.dirty = true; } }

  const pinching = cur.vis && pinch && !scrolling;
  if (pinching && !prevPinch) {
    pressedBtn = hovered; pressedReg = (hr && hr !== 'bg') ? hr : null; pressedWin = ww;
    if (ww) { ww.press = pressedReg; ww.dirty = true; }
    holdT = 0; holdDone = false; holdX = cur.x; holdY = cur.y;
    if (ww && ww.web && pressedReg === 'web') { ww.touching = true; ww.lastMv = 0; webSend(0, ww); }
  }
  if (pinching && !prevPinch) { swipe.x0 = cur.x; swipe.p0 = pageT; swipe.act = false; swipe.vel = 0; swipe.lastX = cur.x; }
  if (pinching && !ww && !curMod && NPAGES > 1) {
    const dx = cur.x - swipe.x0;
    if (!swipe.act && Math.abs(dx) > 0.12) { swipe.act = true; pressedBtn = null; }
    if (swipe.act) { pageT = clamp(swipe.p0 - dx * 1.25, -0.2, NPAGES - 0.8); pageTarget = clamp(Math.round(pageT), 0, NPAGES - 1); swipe.vel = swipe.vel * 0.7 + ((cur.x - swipe.lastX) / Math.max(dt, 0.008)) * 0.3; }
    swipe.lastX = cur.x;
  }
  if (!pinching && swipe.act) { swipe.act = false; pageTarget = clamp(Math.round(pageT - swipe.vel * 0.12 * 1.25), 0, NPAGES - 1); }
  if (pinching && pressedWin && pressedWin.touching && now - pressedWin.lastMv > 33) { pressedWin.lastMv = now; webSend(1, pressedWin); }
  // botones de subir/bajar: un toque da un empujon, mantener apretado desliza sin parar
  const autoOn = pinching && pressedReg && (pressedReg === 'sup' || pressedReg === 'sdn') && pressedWin && pressedWin === ww && hr === pressedReg;
  if (autoOn) { ww.autoDir = pressedReg === 'sup' ? -1 : 1; ww.autoT = (ww.autoT || 0) + dt; }
  else if (pressedWin && pressedWin.autoDir) endAuto(pressedWin);
  if (!pinching && prevPinch) {
    if (duo) { /* era el inicio de cambiar tamano: no cuenta como clic */ if (pressedWin && pressedWin.touching) { nativeCall('webTouch', 3, 0.5, 0.5); pressedWin.touching = false; } }
    else if (pressedBtn && pressedBtn === hovered) { pressedBtn.bounce = 1; if (pressedBtn.onPress) pressedBtn.onPress(); }
    else if (pressedReg && pressedReg === hr && pressedWin === winState.cur) onWinRegion(pressedWin, pressedReg);
    if (pressedWin && pressedWin.touching) { webSend(2, pressedWin); pressedWin.touching = false; }
    if (pressedWin) { pressedWin.press = null; pressedWin.dirty = true; }
    pressedBtn = null; pressedReg = null; pressedWin = null; holdT = 0; holdDone = false;
  }
  // pellizco con la mano "al reves" (palma hacia la camara) durante medio segundo: trae el menu adonde estas mirando
  if (cur.vis && hand.recen) {
    holdT += dt;
    if (holdT >= 0.5 && !holdDone) { holdDone = true; recenter(); flash('Menú centrado'); }
  } else { holdT = 0; holdDone = false; }
  prevPinch = pinching;
  if (pinching && pressedWin && pressedWin === ww && ww.onDrag && pressedReg && ww.dragIds && ww.dragIds.includes(pressedReg)) { const xy = winXY(ww, cur.x, cur.y); if (xy) ww.onDrag(ww, pressedReg, xy); }
  modIn = curMod ? { pinch: pinching, x: cur.x, y: cur.y, vis: cur.vis, overUI: !!(hovered || hr), size: hand.sz || 0.2, duo, duoDist: hand.duoDist || 0,
    hands: live && hand.hs ? hand.hs.map((q) => { const n = handToNdc(q.x, q.y), m = handToNdc(q.gx, q.gy); return { x: n.x, y: n.y, pin: q.pin, gx: m.x, gy: m.y }; }) : [] } : null;

  cursorMesh.visible = cur.vis;
  cursorMesh.position.set(cur.x * eyeAsp, cur.y, 0);
  cursorMat.uniforms.uPinch.value = cur.pinchT;
  cursorMat.uniforms.uPress.value = cur.pressT;
}

const tmpV = new THREE.Vector3();
function animateButtons(dt) {
  if (!swipe.act) pageT += (pageTarget - pageT) * (1 - Math.exp(-dt * 9));
  const menuOn = !winState.cur;
  for (const d of pageDots) d.visible = menuOn && NPAGES > 1;
  pageDots.forEach((d, i) => { d.material.opacity = Math.abs(pageT - i) < 0.5 ? 0.95 : 0.4; });
  for (const b of buttons) {
    let fade = 1; b.label.scale.setScalar(tsc);
    if (b.page != null) {
      const th = (b.slotTh + (b.page - pageT) * PAGE_SPAN) * Math.PI / 180;
      b.base.set(R * Math.sin(th), b.slotY, -R * Math.cos(th)); b.fwd.copy(b.base).negate().normalize(); b.mesh.rotation.y = -th;
      fade = clamp(1 - (Math.abs(th * 180 / Math.PI) - 26) / 16, 0, 1);
      b.mesh.visible = menuOn && fade > 0.02; b.mesh.material.opacity = fade; b.label.material.opacity = fade;
    }
    b.h += ((b === hovered ? 1 : 0) - b.h) * (1 - Math.exp(-dt * 14));
    b.p += ((b === pressedBtn ? 1 : 0) - b.p) * (1 - Math.exp(-dt * 22));
    b.bounce *= Math.exp(-dt * 5);
    const s = 1 + 0.16 * b.h - 0.1 * b.p + 0.12 * b.bounce * Math.sin((1 - b.bounce) * 14);
    b.mesh.scale.setScalar(s);
    tmpV.copy(b.base).addScaledVector(b.fwd, 0.2 * b.h - 0.06 * b.p);
    b.mesh.position.copy(tmpV);
    b.halo.material.opacity = b.h * 0.9 * fade;
  }
}

const bootT = performance.now();
function updateHud(now) {
  let t = '';
  if (holdT > 0.12 && !holdDone) t = 'Centrando el menú...';
  else if (now < status.until) t = status.text;
  else if (errorMsg) t = errorMsg;
  else if (handsErr) t = handsErr;
  else if (!camReady) t = 'Iniciando cámara...';
  else if (NATIVE && now - (hand.ever ? hand.t : bootT) > 12000) t = 'Si la cámara está trabada, reiniciá la app';
  else if (!(NATIVE ? hand.ever && now - hand.t < 1500 : (mouse.active || (hand.ever && now - hand.t < 1500)))) t = 'Mostrá tu mano frente a la cámara';
  setHud(t);
}

// ------------------------------------------------------------------ bucle
const clock = new THREE.Clock();
const eyeOff = new THREE.Vector3(), tmpZero = new THREE.Vector3();
function renderEye(cam) {
  renderer.clear();
  renderer.render(scene, cam);
  renderer.render(overlayScene, overlayCam);
}
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, clock.getDelta()), now = performance.now();
  readPose();
  for (const c of [centerCam, eyeCams[0], eyeCams[1]]) c.quaternion.copy(headQ);
  if (ar.on && ar.calibrated) { const kk = 1 - Math.exp(-dt * 14); ar.sx += (ar.tx - ar.sx) * kk; ar.sy += (ar.ty - ar.sy) * kk; ar.sz += (ar.tz - ar.sz) * kk; }
  if (curMod && ar.on && ar.calibrated) eyePos.set(ar.sx, ar.sy, ar.sz); else eyePos.set(0, 0, 0);
  root.position.copy(eyePos); centerCam.position.copy(eyePos);
  centerCam.updateMatrixWorld(true);
  root.updateMatrixWorld(true);
  updateInteraction(dt, now);
  if (curMod && modIn) curMod.update(dt, now, modIn);
  animateButtons(dt);
  updateWindows(dt, now);
  envs.update(dt, now);
  updatePalmUI(dt, now);
  updateHud(now);
  updateHandVisual(now);
  updateDbg(now);

  if (MONO) {
    eyeCams[0].position.copy(eyePos); eyeCams[0].updateMatrixWorld(true);
    renderer.setRenderTarget(null); renderer.setViewport(0, 0, W, H); renderer.setScissorTest(false);
    renderEye(eyeCams[0]);
    return;
  }
  for (let i = 0; i < 2; i++) {
    eyeOff.set((i === 0 ? -1 : 1) * IPD / 2, 0, 0).applyQuaternion(headQ);
    eyeCams[i].position.copy(eyeOff).add(eyePos);
    eyeCams[i].updateMatrixWorld(true);
    renderer.setRenderTarget(rts[i]);
    renderEye(eyeCams[i]);
  }
  renderer.setRenderTarget(null);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
  renderer.clear();
  const halfW = Math.floor(W / 2);
  for (let i = 0; i < 2; i++) {
    renderer.setViewport(i * halfW, 0, halfW, H);
    renderer.render(post[i].scene, postCam);
  }
}

addEventListener('resize', resize);
resize();
startCamera();
if (!Q.has('noinicio')) openApp(wins.inicio);
frame();
window.__app = { palmUI, get menuHidden() { return menuHidden; }, cycleEnv, get envIdx() { return envIdx; }, get hands3d() { return hands3d; }, drawApp, disarmApp, gameApp, appButtons, get page() { return pageTarget; }, get pageT() { return pageT; }, get handMode() { return handMode; }, set handMode(v) { handMode = v; }, get curMod() { return curMod; }, eyePos, ar, get bgTexIsAr() { return bgMat.uniforms.tVideo.value === arTex; }, wins, winState, get rootYaw() { return root.rotation.y; }, openApp, closeApp, calc, calcPress, photos, get holdT() { return holdT; }, get holdDone() { return holdDone; }, get palmFlip() { return palmFlip; }, get scrolling() { return !!(winState.cur && winState.cur.holding); },
  regionNdc(win, id) {
    const w = wins[win], r = w.regions.find((q) => q.id === id); if (!r) return null;
    const px = ((r.x + r.w / 2) / w.cv.width - 0.5) * w.worldW, py = (0.5 - (r.y + r.h / 2) / w.cv.height) * w.worldH;
    centerCam.updateMatrixWorld(true); root.updateMatrixWorld(true); w.mesh.updateMatrixWorld(true);
    const v = w.mesh.localToWorld(new THREE.Vector3(px, py, 0)).project(centerCam); return { x: v.x, y: v.y };
  },
  cfg, recenter, buttons, centerCam, coverScale, get hovered() { return hovered && hovered.id; }, hand, cur, THREE };
