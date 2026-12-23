// 모듈 <script src>는 file://(더블클릭 실행)에서 CORS로 막히므로,
// 일반 스크립트 + 동적 import()로 three.js를 불러옵니다. (index.html의 importmap 사용)
(async () => {
'use strict';
const THREE = await import('three');
const { PointerLockControls } = await import('three/addons/controls/PointerLockControls.js');
const { mergeGeometries, mergeVertices } = await import('three/addons/utils/BufferGeometryUtils.js');

const V3 = THREE.Vector3;
const AY = new V3(0, 1, 0), AZ = new V3(0, 0, 1);

// =====================================================================
// 공통 도구: 난수, 노이즈
// =====================================================================
let seed = 20261222;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const range = (a, b) => a + rand() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function hash2(x, y) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
const hash3 = (x, y, z) => hash2(x + Math.imul(z, 1013), y - Math.imul(z, 7919));
const fade = t => t * t * (3 - 2 * t);
function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), u = fade(x - xi), v = fade(y - yi);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return l(l(l(c(0,0,0), c(1,0,0), u), l(c(0,1,0), c(1,1,0), u), v),
           l(l(c(0,0,1), c(1,0,1), u), l(c(0,1,1), c(1,1,1), u), v), w);
}
function fbm2(x, y, o = 4) { let s = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += a * noise2(x * f, y * f); n += a; a *= 0.5; f *= 2.03; } return s / n; }
function fbm3(x, y, z, o = 3) { let s = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < o; i++) { s += a * noise3(x * f, y * f, z * f); n += a; a *= 0.5; f *= 2.03; } return s / n; }

// =====================================================================
// 1단계: 기본 구조 (렌더러, 하늘, 빛, 지형)
// =====================================================================
const EYE = 1.6, PR = 0.35, BOUND = 21, REACH = 3.5;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const HORIZON = 0xcfdde6;
scene.fog = new THREE.FogExp2(HORIZON, 0.017);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 500);
const timeU = { value: 0 };

// 하늘: 위는 파랗고 지평선은 뿌연 그라데이션 + 태양
const SUN_DIR = new V3(0.55, 0.62, 0.42).normalize();
const skyMat = new THREE.ShaderMaterial({
  uniforms: { top: { value: new THREE.Color(0x3d74bd) }, horizon: { value: new THREE.Color(HORIZON) }, sunDir: { value: SUN_DIR } },
  side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: `varying vec3 vDir;
    void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
  fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vDir;
    void main(){
      vec3 d = normalize(vDir);
      float t = clamp(d.y, 0.0, 1.0);
      vec3 col = mix(horizon, top, pow(t, 0.55));
      float s = max(dot(d, sunDir), 0.0);
      col += vec3(1.0, 0.9, 0.72) * (pow(s, 900.0) * 6.0 + pow(s, 14.0) * 0.28);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat);
sky.renderOrder = -1;
scene.add(sky);
{ // 하늘을 주변광(환경맵)으로 사용
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(sky.geometry, skyMat));
  scene.environment = pmrem.fromScene(envScene, 0.04, 0.1, 1000).texture;
  scene.environmentIntensity = 0.55;
}

scene.add(new THREE.HemisphereLight(0xd6e6f5, 0x4a5530, 0.45));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.position.copy(SUN_DIR).multiplyScalar(60);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 140 });
scene.add(sun);

// ---- 지형 높이: 마을은 평평, 바깥은 언덕, 연못은 움푹 ----
const POND = { x: -5, z: -15, r: 3.2 };
const WATER_Y = -0.4;
const PATHS = [[0, 0, -10, -5.2], [0, 0, 10, -6.2], [0, 0, -11, 5.2], [0, 0, 9, 7.2], [0, 0, 11.6, -2], [0, 0, 0, 26]];
function segDist(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az;
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz), 0, 1);
  return Math.hypot(px - ax - abx * t, pz - az - abz * t);
}
function pathDist(x, z) { let d = 1e9; for (const p of PATHS) d = Math.min(d, segDist(x, z, ...p)); return d + (noise2(x * 0.6, z * 0.6) - 0.5) * 0.5; }
function height(x, z) {
  const r = Math.hypot(x, z);
  let h = (fbm2(x * 0.07 + 50, z * 0.07 + 50, 3) - 0.5) * 0.7 * smoothstep(4, 9, r);
  h += smoothstep(17, 46, r) * (fbm2(x * 0.028 + 7, z * 0.028 - 3, 5) * 18 - 3);
  const pd = Math.hypot(x - POND.x, z - POND.z);
  h -= (1 - smoothstep(POND.r * 0.3, POND.r + 1.6, pd)) * 1.4;
  return h;
}

// =====================================================================
// 텍스처 (코드로 그린 그림)
// =====================================================================
function canvasTex(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

const groundTex = canvasTex(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#e6e6e6'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { const v = 165 + rand() * 90; ctx.fillStyle = rgb(v, v, v); ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 3); }
  ctx.lineWidth = 1;
  for (let i = 0; i < 1800; i++) {
    const v = 140 + rand() * 90, x = rand() * w, y = rand() * h, a = rand() * 6.28, l = 3 + rand() * 6;
    ctx.strokeStyle = rgb(v, v, v, 0.7); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
}, 72, 72);

const barkTex = canvasTex(128, 256, (ctx, w, h) => {
  ctx.fillStyle = '#5a4532'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 520; i++) {
    ctx.fillStyle = rand() < 0.55 ? rgb(28, 19, 12, 0.3 + rand() * 0.45) : rgb(140, 116, 92, 0.15 + rand() * 0.3);
    const x = rand() * w, y = rand() * h, ww = 1 + rand() * 3, hh = 12 + rand() * 50;
    ctx.fillRect(x, y, ww, hh); ctx.fillRect(x, y - h, ww, hh);
  }
}, 2, 3);

const birchTex = canvasTex(128, 256, (ctx, w, h) => {
  ctx.fillStyle = '#e8e5dc'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 300; i++) { ctx.fillStyle = rgb(170, 165, 155, 0.35); ctx.fillRect(rand() * w, rand() * h, 4 + rand() * 12, 1); }
  for (let i = 0; i < 70; i++) { ctx.fillStyle = rgb(25, 22, 20, 0.55 + rand() * 0.45); ctx.fillRect(rand() * w, rand() * h, 6 + rand() * 30, 2 + rand() * 4); }
}, 1, 2);

const leafTex = canvasTex(256, 256, (ctx, w, h) => {
  for (let i = 0; i < 75; i++) {
    const a = rand() * 6.28, d = Math.sqrt(rand()) * 95;
    const x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d, l = 11 + rand() * 12;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rand() * 6.28);
    ctx.fillStyle = `hsl(${88 + rand() * 32},${42 + rand() * 22}%,${22 + rand() * 22}%)`;
    ctx.beginPath(); ctx.ellipse(0, 0, l, l * 0.45, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.moveTo(-l, 0); ctx.lineTo(l, 0); ctx.stroke();
    ctx.restore();
  }
});

const needleTex = canvasTex(256, 256, (ctx, w, h) => {
  ctx.lineCap = 'round';
  for (let s = 0; s < 7; s++) {
    let x = w / 2 + range(-60, 60), y = h / 2 + range(-60, 60);
    const a = rand() * 6.28, len = 70 + rand() * 60, dx = Math.cos(a), dy = Math.sin(a);
    x -= dx * len / 2; y -= dy * len / 2;
    ctx.strokeStyle = 'rgb(55,40,25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx * len, y + dy * len); ctx.stroke();
    ctx.lineWidth = 1.6;
    for (let t = 0; t < len; t += 3) {
      const px = x + dx * t, py = y + dy * t, nl = 9 + rand() * 7 * (1 - t / len * 0.5);
      for (const side of [-1, 1]) {
        const na = a + side * (0.9 + rand() * 0.3);
        ctx.strokeStyle = `hsl(${135 + rand() * 25},${32 + rand() * 20}%,${15 + rand() * 16}%)`;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl); ctx.stroke();
      }
    }
  }
});

const stoneTex = canvasTex(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#3a3733'; ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 32) {
    let x = -rand() * 30;
    while (x < w) {
      const rw = 28 + rand() * 34, v = 95 + rand() * 75;
      ctx.fillStyle = rgb(v, v * 0.97, v * 0.91);
      for (const ox of [0, -w, w]) { ctx.beginPath(); ctx.roundRect(x + ox + 2, y + 2, rw - 4, 28, 7); ctx.fill(); }
      x += rw;
    }
  }
  for (let i = 0; i < 3000; i++) { const v = rand() * 255; ctx.fillStyle = rgb(v, v, v, 0.12); ctx.fillRect(rand() * w, rand() * h, 2, 2); }
}, 2, 1);

const plankTex = canvasTex(256, 256, (ctx, w, h) => {
  for (let x = 0; x < w; x += 32) {
    const v = 0.85 + rand() * 0.3;
    ctx.fillStyle = rgb(150 * v, 112 * v, 75 * v); ctx.fillRect(x, 0, 32, h);
    for (let k = 0; k < 12; k++) {
      ctx.strokeStyle = rgb(60, 40, 25, 0.12 + rand() * 0.25);
      const gx = x + 3 + rand() * 26, ph = rand() * 6;
      ctx.beginPath(); ctx.moveTo(gx, 0);
      for (let y = 0; y <= h; y += 16) ctx.lineTo(gx + Math.sin(y * 0.05 + ph) * 1.5, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(25,16,10,0.85)'; ctx.fillRect(x, 0, 2, h);
  }
});

const shingleTex = canvasTex(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#2a2826'; ctx.fillRect(0, 0, w, h);
  for (let r = 0; r < h / 32; r++) {
    const off = (r % 2) * 16;
    for (let x = -32; x < w + 32; x += 32) {
      const v = 125 + rand() * 75;
      ctx.fillStyle = rgb(v, v, v); ctx.fillRect(x + off + 1, r * 32 + 1, 30, 30);
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x + off + 1, r * 32 + 25, 30, 6);
    }
  }
}, 3, 2);

const plasterTex = canvasTex(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#ece6d8'; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 7000; i++) { const v = 195 + rand() * 60; ctx.fillStyle = rgb(v, v * 0.98, v * 0.93, 0.35); ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 3); }
  for (let i = 0; i < 25; i++) { ctx.fillStyle = rgb(120, 110, 90, 0.05); ctx.beginPath(); ctx.arc(rand() * w, rand() * h, 10 + rand() * 30, 0, 6.28); ctx.fill(); }
}, 2, 1);

const soilTex = canvasTex(256, 256, (ctx, w, h) => {
  for (let y = 0; y < h; y++) {
    const s = 0.5 + 0.5 * Math.sin(y / h * Math.PI * 2 * 7);
    const v = 55 + s * 50; ctx.fillStyle = rgb(v * 1.1, v * 0.8, v * 0.55); ctx.fillRect(0, y, w, 1);
  }
  for (let i = 0; i < 4000; i++) { const v = rand() * 120; ctx.fillStyle = rgb(v, v * 0.8, v * 0.6, 0.4); ctx.fillRect(rand() * w, rand() * h, 2, 2); }
});

const ringTex = canvasTex(128, 128, (ctx, w, h) => {
  ctx.fillStyle = '#c9a274'; ctx.fillRect(0, 0, w, h);
  for (let r = 4; r < 64; r += 3 + rand() * 3) { ctx.strokeStyle = rgb(120, 85, 50, 0.5); ctx.lineWidth = 1 + rand(); ctx.beginPath(); ctx.arc(64, 64, r, 0, 6.28); ctx.stroke(); }
  ctx.strokeStyle = '#4a3626'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(64, 64, 61, 0, 6.28); ctx.stroke();
});

function waterNormalTex() {
  const N = 256, hgt = new Float32Array(N * N);
  const waves = Array.from({ length: 10 }, () => [Math.round(range(-7, 7)), Math.round(range(-7, 7)), rand() * 6.28, range(0.3, 1)]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0; for (const [kx, ky, ph, a] of waves) s += Math.sin(2 * Math.PI * (kx * x + ky * y) / N + ph) * a;
    hgt[y * N + x] = s;
  }
  const c = document.createElement('canvas'); c.width = c.height = N;
  const ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = hgt[y * N + (x + 1) % N] - hgt[y * N + (x + N - 1) % N];
    const dy = hgt[((y + 1) % N) * N + x] - hgt[((y + N - 1) % N) * N + x];
    const n = new V3(-dx * 0.6, -dy * 0.6, 1).normalize(), i = (y * N + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  return t;
}

// =====================================================================
// 재질
// =====================================================================
const M = o => new THREE.MeshStandardMaterial(o);
function addSway(mat, amp) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float sw = sin(uTime * 1.4 + position.x * 0.45 + position.z * 0.35) + 0.5 * sin(uTime * 2.3 + position.y * 1.7);
      transformed.x += sw * ${amp.toFixed(3)}; transformed.z += sw * ${(amp * 0.7).toFixed(3)};`);
  };
  return mat;
}
const barkMat = M({ map: barkTex, bumpMap: barkTex, bumpScale: 1.5, roughness: 0.95 });
const birchMat = M({ map: birchTex, roughness: 0.85 });
const deadMat = M({ map: barkTex, color: 0xb5ad9f, roughness: 1 });
const leafMat = addSway(M({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, roughness: 0.75 }), 0.04);
const needleMat = addSway(M({ map: needleTex, alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true, roughness: 0.85 }), 0.025);
const coreMat = M({ vertexColors: true, roughness: 0.9 });
const vcMat = M({ vertexColors: true, roughness: 0.85 });
const stoneMat = M({ map: stoneTex, bumpMap: stoneTex, bumpScale: 1.5, roughness: 0.95 });
const timberMat = M({ map: plankTex, color: 0x6b4c35, roughness: 0.9 });
const woodMat = M({ map: plankTex, color: 0xb89a7a, roughness: 0.9 });
const ringMat = M({ map: ringTex, roughness: 0.9 });
const glassMat = M({ color: 0x1f2d36, roughness: 0.05, metalness: 0.6 });
const metalMat = M({ color: 0x3a3a3a, roughness: 0.5, metalness: 0.8 });
const gableTex = plankTex.clone(); gableTex.repeat.set(0.45, 0.45);
const matCache = {};
const mat = c => matCache[c] ??= M({ color: c, roughness: 0.85 });

// 충돌 / 상호작용 데이터
const circles = [], boxes = [], interactables = [];

function colorize(geo, c, jit = 0) {
  c = c instanceof THREE.Color ? c : new THREE.Color(c);
  const n = geo.attributes.position.count, a = new Float32Array(n * 3), k = 1 + (rand() - 0.5) * jit;
  for (let i = 0; i < n; i++) { a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
function addMesh(geo, material, { cast = true, receive = true, parent = scene } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.castShadow = cast; m.receiveShadow = receive; parent.add(m);
  return m;
}
function mesh(geo, material, x, y, z, parent = scene) {
  const m = addMesh(geo, typeof material === 'number' ? mat(material) : material, { parent });
  m.position.set(x, y, z);
  return m;
}

// ---- 지형 메시 ----
{
  const TS = 180, TN = 240;
  const g = new THREE.PlaneGeometry(TS, TS, TN, TN); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const nrm = g.attributes.normal, col = new Float32Array(p.count * 3), tmp = new THREE.Color();
  const C = h => new THREE.Color(h);
  const cG1 = C(0x4f7a2a), cG2 = C(0x7d9b3c), cDry = C(0x9c9552), cForest = C(0x3b4724), cDirt = C(0x8a6d48),
        cMud = C(0x4b4030), cRock = C(0x6d6a62), cField = C(0x6a4a30);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    tmp.copy(cG1).lerp(cG2, fbm2(x * 0.15, z * 0.15, 3));
    tmp.lerp(cDry, smoothstep(0.55, 0.72, fbm2(x * 0.04 + 20, z * 0.04, 3)) * 0.6);
    tmp.lerp(cForest, smoothstep(20, 30, r) * 0.7);
    const pn = (noise2(x * 0.6, z * 0.6) - 0.5);
    tmp.lerp(cDirt, Math.max(1 - smoothstep(0.55, 1.25, pathDist(x, z)), 1 - smoothstep(4.6, 5.8, r + pn)));
    tmp.lerp(cMud, 1 - smoothstep(POND.r - 0.5, POND.r + 1.2, Math.hypot(x - POND.x, z - POND.z)));
    if (x > 11.7 && x < 17.3 && z > -5.3 && z < 1.3) tmp.lerp(cField, 0.8);
    tmp.lerp(cRock, smoothstep(0.86, 0.72, nrm.getY(i)));
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  addMesh(g, M({ map: groundTex, vertexColors: true, roughness: 1 }), { cast: false });
}

// =====================================================================
// 2단계: 소품
// =====================================================================

// ---- 집 (돌 기초 + 회벽 + 나무 기둥 + 박공지붕) ----
function house(x, z, rot, wallTint, roofTint, shutterTint) {
  const W = 5, D = 5, H = 3.2;
  const y0 = Math.max(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => height(x + a * 2.7, z + b * 2.7)));
  const g = new THREE.Group(); g.position.set(x, y0, z); g.rotation.y = rot; scene.add(g);
  const add = (geo, m, px, py, pz, rx = 0, ry = 0, rz = 0) => {
    const o = addMesh(geo, m, { parent: g }); o.position.set(px, py, pz); o.rotation.set(rx, ry, rz); return o;
  };
  const wallMat = M({ map: plasterTex, color: wallTint, roughness: 0.95 });
  const roofMat = M({ map: shingleTex, bumpMap: shingleTex, bumpScale: 1, color: roofTint, roughness: 0.9 });
  const shutterMat = M({ map: plankTex, color: shutterTint, roughness: 0.85 });
  const base = 0.3, top = base + H;

  add(new THREE.BoxGeometry(W + 0.4, 1.6, D + 0.4), stoneMat, 0, -0.5, 0);
  add(new THREE.BoxGeometry(W, H, D), wallMat, 0, base + H / 2, 0);
  // 나무 기둥과 보
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(0.24, H, 0.24), timberMat, sx * W / 2, base + H / 2, sz * D / 2);
  for (const s of [-1, 1]) {
    for (const yy of [top - 0.11, base + 0.1]) {
      add(new THREE.BoxGeometry(W, 0.2, 0.14), timberMat, 0, yy, s * (D / 2 + 0.04));
      add(new THREE.BoxGeometry(0.14, 0.2, D), timberMat, s * (W / 2 + 0.04), yy, 0);
    }
    add(new THREE.BoxGeometry(0.14, 1.2, 0.14), timberMat, s * (W / 2 + 0.04), base + 0.8, -1.6).rotation.x = 0.7;
  }
  // 박공지붕
  const a = 0.62, run = D / 2 + 0.45, rise = run * Math.tan(a), L = run / Math.cos(a) + 0.1, drop = 0.45 * Math.tan(a);
  for (const s of [1, -1]) add(new THREE.BoxGeometry(W + 0.9, 0.16, L), roofMat, 0, top - drop + rise / 2 + 0.08, s * run / 2, s * a);
  add(new THREE.BoxGeometry(W + 0.95, 0.2, 0.32), timberMat, 0, top - drop + rise + 0.1, 0);
  const tri = new THREE.Shape([new THREE.Vector2(-D / 2, 0), new THREE.Vector2(D / 2, 0), new THREE.Vector2(0, rise - drop)]);
  const gable = new THREE.ExtrudeGeometry(tri, { depth: W - 0.02, bevelEnabled: false });
  gable.rotateY(Math.PI / 2); gable.translate(-(W - 0.02) / 2, top, 0);
  add(gable, M({ map: gableTex, color: 0x9a7a5a, roughness: 0.9 }), 0, 0, 0);
  // 굴뚝
  add(new THREE.BoxGeometry(0.75, 3.0, 0.75), stoneMat, 1.4, top + 0.8, -1.0);
  add(new THREE.BoxGeometry(0.9, 0.15, 0.9), stoneMat, 1.4, top + 2.35, -1.0);
  // 문
  add(new THREE.BoxGeometry(1.35, 2.3, 0.1), timberMat, 0, base + 1.12, D / 2 + 0.03);
  add(new THREE.BoxGeometry(1.05, 2.05, 0.08), shutterMat, 0, base + 1.02, D / 2 + 0.08);
  add(new THREE.SphereGeometry(0.05, 8, 6), metalMat, 0.36, base + 1.0, D / 2 + 0.15);
  add(new THREE.BoxGeometry(1.7, 0.5, 0.8), stoneMat, 0, base - 0.2, D / 2 + 0.5);
  // 창문
  function windowAt(px, py, pz, ry) {
    const w = new THREE.Group(); w.position.set(px, py, pz); w.rotation.y = ry; g.add(w);
    const wa = (geo, m, a, b, c) => { const o = addMesh(geo, m, { parent: w }); o.position.set(a, b, c); };
    wa(new THREE.BoxGeometry(1.1, 1.1, 0.12), timberMat, 0, 0, 0);
    wa(new THREE.BoxGeometry(0.86, 0.86, 0.06), glassMat, 0, 0, 0.04);
    wa(new THREE.BoxGeometry(0.06, 0.86, 0.04), timberMat, 0, 0, 0.08);
    wa(new THREE.BoxGeometry(0.86, 0.06, 0.04), timberMat, 0, 0, 0.08);
    wa(new THREE.BoxGeometry(0.42, 1.08, 0.05), shutterMat, -0.8, 0, 0.05);
    wa(new THREE.BoxGeometry(0.42, 1.08, 0.05), shutterMat, 0.8, 0, 0.05);
    wa(new THREE.BoxGeometry(1.3, 0.08, 0.26), timberMat, 0, -0.58, 0.1);
  }
  windowAt(-1.65, base + 1.7, D / 2 + 0.02, 0);
  windowAt(1.65, base + 1.7, D / 2 + 0.02, 0);
  windowAt(W / 2 + 0.02, base + 1.7, 0.6, Math.PI / 2);
  windowAt(-W / 2 - 0.02, base + 1.7, 0.6, -Math.PI / 2);
  windowAt(0, base + 1.7, -D / 2 - 0.02, Math.PI);
  boxes.push({ minX: x - W / 2 - 0.25, maxX: x + W / 2 + 0.25, minZ: z - D / 2 - 0.25, maxZ: z + D / 2 + 0.25 });
}
house(-10, -8, 0, 0xf1e6cf, 0x9a5038, 0x3e6b52);
house(10, -9, 0, 0xe6dccb, 0x5d6872, 0x7a2f2f);
house(-11, 8, Math.PI, 0xf3ead8, 0x6b4a32, 0x2f4f7a);
house(9, 10, Math.PI, 0xe9dcc0, 0x5f6c45, 0x6b5a2f);

// ---- 우물 ----
{
  const g = new THREE.Group(); g.position.y = height(0, 0); scene.add(g);
  const st = stoneTex.clone(); st.repeat.set(4, 1);
  mesh(new THREE.CylinderGeometry(1.2, 1.3, 1, 24), M({ map: st, bumpMap: st, bumpScale: 1.5, roughness: 0.95 }), 0, 0.45, 0, g);
  mesh(new THREE.TorusGeometry(1.15, 0.12, 8, 24), stoneMat, 0, 0.95, 0, g).rotation.x = Math.PI / 2;
  const water = mesh(new THREE.CircleGeometry(1.05, 24), M({ color: 0x14303a, roughness: 0.05, metalness: 0.3 }), 0, 0.8, 0, g);
  water.rotation.x = -Math.PI / 2;
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.16, 2.4, 0.16), timberMat, s * 1.05, 1.5, 0, g);
  mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.3, 10), woodMat, 0, 2.3, 0, g).rotation.z = Math.PI / 2;
  for (const s of [1, -1]) mesh(new THREE.BoxGeometry(2.8, 0.1, 1.15), M({ map: shingleTex, color: 0x9a5038 }), 0, 2.95, s * 0.48, g).rotation.x = s * 0.6;
  mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.3, 12), woodMat, 0.35, 1.6, 0, g);
  circles.push({ x: 0, z: 0, r: 1.4 });
}

// ---- 농부의 밭 + 울타리 ----
function fence(x1, z1, x2, z2) {
  const len = Math.hypot(x2 - x1, z2 - z1), n = Math.round(len / 1.2), yaw = Math.atan2(x2 - x1, z2 - z1);
  for (let i = 0; i <= n; i++) {
    const t = i / n, px = x1 + (x2 - x1) * t, pz = z1 + (z2 - z1) * t;
    const p = mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.1, 6), woodMat, px, height(px, pz) + 0.45, pz);
    p.rotation.set(range(-0.06, 0.06), rand() * 6, range(-0.06, 0.06));
  }
  const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2, my = height(mx, mz);
  for (const y of [0.35, 0.75]) {
    const r = mesh(new THREE.BoxGeometry(0.05, 0.1, len), woodMat, mx, my + y, mz);
    r.rotation.y = yaw;
  }
  boxes.push({ minX: Math.min(x1, x2) - 0.08, maxX: Math.max(x1, x2) + 0.08, minZ: Math.min(z1, z2) - 0.08, maxZ: Math.max(z1, z2) + 0.08 });
}
{
  const fg = new THREE.PlaneGeometry(5, 6, 10, 12); fg.rotateX(-Math.PI / 2); fg.translate(14.5, 0, -2);
  const p = fg.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)) + 0.03);
  fg.computeVertexNormals();
  addMesh(fg, M({ map: soilTex, roughness: 1 }), { cast: false });
  const crops = [];
  for (let x = 12.8; x < 16.5; x += 1.1) for (let z = -4.4; z < 0.6; z += 0.85) {
    const y = height(x, z);
    if (rand() < 0.22) {
      crops.push(colorize(new THREE.SphereGeometry(0.3, 14, 10).scale(1, 0.72, 1).translate(x, y + 0.2, z), 0xd8731f, 0.3));
      crops.push(colorize(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 5).translate(x, y + 0.45, z), 0x4a5a22));
    } else {
      for (let k = 0; k < 3; k++) crops.push(colorize(new THREE.SphereGeometry(0.22 - k * 0.05, 10, 8).scale(1, 0.8, 1)
        .translate(x + range(-0.03, 0.03), y + 0.15 + k * 0.06, z), k === 2 ? 0xb8d880 : 0x6f9c3a, 0.2));
    }
  }
  addMesh(mergeGeometries(crops), vcMat);
  fence(12, -5, 17, -5);
  fence(12, 1, 17, 1);
  fence(17, -5, 17, 1);
}

// ---- 마을 소품: 장작더미, 통, 상자, 벤치, 가로등 ----
function log(x, y, z, r, len, rx, ry, rz, m = barkMat) {
  const o = mesh(new THREE.CylinderGeometry(r, r, len, 12), [m, ringMat, ringMat], x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}
{ // 장작더미 (집 A 옆)
  const bx = -7.1, bz = -9, by = height(bx, bz);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 5 - row; i++)
    log(bx, by + 0.14 + row * 0.25, bz - 1 + i * 0.27 + row * 0.13, 0.13, 1.1, 0, 0, Math.PI / 2);
  boxes.push({ minX: bx - 0.6, maxX: bx + 0.6, minZ: bz - 1.2, maxZ: bz + 0.3 });
}
function barrel(x, z) {
  const y = height(x, z), pts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(0.33 + 0.06 * Math.sin(Math.PI * t), t * 0.95)); }
  mesh(new THREE.LatheGeometry(pts, 18), woodMat, x, y, z);
  mesh(new THREE.CircleGeometry(0.33, 18), ringMat, x, y + 0.95, z).rotation.x = -Math.PI / 2;
  for (const t of [0.15, 0.8]) mesh(new THREE.TorusGeometry(0.33 + 0.06 * Math.sin(Math.PI * t) + 0.01, 0.02, 6, 20), metalMat, x, y + t * 0.95, z).rotation.x = Math.PI / 2;
  circles.push({ x, z, r: 0.42 });
}
barrel(6.6, -10.4); barrel(6.7, -9.5);
function crate(x, z, s, yOff = 0, ry = 0) {
  const c = mesh(new THREE.BoxGeometry(s, s, s), woodMat, x, height(x, z) + s / 2 + yOff, z);
  c.rotation.y = ry;
  if (!yOff) circles.push({ x, z, r: s * 0.7 });
}
crate(10.8, -4.6, 0.7, 0, 0.3); crate(10.8, -4.6, 0.5, 0.7, 0.9); crate(10.1, -5.3, 0.6, 0, -0.2);
{ // 벤치
  const bx = -3.6, bz = -3.4, by = height(bx, bz);
  const g = new THREE.Group(); g.position.set(bx, by, bz); g.rotation.y = Math.atan2(-bx, -bz); scene.add(g);
  for (const zz of [-0.12, 0.12]) mesh(new THREE.BoxGeometry(1.8, 0.06, 0.2), woodMat, 0, 0.48, zz, g);
  mesh(new THREE.BoxGeometry(1.8, 0.25, 0.05), woodMat, 0, 0.8, -0.28, g);
  for (const xx of [-0.75, 0.75]) { mesh(new THREE.BoxGeometry(0.08, 0.48, 0.4), timberMat, xx, 0.24, 0, g); mesh(new THREE.BoxGeometry(0.08, 0.5, 0.06), timberMat, xx, 0.7, -0.28, g); }
  circles.push({ x: bx, z: bz, r: 0.8 });
}
for (const [lx, lz] of [[4.2, -2.2], [-4.4, 2.2]]) { // 가로등
  const ly = height(lx, lz);
  mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.6, 8), timberMat, lx, ly + 1.3, lz);
  mesh(new THREE.BoxGeometry(0.3, 0.38, 0.3), M({ color: 0xffd9a0, emissive: 0xffb860, emissiveIntensity: 0.6, roughness: 0.3 }), lx, ly + 2.75, lz);
  mesh(new THREE.ConeGeometry(0.28, 0.22, 4), metalMat, lx, ly + 3.05, lz).rotation.y = Math.PI / 4;
  circles.push({ x: lx, z: lz, r: 0.2 });
}

// ---- 연못 ----
const waterNormal = waterNormalTex();
{
  const w = mesh(new THREE.CircleGeometry(POND.r + 1.6, 48),
    M({ color: 0x1d3f4a, roughness: 0.06, metalness: 0.1, normalMap: waterNormal, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.9 }),
    POND.x, WATER_Y, POND.z);
  w.rotation.x = -Math.PI / 2; w.castShadow = false;
  circles.push({ x: POND.x, z: POND.z, r: POND.r - 0.1 });
  const reeds = [];
  for (let i = 0; i < 90; i++) {
    const a = rand() < 0.6 ? range(-0.5, 1.8) : range(2.5, 4.8), d = POND.r + range(-0.4, 0.5);
    const x = POND.x + Math.cos(a) * d, z = POND.z + Math.sin(a) * d, y = Math.max(height(x, z), WATER_Y), h = range(0.9, 1.7);
    const tilt = range(-0.12, 0.12), yaw = rand() * 6.28;
    const rg = colorize(new THREE.CylinderGeometry(0.012, 0.02, h, 4).translate(0, h / 2, 0), 0x5d7a2e, 0.4);
    rg.rotateZ(tilt); rg.rotateY(yaw); rg.translate(x, y, z); reeds.push(rg);
    if (rand() < 0.35) {
      const hg = colorize(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 6).translate(0, h - 0.15, 0), 0x5a3b22);
      hg.rotateZ(tilt); hg.rotateY(yaw); hg.translate(x, y, z); reeds.push(hg);
    }
  }
  for (let i = 0; i < 9; i++) {
    const a = rand() * 6.28, d = rand() * (POND.r - 0.8);
    const pad = colorize(new THREE.CircleGeometry(range(0.22, 0.38), 14, 0.3, Math.PI * 2 - 0.5).rotateX(-Math.PI / 2).rotateY(rand() * 6), 0x3f6e2a, 0.3);
    pad.translate(POND.x + Math.cos(a) * d, WATER_Y + 0.01, POND.z + Math.sin(a) * d); reeds.push(pad);
    if (i % 3 === 0) reeds.push(colorize(new THREE.SphereGeometry(0.07, 8, 6).scale(1, 0.6, 1).translate(POND.x + Math.cos(a) * d, WATER_Y + 0.05, POND.z + Math.sin(a) * d), 0xf2a6c4));
  }
  addMesh(mergeGeometries(reeds), M({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }));
}

// =====================================================================
// 나무 (종류별로 모양이 다름: 전나무 / 참나무 / 자작나무 / 고목)
// =====================================================================
const _obj = new THREE.Object3D(), _v = new V3(), _n = new V3();
class CardBuf {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  add(p, dir, size, tint) {
    _obj.position.copy(p); _obj.rotation.set(0, 0, 0); _obj.lookAt(_v.copy(p).add(dir));
    _obj.rotateZ(rand() * 6.28); _obj.rotateX(range(-0.6, 0.6)); _obj.updateMatrix();
    _n.copy(dir); _n.y += 0.35; _n.normalize();
    const base = this.pos.length / 3, h = size / 2, shade = (0.7 + 0.3 * (dir.y * 0.5 + 0.5)) * range(0.78, 1.15);
    for (const [cx, cy, u, v] of [[-h, -h, 0, 0], [h, -h, 1, 0], [h, h, 1, 1], [-h, h, 0, 1]]) {
      _v.set(cx, cy, 0).applyMatrix4(_obj.matrix);
      this.pos.push(_v.x, _v.y, _v.z); this.nor.push(_n.x, _n.y, _n.z); this.uv.push(u, v);
      this.col.push(tint.r * shade, tint.g * shade, tint.b * shade);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}
const randDir = (up = 0.3) => { const u = clamp(rand() * 2 - 1 + up, -1, 1), a = rand() * 6.28, s = Math.sqrt(1 - u * u); return new V3(Math.cos(a) * s, u, Math.sin(a) * s); };

function blobGeo(c, R, col) {
  let g = new THREE.IcosahedronGeometry(R, 2);
  g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
  const p = g.attributes.position, colors = new Float32Array(p.count * 3), off = rand() * 100;
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i); const d = _v.clone().normalize();
    const n = noise3(d.x * 2.2 + off, d.y * 2.2, d.z * 2.2);
    _v.multiplyScalar(0.75 + n * 0.45); _v.y *= 0.85;
    p.setXYZ(i, _v.x + c.x, _v.y + c.y, _v.z + c.z);
    const k = 0.55 + 0.6 * (d.y * 0.5 + 0.5);
    colors[i * 3] = col.r * k; colors[i * 3 + 1] = col.g * k; colors[i * 3 + 2] = col.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}
function finishTree(trunks, trunkMat, cores, cards, cardMat) {
  if (trunks.length) addMesh(mergeGeometries(trunks), trunkMat);
  if (cores.length) addMesh(mergeGeometries(cores), coreMat);
  if (cards) addMesh(cards.build(), cardMat);
}
function branch(r1, r2, len, tilt, yaw, base, seg = 7) {
  const g = new THREE.CylinderGeometry(r1, r2, len, seg); g.translate(0, len / 2, 0);
  g.rotateZ(tilt); g.rotateY(yaw); g.translate(base.x, base.y, base.z);
  const end = new V3(0, len, 0).applyAxisAngle(AZ, tilt).applyAxisAngle(AY, yaw).add(base);
  return { g, end };
}

function pine(x, z, s = 1) {
  const y0 = height(x, z) - 0.1, H = range(7, 12) * s;
  const trunks = [new THREE.CylinderGeometry(0.06 * s, 0.3 * s, H * 0.92, 8).translate(x, y0 + H * 0.46, z)];
  const cores = [], cards = new CardBuf(), n = 7 + Math.floor(rand() * 3);
  const tint = new THREE.Color(range(0.85, 1.1), 1, range(0.85, 1.1));
  const coreCol = new THREE.Color(0.03, 0.065, 0.035);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), ly = y0 + H * (0.22 + 0.74 * t);
    const rad = (2.1 - 1.75 * t) * s * range(0.85, 1.1), hl = rad * 1.15 + 0.5 * s;
    let g = new THREE.ConeGeometry(rad, hl, 14, 3);
    g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
    const p = g.attributes.position, colors = new Float32Array(p.count * 3), off = rand() * 50;
    for (let k = 0; k < p.count; k++) {
      let vx = p.getX(k), vy = p.getY(k), vz = p.getZ(k);
      const rr = Math.hypot(vx, vz);
      if (rr > 0.01) {
        const f = 1 + (noise2(Math.atan2(vz, vx) * 2.5 + off, vy * 2) - 0.5) * 0.55;
        vx *= f; vz *= f; vy -= Math.pow(rr / rad, 2) * 0.35 * s;
      }
      p.setXYZ(k, vx, vy, vz);
      const kk = 0.55 + 0.6 * ((vy + hl / 2) / hl);
      colors[k * 3] = coreCol.r * kk; colors[k * 3 + 1] = coreCol.g * kk; colors[k * 3 + 2] = coreCol.b * kk;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.rotateY(rand() * 6.28); g.translate(x, ly, z); g.computeVertexNormals();
    cores.push(g);
    const m = Math.round(10 + rad * 7);
    for (let k = 0; k < m; k++) {
      const a = rand() * 6.28, tb = rand() * 0.85, rr = rad * (1 - tb) * range(0.85, 1.1);
      const pp = new V3(x + Math.cos(a) * rr, ly - hl / 2 + tb * hl - (1 - tb) * (1 - tb) * 0.3 * s, z + Math.sin(a) * rr);
      cards.add(pp, new V3(Math.cos(a), 0.2, Math.sin(a)).normalize(), range(0.9, 1.4) * s, tint);
    }
  }
  finishTree(trunks, barkMat, cores, cards, needleMat);
  circles.push({ x, z, r: 0.3 * s + 0.05 });
}

function oak(x, z, s = 1) {
  const y0 = height(x, z) - 0.1, th = range(2.2, 3.2) * s, r0 = range(0.28, 0.36) * s;
  const trunks = [
    new THREE.CylinderGeometry(r0 * 0.72, r0, th, 10).translate(x, y0 + th / 2, z),
    new THREE.CylinderGeometry(r0, r0 * 1.6, 0.5 * s, 10).translate(x, y0 + 0.25 * s, z),
  ];
  const tint = new THREE.Color(range(0.85, 1.15), range(0.9, 1.1), range(0.6, 0.95));
  const coreCol = new THREE.Color(0.045, 0.085, 0.02);
  const blobs = [{ c: new V3(x, y0 + th + 1.4 * s, z), R: 1.6 * s }];
  const nb = 3 + Math.floor(rand() * 3);
  for (let i = 0; i < nb; i++) {
    const b = branch(r0 * 0.3, r0 * 0.55, range(1.5, 2.5) * s, range(0.55, 0.95), i / nb * 6.28 + rand() * 0.6,
      new V3(x, y0 + th * range(0.7, 0.95), z));
    trunks.push(b.g);
    blobs.push({ c: b.end.add(new V3(0, 0.45 * s, 0)), R: range(1.0, 1.6) * s });
  }
  const cores = [], cards = new CardBuf();
  for (const { c, R } of blobs) {
    cores.push(blobGeo(c, R * 0.8, coreCol));
    const m = Math.round(48 * R / s);
    for (let k = 0; k < m; k++) { const d = randDir(0.3); cards.add(c.clone().addScaledVector(d, R * range(0.55, 1.05)), d, range(0.8, 1.3) * s, tint); }
  }
  finishTree(trunks, barkMat, cores, cards, leafMat);
  circles.push({ x, z, r: r0 + 0.05 });
}

function birch(x, z, s = 1) {
  const n = 1 + Math.floor(rand() * 3), trunks = [], cores = [], cards = new CardBuf();
  const tint = new THREE.Color(range(1.1, 1.3), range(1.15, 1.3), range(0.45, 0.65));
  const coreCol = new THREE.Color(0.08, 0.13, 0.03);
  for (let t = 0; t < n; t++) {
    const bx = x + (t ? range(-0.5, 0.5) : 0), bz = z + (t ? range(-0.5, 0.5) : 0);
    const base = new V3(bx, height(bx, bz) - 0.1, bz), H = range(6, 8.5) * s * (t ? 0.85 : 1);
    const tr = branch(0.07 * s, 0.15 * s, H, range(0.03, 0.16), rand() * 6.28, base, 9);
    trunks.push(tr.g);
    const dir = tr.end.clone().sub(base).normalize();
    for (let k = 0; k < 4; k++) {
      const at = base.clone().addScaledVector(dir, H * range(0.55, 1.0));
      if (k < 3) trunks.push(branch(0.02 * s, 0.05 * s, range(0.8, 1.4) * s, range(0.6, 1.1), rand() * 6.28, at, 5).g);
      const c = at.add(new V3(range(-0.6, 0.6), 0.3, range(-0.6, 0.6))), R = range(0.8, 1.2) * s;
      cores.push(blobGeo(c, R * 0.6, coreCol));
      for (let q = 0; q < 34; q++) { const d = randDir(0.2); cards.add(c.clone().addScaledVector(d, R * range(0.5, 1.05)), d, range(0.6, 0.9) * s, tint); }
    }
    circles.push({ x: bx, z: bz, r: 0.15 * s + 0.05 });
  }
  finishTree(trunks, birchMat, cores, cards, leafMat);
}

function deadTree(x, z, s = 1) {
  const base = new V3(x, height(x, z) - 0.1, z), H = range(4, 6) * s;
  const tr = branch(0.12 * s, 0.3 * s, H, range(0.02, 0.12), rand() * 6.28, base, 8), trunks = [tr.g];
  for (let i = 0; i < 5; i++) {
    const at = base.clone().lerp(tr.end, range(0.4, 0.95));
    const b = branch(0.03 * s, 0.09 * s, range(1, 2.2) * s, range(0.5, 1.1), rand() * 6.28, at, 6);
    trunks.push(b.g);
    trunks.push(branch(0.015 * s, 0.035 * s, range(0.5, 1) * s, range(0.3, 0.9), rand() * 6.28, b.end, 5).g);
  }
  finishTree(trunks, deadMat, [], null);
  circles.push({ x, z, r: 0.3 * s });
}

function bush(x, z, s = 1) {
  const y = height(x, z), cores = [], cards = new CardBuf();
  const tint = new THREE.Color(range(0.7, 0.9), range(0.85, 1.0), range(0.5, 0.75));
  for (let i = 0; i < 3; i++) {
    const c = new V3(x + range(-0.5, 0.5) * s, y + range(0.35, 0.6) * s, z + range(-0.5, 0.5) * s), R = range(0.55, 0.8) * s;
    cores.push(blobGeo(c, R * 0.8, new THREE.Color(0.04, 0.08, 0.02)));
    for (let q = 0; q < 30; q++) { const d = randDir(0.1); cards.add(c.clone().addScaledVector(d, R * range(0.6, 1.05)), d, range(0.5, 0.75) * s, tint); }
  }
  finishTree([], null, cores, cards, leafMat);
  circles.push({ x, z, r: 0.85 * s });
}

// 마을 안쪽 나무 (위치 고정)
oak(-17, -3, 1.05); oak(5, -17.5, 1); birch(15, 14, 1); pine(-16, -13, 1); pine(16, -15, 0.95);
oak(-3, 18.5, 0.95); pine(-19, 8, 1.1); birch(18, 3, 1); birch(-8, 18.5, 0.9); pine(12, 17, 1);
oak(19, -8, 1.1); birch(-12, -17.5, 0.95); deadTree(-19.5, -7.5, 1);
// 숲 (마을을 둘러싼 언덕 위)
for (let i = 0; i < 120; i++) {
  const a = rand() * 6.28, r = 22.5 + Math.pow(rand(), 0.8) * 32, x = Math.cos(a) * r, z = Math.sin(a) * r;
  if (Math.abs(x) < 3 && z > 20) continue; // 남쪽 길은 비워두기
  const k = rand(), s = range(0.85, 1.35);
  if (k < 0.48) pine(x, z, s); else if (k < 0.75) oak(x, z, s); else if (k < 0.95) birch(x, z, s); else deadTree(x, z, s);
}
[[-8, 3], [4, -6], [-14, -6.5], [5.5, 17], [-18.5, -10], [13.5, 7.5], [-6.5, 9.5], [18.5, -2.5], [-15, 15.5]].forEach(([x, z]) => bush(x, z, range(0.8, 1.15)));
for (let i = 0; i < 40; i++) { const a = rand() * 6.28, r = range(21, 34); bush(Math.cos(a) * r, Math.sin(a) * r, range(0.8, 1.4)); }

// ---- 바위 (울퉁불퉁 + 이끼) ----
function rock(x, z, s, sx = 1, sy = 0.7, sz = 1, moss = 0.7) {
  let g = new THREE.IcosahedronGeometry(1, 3);
  g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), off = rand() * 100, g0 = range(0.17, 0.26);
  const mossC = new THREE.Color(0.05, 0.09, 0.025), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const d = _v.fromBufferAttribute(p, i).normalize().clone();
    const r = 0.72 + fbm3(d.x * 1.6 + off, d.y * 1.6, d.z * 1.6, 4) * 0.6;
    p.setXYZ(i, d.x * r * sx * s, Math.max(d.y * r, -0.35) * sy * s, d.z * r * sz * s);
    const gray = g0 * (0.7 + 0.6 * noise3(d.x * 7 + off, d.y * 7, d.z * 7));
    c.setRGB(gray, gray * 0.98, gray * 0.92);
    c.lerp(mossC, moss * smoothstep(0.25, 0.75, d.y) * smoothstep(0.35, 0.6, noise3(d.x * 3, d.y * 3 + off, d.z * 3)));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.rotateY(rand() * 6.28);
  g.translate(x, height(x, z) - 0.12 * s, z);
  addMesh(g, vcMat);
  if (s > 0.3) circles.push({ x, z, r: s * Math.max(sx, sz) * 0.85 });
}
[[-7, -2, 0.7], [7, 4.5, 0.55], [-3, -11, 0.8], [14, 6, 0.6], [-18, 5, 1.0], [-16.5, 3.8, 0.45], [3, 20, 0.7], [20, 9, 1.1]]
  .forEach(([x, z, s]) => rock(x, z, s, range(0.9, 1.3), range(0.55, 0.85), range(0.9, 1.2)));
for (let i = 0; i < 6; i++) { const a = range(0.6, 2.6), d = POND.r + range(0.1, 0.6); rock(POND.x + Math.cos(a) * d, POND.z + Math.sin(a) * d, range(0.25, 0.45), 1.2, 0.6, 1); }
for (let i = 0; i < 45; i++) { const a = rand() * 6.28, r = range(22, 45); rock(Math.cos(a) * r, Math.sin(a) * r, range(0.5, 2.2), range(0.9, 1.5), range(0.5, 0.9), range(0.9, 1.4), 0.9); }
for (let i = 0; i < 40; i++) { // 작은 자갈
  const a = rand() * 6.28, r = range(6, 20), x = Math.cos(a) * r, z = Math.sin(a) * r;
  if (pathDist(x, z) < 1.6) rock(x, z, range(0.08, 0.18), 1.2, 0.6, 1, 0.2);
}

// ---- 쓰러진 통나무, 그루터기, 버섯 ----
{
  const lx = 14.5, lz = -12, ly = height(lx, lz) + 0.28;
  log(lx, ly, lz, 0.32, 3.4, 0, 0.15, Math.PI / 2);
  for (const dx of [-1.3, 0, 1.3]) circles.push({ x: lx + dx, z: lz - dx * 0.15, r: 0.4 });
  const mush = [];
  const addMush = (x, z, s) => {
    const y = height(x, z);
    mush.push(colorize(new THREE.CylinderGeometry(0.025 * s, 0.035 * s, 0.14 * s, 6).translate(x, y + 0.07 * s, z), 0xece4d4));
    mush.push(colorize(new THREE.SphereGeometry(0.09 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.65, 1).translate(x, y + 0.13 * s, z), rand() < 0.6 ? 0xb8321f : 0xa77a4a));
  };
  for (let i = 0; i < 8; i++) addMush(lx + range(-1.6, 1.6), lz + range(0.4, 0.7) * (rand() < 0.5 ? 1 : -1), range(0.7, 1.3));
  for (const [sx, sz] of [[-14.2, -0.4], [4.2, 13.2], [-13, -15]]) {
    log(sx, height(sx, sz) + 0.2, sz, range(0.3, 0.38), 0.45, 0, 0, 0);
    circles.push({ x: sx, z: sz, r: 0.42 });
    for (let i = 0; i < 4; i++) addMush(sx + range(-0.7, 0.7), sz + range(-0.7, 0.7), range(0.6, 1.1));
  }
  addMesh(mergeGeometries(mush), vcMat);
}

// ---- 풀 (바람에 흔들리는 풀잎 수만 개) ----
function blocked(x, z) {
  if (Math.hypot(x, z) < 5.4) return true;
  if (pathDist(x, z) < 0.8) return true;
  if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 0.2) return true;
  if (x > 11.8 && x < 17.2 && z > -5.2 && z < 1.2) return true;
  for (const b of boxes) if (x > b.minX - 0.1 && x < b.maxX + 0.1 && z > b.minZ - 0.1 && z < b.maxZ + 0.1) return true;
  return false;
}
{
  const blades = [];
  for (let b = 0; b < 5; b++) {
    const seg = 4, w = range(0.05, 0.08), h = range(0.7, 1.2), lean = range(0.1, 0.35);
    const pos = [], col = [], nor = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, ww = w * (1 - t * 0.92), zz = t * t * lean;
      pos.push(-ww / 2, t * h, zz, ww / 2, t * h, zz);
      const r = 0.03 + 0.17 * t, g = 0.06 + 0.27 * t, bl = 0.015 + 0.05 * t;
      col.push(r, g, bl, r, g, bl); nor.push(0, 1, 0, 0, 1, 0);
    }
    for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.rotateY(rand() * 6.28); g.translate(range(-0.12, 0.12), 0, range(-0.12, 0.12));
    blades.push(g);
  }
  const grassMat = M({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
  grassMat.onBeforeCompile = sh => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      float k = position.y * position.y;
      float wv = sin(uTime * 1.7 + ip.x * 0.3 + ip.z * 0.2) * 0.6 + sin(uTime * 2.9 + ip.x * 0.9 - ip.z * 0.7) * 0.3;
      transformed.x += wv * 0.13 * k; transformed.z += wv * 0.07 * k;`);
  };
  const COUNT = 26000;
  const grass = new THREE.InstancedMesh(mergeGeometries(blades), grassMat, COUNT);
  grass.receiveShadow = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new V3(), c = new THREE.Color();
  let n = 0;
  for (let tries = 0; n < COUNT && tries < 200000; tries++) {
    const a = rand() * 6.28, r = 32 * Math.sqrt(rand()), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (blocked(x, z)) continue;
    const s = range(0.3, 0.55) * (r > 22 ? 1.25 : 1);
    e.set(range(-0.12, 0.12), rand() * 6.28, range(-0.12, 0.12)); q.setFromEuler(e);
    sc.set(s, s * range(0.7, 1.3), s);
    m4.compose(new V3(x, height(x, z) - 0.03, z), q, sc);
    grass.setMatrixAt(n, m4);
    const dry = fbm2(x * 0.04 + 20, z * 0.04, 3) > 0.6 ? 0.25 : 0;
    c.setRGB(range(0.8, 1.1) + dry, range(0.85, 1.15), range(0.7, 1.0));
    grass.setColorAt(n, c);
    n++;
  }
  grass.count = n;
  grass.instanceMatrix.needsUpdate = true;
  grass.computeBoundingSphere();
  scene.add(grass);

  // 들꽃 무리
  const flowerColors = [0xf2f0e6, 0xf5d142, 0xd96fa0, 0x9b7fd6, 0xe0533c];
  const fm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.06, 0).scale(1, 0.45, 1), M({ roughness: 0.6 }), 700);
  let f = 0;
  for (let cl = 0; cl < 40 && f < 700; cl++) {
    const a = rand() * 6.28, r = range(6.5, 26), cx = Math.cos(a) * r, cz = Math.sin(a) * r, colr = flowerColors[cl % flowerColors.length];
    for (let k = 0; k < 18 && f < 700; k++) {
      const x = cx + range(-1.5, 1.5), z = cz + range(-1.5, 1.5);
      if (blocked(x, z)) continue;
      m4.compose(new V3(x, height(x, z) + range(0.25, 0.45), z), q.identity(), sc.set(1, 1, 1));
      fm.setMatrixAt(f, m4); fm.setColorAt(f, c.set(colr)); f++;
    }
  }
  fm.count = f; fm.computeBoundingSphere(); scene.add(fm);
}

// =====================================================================
// 이름표, NPC, 퀘스트 아이템
// =====================================================================
function textSprite(text, { w = 256, h = 64, font = 'bold 30px sans-serif', color = '#fff', bg = 'rgba(0,0,0,0.5)' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (bg) { ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(8, 6, w - 16, h - 12, 14); ctx.fill(); }
  ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, fog: false, toneMapped: false }));
}
const markerTex = {};
for (const ch of ['!', '?']) markerTex[ch] = textSprite(ch, { w: 64, h: 64, font: 'bold 54px sans-serif', color: '#ffd84a', bg: null }).material.map;

const npcs = [];
function makeNPC({ id, name, x, z, body, skin = 0xe8bf98, legs = 0x3b3b4a, scale = 1, yaw = 0, extra }) {
  const g = new THREE.Group(); g.position.set(x, height(x, z), z); g.rotation.y = yaw; scene.add(g);
  const inner = new THREE.Group(); inner.scale.setScalar(scale); g.add(inner);
  const cloth = M({ color: body, roughness: 0.95 }), skinM = M({ color: skin, roughness: 0.7 });
  for (const sx of [-1, 1]) {
    mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.55, 8), legs, sx * 0.14, 0.27, 0, inner);
    mesh(new THREE.BoxGeometry(0.16, 0.08, 0.26), 0x3a2a1c, sx * 0.14, 0.04, 0.04, inner);
    const arm = mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.72, 8), cloth, sx * 0.43, 1.12, 0, inner);
    arm.rotation.z = sx * 0.14;
    mesh(new THREE.SphereGeometry(0.075, 10, 8), skinM, sx * 0.48, 0.74, 0, inner);
  }
  const torso = mesh(new THREE.CylinderGeometry(0.31, 0.42, 1.0, 14), cloth, 0, 1.03, 0, inner);
  mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.08, 14), 0x4a3424, 0, 0.78, 0, inner);
  mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.12, 8), skinM, 0, 1.58, 0, inner);
  mesh(new THREE.SphereGeometry(0.28, 18, 14), skinM, 0, 1.84, 0, inner);
  mesh(new THREE.SphereGeometry(0.05, 8, 6), skinM, 0, 1.82, 0.28, inner);
  for (const sx of [-1, 1]) mesh(new THREE.SphereGeometry(0.035, 8, 6), 0x1a1410, sx * 0.1, 1.89, 0.25, inner);
  if (extra) extra(inner);
  const label = textSprite(name); label.scale.set(1.6, 0.4, 1); label.position.y = 2.6 * scale; g.add(label);
  const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTex['!'], transparent: true, fog: false, toneMapped: false }));
  marker.scale.set(0.6, 0.6, 1); g.add(marker);
  circles.push({ x, z, r: 0.45 * scale });
  const npc = { type: 'npc', id, name, group: g, inner, torso, marker, baseYaw: yaw, phase: rand() * 6, markerY: 3.15 * scale };
  g.traverse(o => (o.userData.target = npc));
  interactables.push(g); npcs.push(npc);
  return npc;
}
const chief = makeNPC({ id: 'chief', name: '촌장 할아버지', x: 2.5, z: 3, body: 0x5b4a7a, legs: 0x4a4038,
  extra: g => {
    mesh(new THREE.ConeGeometry(0.2, 0.45, 12), 0xe8e4da, 0, 1.6, 0.2, g).rotation.x = Math.PI - 0.25;
    mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 20), 0x3d2b1f, 0, 2.06, 0, g);
    mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.32, 16), 0x3d2b1f, 0, 2.22, 0, g);
    mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.7, 6), woodMat, 0.55, 0.85, 0.15, g);
  } });
const farmer = makeNPC({ id: 'farmer', name: '농부 아저씨', x: 10.5, z: -2, yaw: -Math.PI / 2, body: 0x5a7da0, legs: 0x5a4a32,
  extra: g => {
    mesh(new THREE.CylinderGeometry(0.33, 0.43, 0.7, 14), 0x8a6a42, 0, 0.92, 0.03, g);
    mesh(new THREE.ConeGeometry(0.6, 0.32, 20), 0xd9bf78, 0, 2.15, 0, g);
    mesh(new THREE.SphereGeometry(0.27, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0x6a4a2a, 0, 1.88, -0.02, g);
  } });
const kid = makeNPC({ id: 'kid', name: '꼬마', x: -6, z: 13, yaw: Math.PI / 4, scale: 0.72, body: 0xc9473f, skin: 0xf2c9a0,
  extra: g => mesh(new THREE.SphereGeometry(0.3, 14, 10, 0, Math.PI * 2, 0, Math.PI / 1.8), 0x3a2416, 0, 1.88, -0.03, g) });

const items = [];
function makeItem(kind, label, x, z) {
  const g = new THREE.Group(); g.visible = false; scene.add(g);
  if (kind === 'apple') {
    const ap = new THREE.SphereGeometry(0.2, 20, 14);
    const p = ap.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setY(i, y * 0.9 - Math.max(0, 0.05 - Math.hypot(p.getX(i), p.getZ(i)) * 0.3) * Math.sign(y)); }
    ap.computeVertexNormals();
    mesh(ap, M({ color: 0xb81d1d, roughness: 0.35 }), 0, 0, 0, g);
    mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.12, 6), 0x5a3a1e, 0, 0.21, 0, g).rotation.z = 0.2;
    mesh(new THREE.SphereGeometry(0.06, 8, 6), 0x4caf50, 0.06, 0.23, 0, g).scale.set(1, 0.3, 0.55);
  } else {
    mesh(new THREE.SphereGeometry(0.28, 24, 16), M({ color: 0x2f6fd0, roughness: 0.45 }), 0, 0, 0, g);
    mesh(new THREE.TorusGeometry(0.281, 0.035, 8, 32), M({ color: 0xf4f4f4, roughness: 0.45 }), 0, 0, 0, g);
  }
  const item = { type: 'item', kind, label, group: g, taken: false, phase: rand() * 6, x, z, baseY: height(x, z) + 0.45 };
  g.position.set(x, item.baseY, z);
  g.traverse(o => (o.userData.target = item));
  interactables.push(g); items.push(item);
}
makeItem('apple', '사과', -15.8, -2);
makeItem('apple', '사과', 4, -16);
makeItem('apple', '사과', 13.8, 13);
makeItem('ball', '파란 공', -15, 12.2);

// =====================================================================
// 4단계: 상호작용 (퀘스트 / 대화)
// =====================================================================
const state = { metChief: false, apples: 'none', appleCount: 0, ball: 'none', finished: false, won: false };
const $ = s => document.querySelector(s);
const questsEl = $('#quests'), promptEl = $('#prompt'), crossEl = $('#crosshair');
const dialogEl = $('#dialog'), toastEl = $('#toast');

function renderQuests() {
  const li = (text, done) => `<div class="${done ? 'done' : ''}">• ${text}</div>`;
  let html = '<h3>📜 퀘스트</h3>';
  if (!state.metChief && state.apples === 'none' && state.ball === 'none') html += li('마을 광장의 촌장에게 말을 걸어보자');
  if (state.metChief) {
    const both = state.apples === 'done' && state.ball === 'done';
    html += li(both && !state.finished ? '촌장에게 돌아가 보고하기' : '촌장의 부탁: 마을 사람들 돕기', state.finished);
  }
  if (state.apples === 'active') html += li(`농부의 사과 모으기 (${state.appleCount}/3)`);
  if (state.apples === 'ready') html += li('농부에게 사과 가져다주기');
  if (state.apples === 'done') html += li('농부의 사과 모으기 (3/3)', true);
  if (state.ball === 'active') html += li('꼬마의 잃어버린 공 찾기');
  if (state.ball === 'ready') html += li('꼬마에게 공 돌려주기');
  if (state.ball === 'done') html += li('꼬마의 잃어버린 공 찾기', true);
  questsEl.innerHTML = html;
}
function updateMarkers() {
  const set = (npc, ch) => { npc.marker.visible = !!ch; if (ch) npc.marker.material.map = markerTex[ch]; };
  const both = state.apples === 'done' && state.ball === 'done';
  set(chief, !state.metChief ? '!' : both && !state.finished ? '?' : null);
  set(farmer, state.apples === 'none' ? '!' : state.apples === 'ready' ? '?' : null);
  set(kid, state.ball === 'none' ? '!' : state.ball === 'ready' ? '?' : null);
}
let toastTimer;
function toast(text) {
  toastEl.textContent = text; toastEl.style.opacity = 1;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (toastEl.style.opacity = 0), 2000);
}
let dialog = null;
function openDialog(name, lines, onDone) { dialog = { name, lines, i: 0, onDone }; dialogEl.style.display = 'block'; showLine(); }
function showLine() {
  dialogEl.querySelector('.name').textContent = dialog.name;
  dialogEl.querySelector('.text').textContent = dialog.lines[dialog.i];
}
function advanceDialog() {
  dialog.i++;
  if (dialog.i < dialog.lines.length) return showLine();
  dialogEl.style.display = 'none';
  const cb = dialog.onDone; dialog = null;
  if (cb) cb();
  renderQuests(); updateMarkers();
}
function talk(npc) {
  if (npc.id === 'chief') {
    const both = state.apples === 'done' && state.ball === 'done';
    if (!state.metChief) {
      openDialog(npc.name, [
        '오, 낯선 여행자로구먼! 우리 숲속 마을에 온 걸 환영하네.',
        '요즘 마을 사람들에게 작은 고민이 생겼다네.',
        '밭에 있는 농부와, 집 근처에서 울고 있는 꼬마를 도와주겠나?',
        '둘 다 도와주고 나면 다시 나에게 와 주게.',
      ], () => (state.metChief = true));
    } else if (both) {
      openDialog(npc.name, ['허허, 둘 다 도와줬다니! 정말 고맙네.', '자네 덕분에 마을에 다시 웃음이 돌아왔어.', '이제 자네도 우리 숲속 마을의 일원일세!'],
        () => { state.finished = true; renderQuests(); setTimeout(win, 400); });
    } else openDialog(npc.name, ['농부와 꼬마는 만나 봤나? 머리 위에 「!」가 있는 사람을 찾아보게.']);
  } else if (npc.id === 'farmer') {
    if (state.apples === 'none') {
      openDialog(npc.name, ['아이고, 큰일이네...', '바람이 세게 불어서 사과가 마을 여기저기로 굴러가 버렸어.', '나무 밑을 잘 살펴보면 있을 거야. 사과 3개만 찾아다 줄 수 있겠니?'],
        () => { state.apples = 'active'; items.filter(i => i.kind === 'apple').forEach(i => (i.group.visible = true)); });
    } else if (state.apples === 'active') openDialog(npc.name, [`아직 ${state.appleCount}개밖에 못 찾았구나. 마을 가장자리 나무 밑을 잘 살펴봐!`]);
    else if (state.apples === 'ready') openDialog(npc.name, ['오! 사과 3개를 전부 찾았구나!', '고마워. 이걸로 맛있는 사과파이를 만들 수 있겠어.'],
      () => { state.apples = 'done'; toast('✅ 퀘스트 완료: 농부의 사과 모으기'); });
    else openDialog(npc.name, ['사과파이가 다 구워지면 한 조각 나눠 줄게!']);
  } else if (npc.id === 'kid') {
    if (state.ball === 'none') {
      openDialog(npc.name, ['훌쩍... 내 파란 공을 잃어버렸어.', '우리 집 뒤에서 놀다가 어디로 굴러갔는지 모르겠어...', '찾아 줄 수 있어?'],
        () => { state.ball = 'active'; items.find(i => i.kind === 'ball').group.visible = true; });
    } else if (state.ball === 'active') openDialog(npc.name, ['우리 집 뒤쪽 어딘가에 있을 거야...']);
    else if (state.ball === 'ready') openDialog(npc.name, ['내 공이다! 찾아 줘서 고마워!', '이제 다시 놀 수 있어!'],
      () => { state.ball = 'done'; toast('✅ 퀘스트 완료: 꼬마의 잃어버린 공 찾기'); });
    else openDialog(npc.name, ['같이 공놀이할래? 헤헤.']);
  }
}
function pickUp(item) {
  item.taken = true; item.group.visible = false;
  if (item.kind === 'apple') {
    state.appleCount++;
    if (state.appleCount >= 3) { state.apples = 'ready'; toast('🍎 사과를 모두 모았다! 농부에게 가져가자'); }
    else toast(`🍎 사과를 주웠다! (${state.appleCount}/3)`);
  } else { state.ball = 'ready'; toast('⚽ 파란 공을 찾았다! 꼬마에게 돌려주자'); }
  renderQuests(); updateMarkers();
}
function win() {
  state.won = true; controls.unlock();
  $('#start').style.display = 'none'; $('#win').style.display = 'flex';
}

// =====================================================================
// 3단계: 움직임
// =====================================================================
camera.position.set(0, height(0, 15) + EYE, 15);
const controls = new PointerLockControls(camera, document.body);
$('#startBtn').addEventListener('click', () => controls.lock());
controls.addEventListener('lock', () => { $('#start').style.display = 'none'; });
controls.addEventListener('unlock', () => {
  if (state.won) return;
  $('#start').style.display = 'flex';
  $('#start h1').textContent = '⏸ 일시정지';
  $('#startText').innerHTML = '잠시 쉬어가는 중이에요.';
  $('#startBtn').textContent = '클릭해서 계속하기';
});

const keys = {};
let focused = null;
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (!controls.isLocked || e.repeat) return;
  if (dialog && ['KeyE', 'Space', 'Enter'].includes(e.code)) { e.preventDefault(); advanceDialog(); return; }
  if (!dialog && e.code === 'KeyE' && focused) focused.type === 'npc' ? talk(focused) : pickUp(focused);
});
addEventListener('keyup', e => (keys[e.code] = false));
addEventListener('mousedown', () => { if (controls.isLocked && dialog) advanceDialog(); });

function resolveCollisions() {
  const p = camera.position;
  for (const c of circles) {
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.r + PR;
    if (d < min && d > 1e-6) { p.x = c.x + dx / d * min; p.z = c.z + dz / d * min; }
  }
  for (const b of boxes) {
    const cx = clamp(p.x, b.minX, b.maxX), cz = clamp(p.z, b.minZ, b.maxZ);
    const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
    if (d >= PR) continue;
    if (d > 1e-6) { p.x = cx + dx / d * PR; p.z = cz + dz / d * PR; }
    else {
      const pen = [p.x - b.minX, b.maxX - p.x, p.z - b.minZ, b.maxZ - p.z], k = pen.indexOf(Math.min(...pen));
      if (k === 0) p.x = b.minX - PR; else if (k === 1) p.x = b.maxX + PR; else if (k === 2) p.z = b.minZ - PR; else p.z = b.maxZ + PR;
    }
  }
  const d = Math.hypot(p.x, p.z);
  if (d > BOUND) { p.x *= BOUND / d; p.z *= BOUND / d; }
}

const raycaster = new THREE.Raycaster(); raycaster.far = REACH;
const center = new THREE.Vector2(0, 0);
function updateFocus() {
  focused = null;
  if (controls.isLocked && !dialog && !state.won) {
    raycaster.setFromCamera(center, camera);
    for (const h of raycaster.intersectObjects(interactables, true)) {
      const t = h.object.userData.target;
      if (t && (t.type === 'npc' || (t.group.visible && !t.taken))) { focused = t; break; }
    }
  }
  crossEl.classList.toggle('active', !!focused);
  if (focused) {
    promptEl.innerHTML = focused.type === 'npc' ? `<b>E</b>${focused.name}에게 말 걸기` : `<b>E</b>${focused.label} 줍기`;
    promptEl.style.display = 'block';
  } else promptEl.style.display = 'none';
}

const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
let bob = 0, bobAmp = 0;
const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  timeU.value = t;

  let moving = false;
  if (controls.isLocked && !dialog && !state.won) {
    const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    if (f || r) {
      moving = true;
      const run = keys.ShiftLeft || keys.ShiftRight, len = Math.hypot(f, r), sp = (run ? 6.5 : 3.8) * dt;
      controls.moveForward(f / len * sp); controls.moveRight(r / len * sp);
      bob += dt * (run ? 14 : 10);
    }
    resolveCollisions();
  }
  bobAmp += ((moving ? 1 : 0) - bobAmp) * Math.min(1, dt * 8);
  camera.position.y = height(camera.position.x, camera.position.z) + EYE + Math.sin(bob) * 0.06 * bobAmp;
  sky.position.copy(camera.position);
  waterNormal.offset.set(t * 0.012, t * 0.008);

  for (const n of npcs) {
    const g = n.group, dx = camera.position.x - g.position.x, dz = camera.position.z - g.position.z;
    const target = Math.hypot(dx, dz) < 7 ? Math.atan2(dx, dz) : n.baseYaw;
    g.rotation.y += angleDiff(g.rotation.y, target) * Math.min(1, dt * 4);
    n.inner.position.y = Math.abs(Math.sin(t * 2 + n.phase)) * (n.id === 'kid' ? 0.08 : 0.025);
    n.torso.rotation.z = Math.sin(t * 1.5 + n.phase) * 0.04;
    n.marker.position.y = n.markerY + Math.sin(t * 3) * 0.08;
  }
  for (const it of items) {
    it.group.rotation.y = t * 1.5;
    it.group.position.y = it.baseY + Math.sin(t * 2.5 + it.phase) * 0.1;
  }
  updateFocus();
  renderer.render(scene, camera);
}
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

renderQuests(); updateMarkers();
$('#loading').remove();
if (location.hash === '#preview') $('#start').style.display = 'none';
animate();
})();
