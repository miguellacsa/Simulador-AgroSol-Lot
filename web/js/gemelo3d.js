/* AgroSol IoT · Gemelo digital 3D (Three.js)
   Recrea el esquema "cómo funciona en el campo": panel A1 con bastidor E1, gabinete B5 (MPPT A2,
   batería A3, ESP32 B1, MOSFET), pozo con bomba sumergida D1, caudalímetro C1, torre con tanque
   elevado D3 y flotadores C2, válvulas de zona D2, goteo D4, sondas C3, nodo de clima C4 y cámara.
   Todo se mueve con los datos (simulados o reales del ESP32).
   Convención: +Y arriba, +Z = norte (hacia la cámara inicial), −X = este. */
import * as THREE from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";
import { Sky } from "three/addons/Sky.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/CSS2DRenderer.js";

const rad = Math.PI / 180;
const gsap = window.gsap;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------------- Texturas procedurales ---------------- */
function lienzo(w, h, fn) { const c = document.createElement("canvas"); c.width = w; c.height = h; fn(c.getContext("2d"), w, h); return c; }
function tex(c, rep = 1, srgb = true) { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
function ruidoTextura(w, base, vari, motas = 0, colMota = null) {
  return lienzo(w, w, (x) => {
    const img = x.createImageData(w, w);
    for (let i = 0; i < w * w; i++) {
      const n = (Math.random() - 0.5) * vari;
      img.data[i * 4] = clamp(base[0] + n, 0, 255); img.data[i * 4 + 1] = clamp(base[1] + n * 1.05, 0, 255); img.data[i * 4 + 2] = clamp(base[2] + n * 0.8, 0, 255); img.data[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    for (let i = 0; i < motas; i++) { x.fillStyle = colMota(); x.globalAlpha = 0.5 + Math.random() * 0.5; x.fillRect(Math.random() * w, Math.random() * w, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    x.globalAlpha = 1;
  });
}
function texPasto() {
  return lienzo(512, 512, (x) => {
    x.fillStyle = "#4d6b2f"; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      const g = 70 + Math.random() * 70;
      x.strokeStyle = `rgba(${g * 0.55 + Math.random() * 30},${g + 20},${g * 0.35},${0.35 + Math.random() * 0.5})`;
      const px = Math.random() * 512, py = Math.random() * 512;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + (Math.random() - 0.5) * 4, py - 3 - Math.random() * 6); x.stroke();
    }
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(110,90,55,${Math.random() * 0.18})`; x.beginPath(); x.arc(Math.random() * 512, Math.random() * 512, 10 + Math.random() * 40, 0, 7); x.fill(); }
  });
}
function texPanel() {
  // Formato horizontal (apaisado): 9 columnas × 4 filas = 36 celdas, igual que el marco 1.32 × 0.66 m
  return lienzo(1024, 512, (x, w, h) => {
    x.fillStyle = "#c9ced4"; x.fillRect(0, 0, w, h);
    const cols = 9, filas = 4, m = 14, g = 6;
    const cw = (w - m * 2 - g * (cols - 1)) / cols, ch = (h - m * 2 - g * (filas - 1)) / filas;
    for (let f = 0; f < filas; f++) for (let c = 0; c < cols; c++) {
      const px = m + c * (cw + g), py = m + f * (ch + g);
      const gr = x.createLinearGradient(px, py, px + cw, py + ch);
      gr.addColorStop(0, "#0d1a33"); gr.addColorStop(0.5, "#14264a"); gr.addColorStop(1, "#0b1630");
      x.fillStyle = gr; x.fillRect(px, py, cw, ch);
      x.fillStyle = "#0a1226"; x.beginPath(); // esquinas recortadas (celda monocristalina)
      [[px, py], [px + cw, py], [px, py + ch], [px + cw, py + ch]].forEach(([a, b]) => { x.fillStyle = "#c9ced4"; x.beginPath(); x.moveTo(a, b); x.lineTo(a + (a === px ? 10 : -10), b); x.lineTo(a, b + (b === py ? 10 : -10)); x.fill(); });
      x.strokeStyle = "rgba(200,210,225,0.55)"; x.lineWidth = 2;
      for (let k = 1; k <= 3; k++) { x.beginPath(); x.moveTo(px + cw * k / 4, py); x.lineTo(px + cw * k / 4, py + ch); x.stroke(); }
      x.strokeStyle = "rgba(160,175,200,0.18)"; x.lineWidth = 0.6;
      for (let k = 1; k < 30; k++) { x.beginPath(); x.moveTo(px, py + ch * k / 30); x.lineTo(px + cw, py + ch * k / 30); x.stroke(); }
    }
  });
}
function texNormalAgua() {
  const w = 256, alt = new Float32Array(w * w);
  for (let o = 0; o < 4; o++) {
    const f = 2 ** (o + 1), a = 1 / (o + 1);
    const fx = Math.random() * 6, fy = Math.random() * 6;
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) alt[j * w + i] += a * Math.sin((i / w) * Math.PI * 2 * f + fx + Math.sin((j / w) * Math.PI * 2 * f * 0.7 + fy) * 1.5) * Math.cos((j / w) * Math.PI * 2 * f + fy);
  }
  return lienzo(w, w, (x) => {
    const img = x.createImageData(w, w);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const dx = alt[j * w + ((i + 1) % w)] - alt[j * w + ((i - 1 + w) % w)], dy = alt[((j + 1) % w) * w + i] - alt[((j - 1 + w) % w) * w + i];
      const n = new THREE.Vector3(-dx, -dy, 2).normalize(), k = (j * w + i) * 4;
      img.data[k] = (n.x * 0.5 + 0.5) * 255; img.data[k + 1] = (n.y * 0.5 + 0.5) * 255; img.data[k + 2] = (n.z * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
    }
    x.putImageData(img, 0, 0);
  });
}
function texFlujo() {
  return lienzo(256, 32, (x) => {
    x.clearRect(0, 0, 256, 32);
    for (let i = 0; i < 9; i++) { const g = x.createLinearGradient(i * 28, 0, i * 28 + 22, 0); g.addColorStop(0, "rgba(160,235,245,0)"); g.addColorStop(0.6, "rgba(190,245,255,0.95)"); g.addColorStop(1, "rgba(160,235,245,0)"); x.fillStyle = g; x.fillRect(i * 28, 6, 22, 20); }
  });
}
function texMadera() {
  return lienzo(256, 256, (x) => {
    x.fillStyle = "#7a5636"; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) { x.strokeStyle = `rgba(${60 + Math.random() * 40},${38 + Math.random() * 25},${20},${0.25 + Math.random() * 0.3})`; x.lineWidth = 0.5 + Math.random() * 2; x.beginPath(); const y = Math.random() * 256; x.moveTo(0, y); x.bezierCurveTo(80, y + Math.random() * 6 - 3, 170, y + Math.random() * 6 - 3, 256, y); x.stroke(); }
  });
}

/* ---------------- Utilidades de geometría ---------------- */
function tuberia(puntos, radio, codo = 0.12) {
  const ruta = new THREE.CurvePath();
  const P = puntos.map((p) => new THREE.Vector3(...p));
  let inicio = P[0].clone();
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1], b = P[i];
    if (i < P.length - 1) {
      const c = P[i + 1];
      const e = Math.min(codo, a.distanceTo(b) / 2, b.distanceTo(c) / 2);
      const fin = b.clone().add(a.clone().sub(b).normalize().multiplyScalar(e));
      const sig = b.clone().add(c.clone().sub(b).normalize().multiplyScalar(e));
      if (inicio.distanceTo(fin) > 1e-4) ruta.add(new THREE.LineCurve3(inicio, fin));
      ruta.add(new THREE.QuadraticBezierCurve3(fin, b.clone(), sig));
      inicio = sig;
    } else ruta.add(new THREE.LineCurve3(inicio, b.clone()));
  }
  const largo = ruta.getLength();
  return { ruta, largo, geo: new THREE.TubeGeometry(ruta, Math.max(24, Math.round(largo * 30)), radio, 12, false) };
}
function caja(w, h, d, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m; }
function cil(rt, rb, h, mat, seg = 24) { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.castShadow = m.receiveShadow = true; return m; }
function barra(a, b, r, mat) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), l = va.distanceTo(vb);
  const m = new THREE.Mesh(new THREE.BoxGeometry(r, l, r), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  m.castShadow = m.receiveShadow = true; return m;
}


function placa(w, h, px, dibujar) {
  const c = lienzo(px, Math.round(px * h / w), (x, W, H) => dibujar(x, W, H));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }));
}

/* =========================================================
   GEMELO
   ========================================================= */
export class Gemelo {
  constructor() {
    this.estado = null;
    this.montado = null;
    this.modo = "orbital";
    this.callbacksCultivo = [];
    this.t = 0;
    this.nivelVis = 0.4; this.pozoVis = 0.85; this.suciedadVis = 0;
    this.limpiaPos = 0;
    this._construir();
  }

  _construir() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    r.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.5;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.etiquetas = new CSS2DRenderer();
    this.etiquetas.domElement.className = "etiquetas3d";

    const e = this.escena = new THREE.Scene();
    e.fog = new THREE.FogExp2(0x9fb3bd, 0.006);
    this.cam = new THREE.PerspectiveCamera(42, 1, 0.05, 6000);
    this.cam.position.set(-5.6, 3.9, 8.6);
    this.camCultivo = new THREE.PerspectiveCamera(48, 16 / 9, 0.05, 200);
    this.controles = new OrbitControls(this.cam, r.domElement);
    this.controles.target.set(0.4, 0.9, 0.3);
    this.controles.enableDamping = true; this.controles.dampingFactor = 0.06;
    this.controles.maxPolarAngle = Math.PI * 0.49; this.controles.minDistance = 2; this.controles.maxDistance = 40;
    this.controles.update();

    /* Cielo físico + nubes */
    this.cielo = new Sky(); this.cielo.scale.setScalar(4500); e.add(this.cielo);
    const u = this.cielo.material.uniforms;
    u.turbidity.value = 3.2; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.82;
    u.cloudCoverage.value = 0.25; u.cloudDensity.value = 0.35;
    this.cieloEnv = new THREE.Scene();
    const cieloEnvMesh = new THREE.Mesh(this.cielo.geometry, this.cielo.material); cieloEnvMesh.scale.setScalar(80); this.cieloEnv.add(cieloEnvMesh);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.solDir = new THREE.Vector3(0, 1, 0);
    this._ultimoEnv = { el: -99, az: -99, nub: -1 };

    /* Estrellas */
    const nE = 1500, pe = new Float32Array(nE * 3);
    for (let i = 0; i < nE; i++) { const t = Math.random() * Math.PI * 2, f = Math.acos(Math.random() * 0.95); pe.set([Math.sin(f) * Math.cos(t) * 1500, Math.cos(f) * 1500, Math.sin(f) * Math.sin(t) * 1500], i * 3); }
    const ge = new THREE.BufferGeometry(); ge.setAttribute("position", new THREE.BufferAttribute(pe, 3));
    this.estrellas = new THREE.Points(ge, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    e.add(this.estrellas);

    /* Luces */
    this.luzSol = new THREE.DirectionalLight(0xfff1d6, 4);
    this.luzSol.castShadow = true;
    this.luzSol.shadow.mapSize.set(2048, 2048);
    const sc = this.luzSol.shadow.camera; sc.left = -10; sc.right = 10; sc.top = 10; sc.bottom = -10; sc.near = 1; sc.far = 60;
    this.luzSol.shadow.bias = -0.0004; this.luzSol.shadow.normalBias = 0.03; this.luzSol.shadow.radius = 3;
    this.luzSol.target.position.set(1, 0, 0);
    e.add(this.luzSol, this.luzSol.target);
    this.luzHemi = new THREE.HemisphereLight(0xcfe3ff, 0x4a3b28, 0.55); e.add(this.luzHemi);
    this.luzNoche = new THREE.PointLight(0xffd9a0, 0, 16, 1.4); this.luzNoche.position.set(-0.6, 2.7, 1.4); e.add(this.luzNoche);
    this.luzLuna = new THREE.DirectionalLight(0x9db8ff, 0); this.luzLuna.position.set(8, 20, -10); e.add(this.luzLuna);

    this._materiales();
    this._terreno();
    this._pozo();
    this._panel();
    this._gabinete();
    this._torre();
    this._tuberias();
    this._cultivos();
    this._nodoClima();
    this._camaraIP();
    this._etiquetas();
    this._camaras();

    this._tPrev = performance.now();
    this._bucle = this._bucle.bind(this);
    this._ro = new ResizeObserver(() => this._redimensionar());
  }

  _materiales() {
    const M = this.M = {};
    M.alu = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 0.9, roughness: 0.32 });
    M.acero = new THREE.MeshStandardMaterial({ color: 0x5b6166, metalness: 0.75, roughness: 0.45 });
    M.negro = new THREE.MeshStandardMaterial({ color: 0x1b1e20, metalness: 0.2, roughness: 0.6 });
    M.gris = new THREE.MeshStandardMaterial({ color: 0xc9cdc8, metalness: 0.05, roughness: 0.6 });
    M.blanco = new THREE.MeshStandardMaterial({ color: 0xf1f1ec, roughness: 0.45 });
    M.amarillo = new THREE.MeshStandardMaterial({ color: 0xe5b33b, roughness: 0.45, metalness: 0.1 });
    M.concreto = new THREE.MeshStandardMaterial({ map: tex(ruidoTextura(256, [150, 148, 140], 40, 600, () => `rgba(90,88,80,1)`), 2), roughness: 0.92 });
    M.piedra = new THREE.MeshStandardMaterial({ map: tex(ruidoTextura(256, [120, 112, 98], 60, 900, () => `rgba(70,64,56,1)`), 3), roughness: 0.95 });
    M.madera = new THREE.MeshStandardMaterial({ map: tex(texMadera(), 1), roughness: 0.8 });
    M.suelo = new THREE.MeshStandardMaterial({ map: tex(ruidoTextura(256, [92, 64, 42], 50, 1500, () => (Math.random() < 0.5 ? "rgba(60,40,26,1)" : "rgba(130,100,70,1)")), 3), roughness: 1 });
    M.suelo2 = M.suelo.clone();
    M.cable = new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.5 });
    M.cableN = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.5 });
    M.vidrioPanel = new THREE.MeshPhysicalMaterial({ map: tex(texPanel(), 1), metalness: 0.2, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.3 });
    M.vidrioPanel.map.repeat.set(1, 1);
    M.transp = new THREE.MeshPhysicalMaterial({ color: 0xf2fbff, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 });
    M.manguera = new THREE.MeshPhysicalMaterial({ color: 0xdff2f7, roughness: 0.12, transparent: true, opacity: 0.38, depthWrite: false, clearcoat: 1, envMapIntensity: 1.4 });
    this.normalAgua = tex(texNormalAgua(), 2, false);
    M.agua = new THREE.MeshPhysicalMaterial({ color: 0x1f7486, roughness: 0.05, metalness: 0, normalMap: this.normalAgua, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.9, envMapIntensity: 1.3, clearcoat: 1 });
    M.aguaTanque = new THREE.MeshPhysicalMaterial({ color: 0x2f9db5, roughness: 0.08, transparent: true, opacity: 0.62, depthWrite: false, envMapIntensity: 1.2 });
    this.flujoTex = tex(texFlujo(), 1, true); this.flujoTex.repeat.set(12, 1);
    M.flujo = new THREE.MeshBasicMaterial({ map: this.flujoTex, transparent: true, opacity: 0, depthWrite: false, color: 0x9be9f5, blending: THREE.AdditiveBlending });
    this.flujoTex2 = this.flujoTex.clone(); this.flujoTex2.needsUpdate = true; this.flujoTex2.repeat.set(12, 1);
    M.flujo2 = new THREE.MeshBasicMaterial({ map: this.flujoTex2, transparent: true, opacity: 0, depthWrite: false, color: 0x9be9f5, blending: THREE.AdditiveBlending });
    M.led = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.2 });
  }

  _terreno() {
    const pasto = tex(texPasto(), 70);
    const suelo = new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshStandardMaterial({ map: pasto, roughness: 1, color: 0x8a9a6a }));
    suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true; this.escena.add(suelo);
    // Losa / patio de trabajo
    const losa = new THREE.Mesh(new THREE.PlaneGeometry(13, 6.4), new THREE.MeshStandardMaterial({ map: tex(ruidoTextura(256, [112, 96, 74], 40, 900, () => "rgba(80,66,50,1)"), 6), roughness: 1, color: 0xb8ab98 }));
    losa.rotation.x = -Math.PI / 2; losa.position.set(1.4, 0.004, 0.2); losa.receiveShadow = true; this.escena.add(losa);
    // Cordillera lejana
    const montes = new THREE.Group();
    const mm = new THREE.MeshStandardMaterial({ color: 0x5d6a5f, roughness: 1, flatShading: true });
    const mn = new THREE.MeshStandardMaterial({ color: 0xeef2f4, roughness: 0.9, flatShading: true });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.random() * 0.15, d = 120 + Math.random() * 30, h = 18 + Math.random() * 32;
      const m = new THREE.Mesh(new THREE.ConeGeometry(18 + Math.random() * 16, h, 5 + Math.floor(Math.random() * 3)), mm);
      m.position.set(Math.cos(a) * d, h / 2 - 2, Math.sin(a) * d); m.rotation.y = Math.random() * 3; montes.add(m);
      if (h > 40) { const n = new THREE.Mesh(new THREE.ConeGeometry((18) * 0.28, h * 0.22, 5), mn); n.position.set(m.position.x, h - 2 - h * 0.11, m.position.z); montes.add(n); }
    }
    this.escena.add(montes);
    // Árboles (molles) alrededor
    const tronco = new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 1 });
    const copa = new THREE.MeshStandardMaterial({ color: 0x3a5226, roughness: 1, flatShading: true });
    [[-10, -9], [-13.5, -2], [11, -9.5], [15, -1], [-7.5, -12.5], [5.5, -13], [17, -6.5], [-17, -7], [-12, 6], [14, 7]].forEach(([x, z]) => {
      const g = new THREE.Group();
      const t = cil(0.12, 0.18, 1.6, tronco, 8); t.position.y = 0.8; g.add(t);
      for (let k = 0; k < 6; k++) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6 + Math.random() * 0.45, 2), copa); s.position.set((Math.random() - 0.5) * 1.1, 2 + Math.random() * 0.8, (Math.random() - 0.5) * 1.1); s.castShadow = true; g.add(s); }
      g.position.set(x, 0, z); g.scale.setScalar(0.85 + Math.random() * 0.35); g.rotation.y = Math.random() * 6; this.escena.add(g);
    });
  }

  _pozo() {
    const g = this.pozo = new THREE.Group(); g.position.set(-4.4, 0, 1.3);
    const R = 0.75, Hp = 0.95;
    // Muro de concreto con una ventana de vidrio al frente (corte para ver la bomba)
    const muro = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Hp, 48, 1, true, Math.PI * 0.35, Math.PI * 1.55), this.M.concreto);
    muro.material = muro.material.clone(); muro.material.side = THREE.DoubleSide;
    muro.position.y = Hp / 2; muro.castShadow = muro.receiveShadow = true; g.add(muro);
    const muroI = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.08, R - 0.08, Hp, 48, 1, true, Math.PI * 0.35, Math.PI * 1.55), this.M.concreto);
    muroI.material = this.M.concreto.clone(); muroI.material.side = THREE.BackSide; muroI.position.y = Hp / 2; g.add(muroI);
    const borde = new THREE.Mesh(new THREE.TorusGeometry(R - 0.04, 0.06, 8, 48), this.M.piedra); borde.rotation.x = Math.PI / 2; borde.position.y = Hp; borde.castShadow = true; g.add(borde);
    const ventana = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.02, R - 0.02, Hp - 0.04, 24, 1, true, -Math.PI * 0.1, Math.PI * 0.45), this.M.transp);
    ventana.position.y = Hp / 2; g.add(ventana);
    const fondo = new THREE.Mesh(new THREE.CircleGeometry(R - 0.08, 32), this.M.piedra); fondo.rotation.x = -Math.PI / 2; fondo.position.y = 0.02; g.add(fondo);
    // Agua
    this.aguaPozo = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.085, R - 0.085, 1, 40), this.M.agua);
    this.aguaPozo.position.y = 0.4; this.aguaPozo.scale.y = 0.8; g.add(this.aguaPozo);
    // Bomba sumergible D1
    const bomba = this.bomba = new THREE.Group();
    const cuerpo = cil(0.1, 0.1, 0.32, new THREE.MeshStandardMaterial({ color: 0x1f3550, metalness: 0.4, roughness: 0.35 })); cuerpo.position.y = 0.22; bomba.add(cuerpo);
    const rejilla = cil(0.105, 0.105, 0.07, this.M.acero); rejilla.position.y = 0.06; bomba.add(rejilla);
    const tapa = cil(0.06, 0.1, 0.05, this.M.acero); tapa.position.y = 0.4; bomba.add(tapa);
    bomba.position.set(0.25, 0, 0.3); g.add(bomba);
    // Burbujas
    const nb = 40, pb = new Float32Array(nb * 3);
    this.burbujas = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(pb, 3)), new THREE.PointsMaterial({ color: 0xe6fbff, size: 0.025, transparent: true, opacity: 0, depthWrite: false }));
    this.burbujasDatos = Array.from({ length: nb }, () => ({ x: 0, y: Math.random(), z: 0, v: 0.2 + Math.random() * 0.3 }));
    g.add(this.burbujas);
    // Tapa con bisagra (media tapa de acero)
    const tapaPozo = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.02, R + 0.02, 0.03, 48, 1, false, Math.PI * 0.6, Math.PI * 0.9), this.M.acero);
    tapaPozo.position.y = Hp + 0.03; tapaPozo.castShadow = true; g.add(tapaPozo);
    this.escena.add(g);
  }

  _panel() {
    const g = this.panelBase = new THREE.Group(); g.position.set(-2.3, 0, -0.6);
    // Bastidor E1 de aluminio y placas mecanizadas E2
    const placa = caja(1.1, 0.03, 0.8, this.M.alu, 0, 0.015, 0); g.add(placa);
    const poste = caja(0.08, 1.25, 0.08, this.M.alu, 0, 0.64, 0); g.add(poste);
    g.add(barra([-0.45, 0.03, -0.3], [0, 1.0, 0], 0.05, this.M.alu), barra([0.45, 0.03, -0.3], [0, 1.0, 0], 0.05, this.M.alu));
    const giro = this.panelGiro = new THREE.Group(); giro.position.y = 1.3; g.add(giro);
    const inclinacion = this.panelInc = new THREE.Group(); giro.add(inclinacion);
    inclinacion.add(caja(0.12, 0.06, 0.12, this.M.alu, 0, -0.02, 0));
    // Panel A1: 1.3 m × 0.62 m (escala de campo)
    const P = this.panel = new THREE.Group(); inclinacion.add(P);
    const marco = caja(1.32, 0.04, 0.66, this.M.alu, 0, 0.03, 0); P.add(marco);
    const vidrio = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.62), this.M.vidrioPanel);
    vidrio.rotation.x = -Math.PI / 2; vidrio.position.y = 0.052; vidrio.receiveShadow = true; // horizontal: alineado con el marco (sin giro en Z)
    this.M.vidrioPanel.map.rotation = 0; P.add(vidrio);
    // Suciedad
    this.polvo = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.62), new THREE.MeshStandardMaterial({ map: tex(lienzo(256, 128, (x) => { for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${150 + Math.random() * 40},${125 + Math.random() * 30},${90},${Math.random() * 0.5})`; x.beginPath(); x.arc(Math.random() * 256, Math.random() * 128, Math.random() * 2.4, 0, 7); x.fill(); } }), 1), transparent: true, opacity: 0, roughness: 1, depthWrite: false }));
    this.polvo.rotation.x = -Math.PI / 2; this.polvo.position.y = 0.054; P.add(this.polvo);
    // Caja de conexiones y cable
    P.add(caja(0.12, 0.03, 0.08, this.M.negro, 0, 0.0, -0.18));
    // Limpiaparabrisas (escobilla) — idea de la hoja de requisitos
    const L = this.limpia = new THREE.Group();
    L.add(caja(1.36, 0.025, 0.03, this.M.alu, 0, 0.075, 0), caja(1.3, 0.02, 0.012, this.M.negro, 0, 0.058, 0));
    const guiaI = caja(0.02, 0.03, 0.66, this.M.acero, -0.67, 0.05, 0), guiaD = guiaI.clone(); guiaD.position.x = 0.67;
    P.add(guiaI, guiaD, L);
    L.position.z = -0.3;
    // Servo del seguidor
    giro.add(caja(0.1, 0.08, 0.06, this.M.negro, 0.06, -0.06, 0));
    this.escena.add(g);
  }

  _gabinete() {
    const g = this.gab = new THREE.Group(); g.position.set(-0.55, 0, -0.35);
    g.add(caja(0.07, 1.1, 0.07, this.M.acero, 0, 0.55, -0.12));
    const W = 0.56, H = 0.78, D = 0.3, y0 = 1.0;
    const cuerpo = caja(W, H, D, this.M.gris, 0, y0 + H / 2, 0); g.add(cuerpo);
    // Interior visible por la puerta transparente
    const fondoI = caja(W - 0.04, H - 0.04, 0.01, new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.7 }), 0, y0 + H / 2, D / 2 - 0.01);
    g.add(fondoI);
    const z = D / 2 + 0.002;
    g.add(caja(W - 0.08, 0.02, 0.025, this.M.alu, 0, y0 + H - 0.16, z));                                     // riel DIN
    const mppt = caja(0.18, 0.12, 0.05, new THREE.MeshStandardMaterial({ color: 0x2f7d4c, roughness: 0.4 }), -0.12, y0 + H - 0.16, z + 0.02); g.add(mppt);
    const bat = caja(0.2, 0.13, 0.06, new THREE.MeshStandardMaterial({ color: 0xe4a23a, roughness: 0.45 }), 0.12, y0 + H - 0.17, z + 0.025); g.add(bat);
    const esp = caja(0.16, 0.08, 0.012, new THREE.MeshStandardMaterial({ color: 0x1d4f9a, roughness: 0.35, metalness: 0.2 }), -0.1, y0 + H / 2 - 0.02, z + 0.01); g.add(esp);
    g.add(caja(0.05, 0.035, 0.012, this.M.acero, -0.13, y0 + H / 2 - 0.02, z + 0.02));                     // módulo WiFi
    g.add(caja(0.12, 0.07, 0.03, new THREE.MeshStandardMaterial({ color: 0x2b2b2b }), 0.12, y0 + H / 2 - 0.02, z + 0.015)); // MOSFET
    // Frentes rotulados de los componentes
    const fMppt = placa(0.18, 0.12, 360, (x, W, H) => { x.fillStyle = "#2f7d4c"; x.fillRect(0, 0, W, H); x.fillStyle = "#1d4d2f"; x.fillRect(0, H * 0.72, W, H * 0.28); x.fillStyle = "#0b1a10"; x.fillRect(W * 0.08, H * 0.12, W * 0.42, H * 0.32); x.fillStyle = "#7dffb2"; x.font = `bold ${H * 0.16}px monospace`; x.fillText("13.3V", W * 0.11, H * 0.35); x.fillStyle = "#e9f5ec"; x.font = `bold ${H * 0.11}px sans-serif`; x.fillText("EPEVER", W * 0.56, H * 0.24); x.font = `${H * 0.085}px sans-serif`; x.fillText("Tracer 1210AN", W * 0.56, H * 0.38); x.fillText("MPPT 10A", W * 0.56, H * 0.5); ["PV", "BAT", "LOAD"].forEach((t, i) => { x.fillStyle = "#c7d0c9"; x.fillRect(W * (0.1 + i * 0.3), H * 0.78, W * 0.2, H * 0.14); x.fillStyle = "#e9f5ec"; x.fillText(t, W * (0.12 + i * 0.3), H * 0.74); }); });
    fMppt.position.set(-0.12, y0 + H - 0.16, z + 0.046); g.add(fMppt);
    const fBat = placa(0.2, 0.13, 360, (x, W, H) => { x.fillStyle = "#1f2327"; x.fillRect(0, 0, W, H); x.fillStyle = "#e4a23a"; x.fillRect(0, 0, W, H * 0.22); x.fillStyle = "#1f2327"; x.font = `bold ${H * 0.15}px sans-serif`; x.fillText("LiFePO4", W * 0.06, H * 0.17); x.fillStyle = "#f2f2f2"; x.font = `bold ${H * 0.2}px sans-serif`; x.fillText("12.8V 6Ah", W * 0.06, H * 0.52); x.font = `${H * 0.1}px sans-serif`; x.fillStyle = "#b8bcc0"; x.fillText("con BMS · 2000+ ciclos", W * 0.06, H * 0.72); x.fillStyle = "#c33"; x.fillRect(W * 0.78, H * 0.82, W * 0.08, H * 0.1); x.fillStyle = "#222"; x.fillRect(W * 0.88, H * 0.82, W * 0.08, H * 0.1); });
    fBat.position.set(0.12, y0 + H - 0.17, z + 0.056); g.add(fBat);
    const fEsp = placa(0.16, 0.08, 320, (x, W, H) => { x.fillStyle = "#123e7a"; x.fillRect(0, 0, W, H); x.fillStyle = "#c9ced4"; x.fillRect(W * 0.04, H * 0.18, W * 0.3, H * 0.64); x.fillStyle = "#2a2a2a"; x.fillRect(W * 0.08, H * 0.26, W * 0.22, H * 0.48); x.fillStyle = "#d8d8d8"; x.font = `bold ${H * 0.16}px sans-serif`; x.fillText("ESP32", W * 0.42, H * 0.42); x.font = `${H * 0.12}px sans-serif`; x.fillText("DevKit V1", W * 0.42, H * 0.62); x.fillStyle = "#d4af37"; for (let i = 0; i < 15; i++) { x.fillRect(W * (0.38 + i * 0.04), H * 0.04, W * 0.02, H * 0.08); x.fillRect(W * (0.38 + i * 0.04), H * 0.88, W * 0.02, H * 0.08); } });
    fEsp.position.set(-0.1, y0 + H / 2 - 0.02, z + 0.017); g.add(fEsp);
    // Marco de la puerta
    const mp = new THREE.MeshStandardMaterial({ color: 0xbfc4c0, roughness: 0.5 });
    [[0, H / 2 - 0.012, W - 0.02, 0.022], [0, -H / 2 + 0.012, W - 0.02, 0.022]].forEach(([dx, dy, w, h]) => g.add(caja(w, h, 0.02, mp, dx, y0 + H / 2 + dy, D / 2 + 0.06)));
    [[-W / 2 + 0.02, 0], [W / 2 - 0.02, 0]].forEach(([dx]) => g.add(caja(0.022, H - 0.02, 0.02, mp, dx, y0 + H / 2, D / 2 + 0.06)));
    g.add(caja(0.02, 0.09, 0.03, this.M.negro, W / 2 - 0.045, y0 + H / 2, D / 2 + 0.075));                // manija
    g.add(caja(0.05, 0.08, 0.04, new THREE.MeshStandardMaterial({ color: 0x222222 }), 0.18, y0 + 0.17, z + 0.02)); // fusible
    g.add(caja(0.2, 0.06, 0.03, new THREE.MeshStandardMaterial({ color: 0x3c3f44 }), -0.08, y0 + 0.16, z + 0.015)); // borneras
    // Puerta de acrílico, bisagra, OLED y LEDs
    const puerta = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, H - 0.02, 0.008), this.M.transp); puerta.position.set(0, y0 + H / 2, D / 2 + 0.06); g.add(puerta);
    // OLED (textura dinámica)
    this.oledCanvas = lienzo(256, 128, () => {}); this.oledTex = new THREE.CanvasTexture(this.oledCanvas); this.oledTex.colorSpace = THREE.SRGBColorSpace;
    const oled = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.095), new THREE.MeshBasicMaterial({ map: this.oledTex, toneMapped: false }));
    oled.position.set(-0.11, y0 + 0.27, D / 2 + 0.066); g.add(oled);
    g.add(caja(0.21, 0.115, 0.01, this.M.negro, -0.11, y0 + 0.27, D / 2 + 0.06));
    this.leds = {};
    [["sol", 0xffb020, 0.06], ["bomba", 0x36e07a, 0.13], ["wifi", 0x3aa0ff, 0.2]].forEach(([k, c, dx]) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 8), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.1, toneMapped: false }));
      m.position.set(dx, y0 + 0.27, D / 2 + 0.07); g.add(m); this.leds[k] = m;
    });
    // Antena WiFi
    const ant = cil(0.008, 0.012, 0.22, this.M.negro, 8); ant.position.set(W / 2 - 0.05, y0 + H + 0.11, 0); g.add(ant);
    // Techo protector
    g.add(caja(W + 0.12, 0.02, D + 0.16, this.M.acero, 0, y0 + H + 0.03, 0.04));
    // Prensaestopas abajo
    for (let i = 0; i < 4; i++) { const pe = cil(0.018, 0.018, 0.04, this.M.negro, 10); pe.position.set(-0.15 + i * 0.1, y0 - 0.02, 0); g.add(pe); }
    this.escena.add(g);
    this._dibujarOled({ p: 0, q: 0, nivel: 0 });
  }

  _torre() {
    const g = this.torre = new THREE.Group(); g.position.set(1.4, 0, -0.75);
    const h = 2.0, a = 0.55, b = 0.42;
    const pies = [[-a, -a], [a, -a], [a, a], [-a, a]];
    pies.forEach(([x, z]) => g.add(barra([x, 0, z], [x * b / a, h, z * b / a], 0.06, this.M.acero)));
    for (let k = 0; k < 3; k++) {
      const y1 = (h / 3) * k + 0.05, y2 = (h / 3) * (k + 1);
      const s1 = lerp(a, b, y1 / h), s2 = lerp(a, b, y2 / h);
      [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]].forEach(([p, q]) => {
        g.add(barra([p[0] * s1, y1, p[1] * s1], [q[0] * s2, y2, q[1] * s2], 0.025, this.M.acero));
        g.add(barra([q[0] * s1, y1, q[1] * s1], [p[0] * s2, y2, p[1] * s2], 0.025, this.M.acero));
        g.add(barra([p[0] * s2, y2, p[1] * s2], [q[0] * s2, y2, q[1] * s2], 0.035, this.M.acero));
      });
    }
    g.add(caja(1.05, 0.05, 1.05, this.M.madera, 0, h + 0.025, 0));
    pies.forEach(([x, z]) => g.add(caja(0.2, 0.04, 0.2, this.M.concreto, x, 0.02, z)));
    // Tanque D3 transparente
    const R = 0.42, Ht = 0.85, yT = h + 0.05;
    this.tanqueY = yT; this.tanqueH = Ht;
    const tq = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Ht, 48, 1, true), this.M.transp); tq.position.y = yT + Ht / 2; g.add(tq);
    const tapa = cil(R + 0.01, R + 0.01, 0.03, new THREE.MeshPhysicalMaterial({ color: 0x2d6ea3, roughness: 0.3, clearcoat: 1 }), 40); tapa.position.y = yT + Ht + 0.015; g.add(tapa);
    const base = cil(R + 0.01, R + 0.01, 0.025, new THREE.MeshPhysicalMaterial({ color: 0xdcecf2, roughness: 0.1, transparent: true, opacity: 0.35 }), 40); base.position.y = yT + 0.012; g.add(base);
    [0.25, 0.55, 0.8].forEach((f) => { const anillo = new THREE.Mesh(new THREE.TorusGeometry(R + 0.005, 0.008, 6, 48), this.M.transp); anillo.rotation.x = Math.PI / 2; anillo.position.y = yT + Ht * f; g.add(anillo); });
    this.aguaTanque = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.012, R - 0.012, 1, 48), this.M.aguaTanque);
    this.aguaTanque.position.y = yT + 0.02; g.add(this.aguaTanque);
    this.superficieTanque = new THREE.Mesh(new THREE.CircleGeometry(R - 0.012, 48), new THREE.MeshPhysicalMaterial({ color: 0x4fb8cc, roughness: 0.03, normalMap: this.normalAgua, normalScale: new THREE.Vector2(0.5, 0.5), transparent: true, opacity: 0.85, clearcoat: 1 }));
    this.superficieTanque.rotation.x = -Math.PI / 2; g.add(this.superficieTanque);
    // Flotadores C2 en varilla
    { const varilla = cil(0.008, 0.008, Ht - 0.06, this.M.acero, 8); varilla.position.set(R - 0.1, yT + Ht / 2, 0); g.add(varilla); }
    this.flotadores = [0.86, 0.3].map((f) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), new THREE.MeshStandardMaterial({ color: 0xf5f5f0, roughness: 0.35, emissive: 0xe8b04b, emissiveIntensity: 0 })); m.position.set(R - 0.1, yT + Ht * f, 0); m.userData.f = f; g.add(m); return m; });
    // Sensor láser VL53L0X en la tapa
    g.add(caja(0.05, 0.03, 0.04, this.M.negro, -0.15, yT + Ht + 0.045, 0));
    this.laser = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 1, 6), new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.35, toneMapped: false }));
    g.add(this.laser);
    // Chorro de entrada
    this.chorro = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 1, 10, 1, true), new THREE.MeshBasicMaterial({ map: this.flujoTex, color: 0xbff4ff, transparent: true, opacity: 0, depthWrite: false }));
    this.chorro.position.set(-0.2, 0, 0.1); g.add(this.chorro);
    // Escalera
    for (let k = 0; k < 8; k++) g.add(caja(0.3, 0.02, 0.02, this.M.acero, 0, 0.2 + k * 0.24, a * 0.98 - k * 0.016));
    this.escena.add(g);
  }

  _tuberias() {
    const tP = this.pozo.position, tT = this.torre.position;
    const yT = this.tanqueY + this.tanqueH + 0.1;
    // Impulsión: bomba -> borde del pozo -> caudalímetro C1 -> torre -> tanque
    const imp = [
      [tP.x + 0.25, 0.45, tP.z + 0.3], [tP.x + 0.25, 1.1, tP.z + 0.3], [tP.x + 0.95, 1.1, tP.z + 0.3], [tP.x + 0.95, 0.08, tP.z + 0.3],
      [-2.6, 0.08, tP.z + 0.3], [-2.6, 0.08, 0.55], [tT.x - 0.65, 0.08, 0.55], [tT.x - 0.65, 0.08, tT.z], [tT.x - 0.65, yT, tT.z], [tT.x - 0.2, yT, tT.z + 0.1], [tT.x - 0.2, yT - 0.12, tT.z + 0.1],
    ];
    const t1 = tuberia(imp, 0.028);
    this.escena.add(Object.assign(new THREE.Mesh(t1.geo, this.M.manguera), { renderOrder: 2 }));
    this.flujoImp = new THREE.Mesh(tuberia(imp, 0.017).geo, this.M.flujo); this.flujoImp.renderOrder = 3; this.escena.add(this.flujoImp);
    this.largoImp = t1.largo;
    // Caudalímetro C1
    const c1 = this.caudalimetro = new THREE.Group(); c1.position.set(-1.6, 0.08, 0.55);
    const cuerpoC1 = cil(0.045, 0.045, 0.16, new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.4 }), 20); cuerpoC1.rotation.z = Math.PI / 2; c1.add(cuerpoC1);
    const cabC1 = cil(0.035, 0.035, 0.06, new THREE.MeshStandardMaterial({ color: 0x2a2a2a }), 16); cabC1.position.y = 0.05; c1.add(cabC1);
    this.escena.add(c1);
    // Bajada por gravedad: tanque -> válvulas D2 -> dos ramales de goteo D4
    const xv = 2.9, zv = 0.55;
    const baj = [[tT.x + 0.2, this.tanqueY + 0.04, tT.z + 0.1], [tT.x + 0.2, this.tanqueY - 0.15, tT.z + 0.1], [tT.x + 0.62, this.tanqueY - 0.15, tT.z + 0.1], [tT.x + 0.62, 0.08, tT.z + 0.1], [xv - 0.4, 0.08, tT.z + 0.1], [xv - 0.4, 0.08, zv], [xv, 0.08, zv]];
    const t2 = tuberia(baj, 0.028);
    this.escena.add(Object.assign(new THREE.Mesh(t2.geo, this.M.manguera), { renderOrder: 2 }));
    this.flujoBaj = new THREE.Mesh(tuberia(baj, 0.017).geo, this.M.flujo2); this.flujoBaj.renderOrder = 3; this.escena.add(this.flujoBaj);
    // Válvulas motorizadas D2
    this.valvulas = [];
    [[xv + 0.15, zv - 0.0], [xv + 0.15, zv + 1.0]].forEach(([x, z], i) => {
      const v = new THREE.Group(); v.position.set(x, 0.08, z);
      const cuerpo = cil(0.04, 0.04, 0.12, new THREE.MeshStandardMaterial({ color: 0xb9bcbf, metalness: 0.8, roughness: 0.3 }), 16); cuerpo.rotation.z = Math.PI / 2; v.add(cuerpo);
      const act = caja(0.11, 0.1, 0.1, this.M.amarillo, 0, 0.1, 0); v.add(act);
      const ind = caja(0.07, 0.012, 0.016, this.M.negro, 0, 0.158, 0); v.add(ind);
      this.valvulas.push({ g: v, ind, abierta: 0 }); this.escena.add(v);
    });
    const mani = [[xv, 0.08, zv], [xv + 0.08, 0.08, zv], [xv + 0.08, 0.08, zv + 1.0], [xv + 0.1, 0.08, zv + 1.0]];
    this.escena.add(new THREE.Mesh(tuberia(mani, 0.026).geo, this.M.manguera));
    // Cables eléctricos (12 V): panel -> gabinete -> bomba
    const gp = this.gab.position;
    const cab1 = [[-2.3, 1.2, -0.5], [-2.3, 0.04, -0.4], [gp.x, 0.04, -0.4], [gp.x, 0.95, gp.z - 0.12]];
    const cab2 = [[gp.x + 0.05, 0.95, gp.z - 0.1], [gp.x + 0.05, 0.03, gp.z + 0.4], [tP.x + 0.85, 0.03, tP.z + 0.15], [tP.x + 0.85, 1.0, tP.z + 0.15], [tP.x + 0.28, 1.0, tP.z + 0.15], [tP.x + 0.28, 0.45, tP.z + 0.28]];
    this.escena.add(new THREE.Mesh(tuberia(cab1, 0.012, 0.06).geo, this.M.cable), new THREE.Mesh(tuberia(cab2, 0.012, 0.06).geo, this.M.cable));
    // Cables de datos (sensores) en negro
    const cd = [[gp.x + 0.2, 0.95, gp.z], [gp.x + 0.2, 0.03, gp.z + 0.2], [tT.x - 0.5, 0.03, tT.z + 0.2], [tT.x - 0.5, this.tanqueY + this.tanqueH, tT.z + 0.2]];
    this.escena.add(new THREE.Mesh(tuberia(cd, 0.008, 0.05).geo, this.M.cableN));
  }

  _cultivos() {
    this.camas = []; this.plantas = []; this.goteros = [];
    const xs = 3.35, largo = 3.2;
    // Hoja curva (casquete de esfera) que se abre hacia afuera: lechuga y hojas de tomate
    const hojaGeo = new THREE.SphereGeometry(0.11, 14, 10, -Math.PI * 0.32, Math.PI * 0.64, 0, Math.PI * 0.42);
    hojaGeo.rotateX(-Math.PI / 2); hojaGeo.scale(0.75, 1, 1.25); hojaGeo.translate(0, 0.11, 0);
    const foliolo = new THREE.SphereGeometry(0.05, 10, 8, -Math.PI * 0.35, Math.PI * 0.7, 0, Math.PI * 0.45);
    foliolo.rotateX(-Math.PI / 2); foliolo.scale(0.6, 1, 1.3); foliolo.translate(0, 0.05, 0);
    [0.55, 1.55].forEach((z, i) => {
      const cama = new THREE.Group(); cama.position.set(xs + largo / 2, 0, z);
      const H = 0.28, W = 0.72;
      [[0, W / 2], [0, -W / 2]].forEach(([x, zz]) => cama.add(caja(largo, H, 0.05, this.M.madera, x, H / 2, zz)));
      [[largo / 2, 0], [-largo / 2, 0]].forEach(([x]) => cama.add(caja(0.05, H, W, this.M.madera, x, H / 2, 0)));
      const tierra = new THREE.Mesh(new THREE.BoxGeometry(largo - 0.05, 0.04, W - 0.05), i === 0 ? this.M.suelo : this.M.suelo2);
      tierra.position.y = H - 0.03; tierra.receiveShadow = true; cama.add(tierra);
      // Línea de goteo
      const linea = cil(0.01, 0.01, largo - 0.1, this.M.cableN, 8); linea.rotation.z = Math.PI / 2; linea.position.set(0, H + 0.005, -0.05); cama.add(linea);
      const conex = [[-largo / 2 - 0.42, 0.08, -0.05], [-largo / 2 - 0.1, 0.08, -0.05], [-largo / 2 - 0.1, H + 0.005, -0.05], [-largo / 2 + 0.05, H + 0.005, -0.05]];
      cama.add(new THREE.Mesh(tuberia(conex, 0.012, 0.05).geo, this.M.cableN));
      const mat = new THREE.MeshStandardMaterial({ color: 0x2f7a2a, roughness: 0.55, side: THREE.DoubleSide });
      const matClaro = new THREE.MeshStandardMaterial({ color: 0x8fc15a, roughness: 0.5, side: THREE.DoubleSide });
      const n = 7;
      for (let k = 0; k < n; k++) {
        const x = -largo / 2 + 0.3 + k * ((largo - 0.6) / (n - 1));
        const p = new THREE.Group(); p.position.set(x, H, 0.06);
        if (i === 0) { // lechuga: roseta de hojas curvas, las internas más claras
          for (let h = 0; h < 14; h++) {
            const capa = h < 6 ? 0 : h < 11 ? 1 : 2;
            const hoja = new THREE.Mesh(hojaGeo, capa === 2 ? matClaro : mat);
            const ang = (h / (capa === 0 ? 6 : capa === 1 ? 5 : 3)) * Math.PI * 2 + capa * 0.5;
            hoja.rotation.set(0, ang, 0, "YXZ"); hoja.rotateX(-(1.15 - capa * 0.35));
            hoja.scale.setScalar(1 - capa * 0.22); hoja.position.y = 0.01 + capa * 0.012;
            hoja.castShadow = true; p.add(hoja);
          }
        } else {       // tomate: tallo con tutor, hojas compuestas y frutos
          const tutor = cil(0.007, 0.007, 0.8, this.M.madera, 6); tutor.position.set(0.045, 0.4, 0); p.add(tutor);
          const tallo = cil(0.008, 0.012, 0.62, new THREE.MeshStandardMaterial({ color: 0x46702a, roughness: 0.8 }), 6); tallo.position.y = 0.31; p.add(tallo);
          for (let h = 0; h < 7; h++) {
            const rama = new THREE.Group(); rama.position.y = 0.1 + h * 0.075; rama.rotation.y = h * 2.4;
            for (let f = 0; f < 4; f++) { const fo = new THREE.Mesh(foliolo, mat); fo.position.set(0, -f * 0.004, f * 0.035); fo.rotation.set(-0.25 - f * 0.12, f % 2 ? 0.6 : -0.6, 0); fo.scale.setScalar(1 - f * 0.12); fo.castShadow = true; rama.add(fo); }
            rama.rotateX(-0.6); p.add(rama);
          }
          for (let f = 0; f < 3; f++) { const fr = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 10), new THREE.MeshStandardMaterial({ color: f === 2 ? 0x6fa040 : 0xc23a2a, roughness: 0.25 })); fr.position.set(0.045 * Math.cos(f * 2), 0.18 + f * 0.1, 0.045 * Math.sin(f * 2)); p.add(fr); }
        }
        cama.add(p); this.plantas.push({ g: p, zona: i, mat, matClaro, fase: Math.random() * 6 });
        const got = new THREE.Vector3(x, H + 0.0, -0.05); this.goteros.push({ zona: i, pos: got, cama });
      }
      // Sonda C3
      const sonda = new THREE.Group(); sonda.position.set(-0.2, H, 0.2);
      sonda.add(caja(0.025, 0.14, 0.008, new THREE.MeshStandardMaterial({ color: 0x1f2b6b }), 0, 0.03, 0));
      sonda.add(caja(0.03, 0.03, 0.012, this.M.negro, 0, 0.11, 0));
      cama.add(sonda);
      this.camas.push(cama); this.escena.add(cama);
    });
    // Gotas (instanciadas)
    const nG = 60;
    this.gotas = new THREE.InstancedMesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshPhysicalMaterial({ color: 0xbff0ff, roughness: 0.05, transparent: true, opacity: 0.9, clearcoat: 1 }), nG);
    this.gotasDatos = Array.from({ length: nG }, () => ({ v: false, y: 0, x: 0, z: 0, vel: 0, piso: 0 }));
    this.escena.add(this.gotas);
    this._dummy = new THREE.Object3D();
  }

  _nodoClima() {
    const g = new THREE.Group(); g.position.set(7.2, 0, 2.6);
    g.add(caja(0.05, 1.7, 0.05, this.M.alu, 0, 0.85, 0));
    for (let k = 0; k < 7; k++) { const d = cil(0.13 - k * 0.004, 0.14 - k * 0.004, 0.018, this.M.blanco, 32); d.position.y = 1.45 + k * 0.035; g.add(d); }
    g.add(caja(0.14, 0.1, 0.08, this.M.blanco, 0, 1.25, 0.06));
    this.nodoClima = g; this.escena.add(g);
  }

  _camaraIP() {
    const g = new THREE.Group(); g.position.set(7.4, 0, -0.35);
    g.add(caja(0.05, 1.9, 0.05, this.M.alu, 0, 0.95, 0));
    const cab = new THREE.Group(); cab.position.y = 1.95; g.add(cab);
    cab.add(caja(0.12, 0.09, 0.16, this.M.blanco, 0, 0, 0));
    const lente = cil(0.025, 0.025, 0.03, this.M.negro, 16); lente.rotation.x = Math.PI / 2; lente.position.z = 0.09; cab.add(lente);
    cab.lookAt(new THREE.Vector3(4.6 - 7.4, 0.22 - 1.95, 1.1 + 0.35).add(new THREE.Vector3(7.4, 1.95, -0.35)));
    this.camIP = g; this.escena.add(g);
  }

  _etiquetas() {
    this.etqs = [];
    const add = (cod, nombre, obj, off, tipo = "a", detalle = false) => {
      const el = document.createElement("div"); el.className = "etq " + tipo; el.innerHTML = `<b>${cod}</b><span>${nombre}</span><i></i>`;
      const o = new CSS2DObject(el); o.position.copy(off); obj.add(o); this.etqs.push({ o, el, cod, detalle });
    };
    add("A1", "Panel solar", this.panel, new THREE.Vector3(0, 0.35, 0));
    add("E1", "Bastidor", this.panelBase, new THREE.Vector3(0.6, 0.5, 0), "e", true);
    add("B5", "Gabinete IP65", this.gab, new THREE.Vector3(0, 1.98, 0), "b");
    add("A2", "MPPT", this.gab, new THREE.Vector3(-0.45, 1.62, 0.2), "a", true);
    add("A3", "Batería", this.gab, new THREE.Vector3(0.45, 1.62, 0.2), "a", true);
    add("B1", "ESP32", this.gab, new THREE.Vector3(-0.45, 1.35, 0.2), "b", true);
    add("D1", "Bomba sumergida", this.pozo, new THREE.Vector3(0.3, 1.35, 0.4), "d");
    add("C1", "Caudalímetro", this.caudalimetro, new THREE.Vector3(0, 0.3, 0), "c");
    add("D3", "Tanque elevado", this.torre, new THREE.Vector3(0, 3.15, 0), "d");
    add("C2", "Flotadores", this.torre, new THREE.Vector3(0.62, 2.55, 0), "c", true);
    add("D2", "Válvulas de zona", this.valvulas[0].g, new THREE.Vector3(0, 0.38, 0.5), "d");
    add("D4", "Goteo", this.camas[1], new THREE.Vector3(1.2, 0.8, 0), "d");
    add("C3", "Sondas de humedad", this.camas[0], new THREE.Vector3(-0.2, 0.6, 0.2), "c");
    add("C4", "Nodo de clima", this.nodoClima, new THREE.Vector3(0, 1.95, 0), "c");
    add("CAM", "ESP32-CAM", this.camIP, new THREE.Vector3(0, 2.25, 0), "e");
  }

  _camaras() {
    this.presets = {
      orbital: { pos: [-5.6, 3.9, 8.6], tgt: [0.4, 0.9, 0.3] },
      panel: { pos: [-3.6, 2.6, 2.2], tgt: [-2.3, 1.2, -0.6] },
      tablero: { pos: [-0.5, 1.6, 1.25], tgt: [-0.55, 1.35, -0.3] },
      tanque: { pos: [3.4, 3.4, 2.8], tgt: [1.4, 2.4, -0.75] },
      cultivo: { pos: [4.3, 1.3, 3.6], tgt: [4.9, 0.3, 1.0] },
    };
    // Cámara ESP32-CAM: mira las camas de cultivo
    this.camCultivo.position.set(7.35, 1.92, -0.25);
    this.camCultivo.lookAt(4.6, 0.22, 1.1);
  }

  /* ---------------- API pública ---------------- */
  montar(contenedor, modo = "orbital") {
    this.modo = modo;
    this.contenedor = contenedor;
    contenedor.prepend(this.renderer.domElement);
    if (modo === "orbital") contenedor.appendChild(this.etiquetas.domElement); else this.etiquetas.domElement.remove();
    this.controles.enabled = modo === "orbital";
    this._ro.disconnect(); this._ro.observe(contenedor);
    this._redimensionar();
    if (!this.montado) { this.montado = true; this._tPrev = performance.now(); requestAnimationFrame(this._bucle); }
  }
  desmontar() { this.montado = false; this._ro.disconnect(); this.renderer.domElement.remove(); this.etiquetas.domElement.remove(); }
  actualizar(e) { this.estado = e; }
  setEtiquetas(v) { this.etiquetas.domElement.style.display = v ? "" : "none"; }
  onCuadroCultivo(cb) { this.callbacksCultivo.push(cb); }
  setCamara(nombre) {
    if (this._recorrido) { this._recorrido.kill(); this._recorrido = null; }
    if (nombre === "recorrido") { this._iniciarRecorrido(); return; }
    const p = this.presets[nombre] || this.presets.orbital;
    gsap.to(this.cam.position, { x: p.pos[0], y: p.pos[1], z: p.pos[2], duration: 1.8, ease: "power3.inOut" });
    gsap.to(this.controles.target, { x: p.tgt[0], y: p.tgt[1], z: p.tgt[2], duration: 1.8, ease: "power3.inOut" });
  }
  _iniciarRecorrido() {
    const ruta = ["orbital", "panel", "tablero", "tanque", "cultivo"].map((k) => this.presets[k]);
    const tl = gsap.timeline({ repeat: -1 });
    ruta.concat([ruta[0]]).forEach((p, i) => {
      tl.to(this.cam.position, { x: p.pos[0], y: p.pos[1], z: p.pos[2], duration: 4, ease: "sine.inOut" }, i * 6);
      tl.to(this.controles.target, { x: p.tgt[0], y: p.tgt[1], z: p.tgt[2], duration: 4, ease: "sine.inOut" }, i * 6);
    });
    this._recorrido = tl;
  }

  _redimensionar() {
    if (!this.contenedor) return;
    const w = this.contenedor.clientWidth, h = this.contenedor.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.etiquetas.setSize(w, h);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.camCultivo.aspect = w / h; this.camCultivo.updateProjectionMatrix();
  }

  /* ---------------- Bucle ---------------- */
  _bucle() {
    if (!this.montado) return;
    requestAnimationFrame(this._bucle);
    const ahoraB = performance.now(); const dt = Math.min(0.05, (ahoraB - this._tPrev) / 1000); this._tPrev = ahoraB;
    if (this.modo === "cultivo") { this._acum = (this._acum || 0) + dt; if (this._acum < 1 / 24) return; this._acum = 0; }
    this.t += dt;
    this._animar(dt);
    if (this.modo === "orbital") {
      this.controles.update();
      this.renderer.render(this.escena, this.cam);
      this.etiquetas.render(this.escena, this.cam);
    } else {
      this.renderer.render(this.escena, this.camCultivo);
      for (const cb of this.callbacksCultivo) cb(this.renderer.domElement);
    }
  }

  _animar(dt) {
    const e = this.estado;
    if (!e) return;
    const t = this.t;
    /* Sol, cielo y luz */
    const el = e.sol?.elev ?? 45, az = e.sol?.azim ?? 0;
    const ce = Math.cos(el * rad);
    this.solDir.set(-Math.sin(az * rad) * ce, Math.sin(el * rad), Math.cos(az * rad) * ce).normalize();
    const u = this.cielo.material.uniforms;
    u.sunPosition.value.copy(this.solDir);
    u.time.value = t;
    const clima = e.sol?.clima || "soleado";
    const nub = clima === "nublado" ? 0.85 : clima === "garua" ? 0.65 : 0.22;
    u.cloudCoverage.value = lerp(u.cloudCoverage.value, nub, dt);
    u.turbidity.value = clima === "soleado" ? 3 : 8;
    const dia = clamp((el + 4) / 14, 0, 1);
    const fNub = clima === "nublado" ? 0.35 : clima === "garua" ? 0.55 : 1;
    this.luzSol.position.copy(this.solDir).multiplyScalar(30).add(this.luzSol.target.position);
    this.luzSol.intensity = 4.2 * clamp(Math.sin(Math.max(el, 0) * rad) * 1.6, 0, 1) * fNub;
    this.luzSol.color.setHSL(0.1, 0.6, lerp(0.62, 0.92, clamp(el / 40, 0, 1)));
    this.luzHemi.intensity = lerp(0.2, 0.55, dia) * (clima === "soleado" ? 1 : 1.3);
    this.luzHemi.color.setRGB(lerp(0.45, 0.81, dia), lerp(0.55, 0.89, dia), 1);
    this.luzLuna.intensity = (1 - dia) * 0.9;
    this.renderer.toneMappingExposure = lerp(0.55, 0.5, dia);
    this.estrellas.material.opacity = clamp(1 - dia * 1.6, 0, 1) * 0.9;
    this.escena.fog.color.setRGB(lerp(0.03, 0.55, dia), lerp(0.05, 0.64, dia), lerp(0.08, 0.74, dia));
    this.escena.fog.density = clima === "garua" ? 0.022 : clima === "nublado" ? 0.01 : 0.0045;
    this.luzNoche.intensity = (1 - dia) * 9;
    const ue = this._ultimoEnv;
    if (Math.abs(ue.el - el) > 2.5 || Math.abs(ue.az - az) > 6 || Math.abs(ue.nub - nub) > 0.1) {
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.cieloEnv, 0.02);
      this.escena.environment = this.envRT.texture;
      this.escena.environmentIntensity = lerp(0.1, 0.65, dia);
      this._ultimoEnv = { el, az, nub };
    }

    /* Panel: orientación, suciedad y limpiaparabrisas */
    const inc = e.panel?.inclinacion ?? 12, azP = e.panel?.azimut ?? 0;
    this.panelGiro.rotation.y = lerp(this.panelGiro.rotation.y, -azP * rad, dt * 1.5);
    this.panelInc.rotation.x = lerp(this.panelInc.rotation.x, inc * rad, dt * 1.5);
    this.suciedadVis = lerp(this.suciedadVis, e.panel?.suciedad ?? 0, dt * 2);
    this.polvo.material.opacity = clamp(this.suciedadVis * 1.9, 0, 0.85);
    if (e.panel?.limpiando) { this.limpiaPos += dt * 1.6; this.limpia.position.z = Math.sin(this.limpiaPos) * 0.3; }
    else this.limpia.position.z = lerp(this.limpia.position.z, -0.3, dt * 2);

    /* Bomba, pozo y burbujas */
    const on = !!e.bomba?.on, q = e.agua?.caudal ?? 0;
    this.pozoVis = lerp(this.pozoVis, clamp((e.agua?.pozo ?? 85) / 100, 0.02, 1), dt);
    const hA = 0.85 * this.pozoVis;
    this.aguaPozo.scale.y = hA; this.aguaPozo.position.y = 0.03 + hA / 2;
    this.normalAgua.offset.set(t * 0.02, t * 0.013);
    const pb = this.burbujas.geometry.attributes.position;
    this.burbujas.material.opacity = on && q > 0.1 ? 0.8 : lerp(this.burbujas.material.opacity, 0, dt * 3);
    this.burbujasDatos.forEach((b, i) => {
      b.y += b.v * dt * (on ? 1 : 0.2);
      if (b.y > hA) { b.y = 0.15; b.x = 0.25 + (Math.random() - 0.5) * 0.15; b.z = 0.3 + (Math.random() - 0.5) * 0.15; }
      pb.setXYZ(i, b.x, b.y, b.z);
    });
    pb.needsUpdate = true;
    this.bomba.position.x = 0.25 + (on ? Math.sin(t * 90) * 0.0015 : 0);

    /* Flujo en tuberías */
    const vel = q * 0.25;
    this.flujoTex.offset.x -= vel * dt;
    this.M.flujo.opacity = lerp(this.M.flujo.opacity, on && q > 0.1 ? 0.95 : 0, dt * 3);
    const salida = e.agua?.salida ?? 0;
    this.flujoTex2.offset.x -= (salida * 2 + 0.05) * dt;
    this.M.flujo2.opacity = lerp(this.M.flujo2.opacity, salida > 0.02 ? 0.7 : 0, dt * 3);
    this.chorro.material.opacity = this.M.flujo.opacity * 0.8;

    /* Tanque */
    this.nivelVis = lerp(this.nivelVis, clamp((e.agua?.nivel ?? 0) / 100, 0, 1), dt * 1.2);
    const hT = Math.max(0.005, this.nivelVis * (this.tanqueH - 0.05));
    this.aguaTanque.scale.y = hT; this.aguaTanque.position.y = this.tanqueY + 0.025 + hT / 2;
    this.superficieTanque.position.y = this.tanqueY + 0.027 + hT;
    const topeChorro = this.tanqueY + this.tanqueH - 0.02, baseChorro = this.tanqueY + 0.03 + hT;
    this.chorro.scale.y = Math.max(0.01, topeChorro - baseChorro); this.chorro.position.y = (topeChorro + baseChorro) / 2;
    const largoLaser = this.tanqueY + this.tanqueH + 0.03 - (this.tanqueY + 0.03 + hT);
    this.laser.scale.y = Math.max(0.01, largoLaser); this.laser.position.set(-0.15, this.tanqueY + 0.03 + hT + largoLaser / 2, 0);
    this.flotadores.forEach((m, i) => {
      const activo = i === 0 ? e.agua?.alta : e.agua?.baja;
      const ybase = this.tanqueY + this.tanqueH * m.userData.f;
      m.position.y = lerp(m.position.y, activo ? ybase + 0.03 : ybase - 0.02, dt * 3);
      m.material.emissiveIntensity = activo ? 0.6 : 0;
    });

    /* Válvulas y goteo */
    (e.zonas || []).forEach((z, i) => {
      const v = this.valvulas[i]; if (!v) return;
      v.abierta = lerp(v.abierta, z.valvula ? 1 : 0, dt * 2.5);
      v.ind.rotation.y = v.abierta * Math.PI / 2;
    });
    const regando = (e.zonas || []).map((z) => z.valvula && (e.agua?.nivel ?? 0) > 1);
    for (const g of this.goteros) {
      if (regando[g.zona] && Math.random() < dt * 2.2) {
        const d = this.gotasDatos.find((x) => !x.v);
        if (d) { const p = g.pos.clone(); g.cama.localToWorld(p); Object.assign(d, { v: true, x: p.x, y: p.y + 0.005, z: p.z, vel: 0, piso: p.y - 0.035 }); }
      }
    }
    this.gotasDatos.forEach((d, i) => {
      if (d.v) { d.vel += 9.8 * dt * 0.25; d.y -= d.vel * dt; if (d.y < d.piso) d.v = false; }
      this._dummy.position.set(d.x, d.v ? d.y : -10, d.z); this._dummy.scale.set(1, 1.4, 1); this._dummy.updateMatrix();
      this.gotas.setMatrixAt(i, this._dummy.matrix);
    });
    this.gotas.instanceMatrix.needsUpdate = true;

    /* Suelo húmedo y color de plantas según salud */
    (e.zonas || []).forEach((z, i) => {
      const m = i === 0 ? this.M.suelo : this.M.suelo2;
      const hum = clamp((z.humedad ?? 50) / 100, 0, 1);
      m.color.setRGB(lerp(1.15, 0.55, hum), lerp(1.08, 0.5, hum), lerp(1.0, 0.48, hum));
    });
    const verde = new THREE.Color(0x2f7a2a), verdeClaro = new THREE.Color(0x8fc15a), amarillo = new THREE.Color(0xa38d34);
    this.plantas.forEach((p) => {
      const z = e.zonas?.[p.zona]; const s = clamp(((z?.salud ?? 90) - 30) / 65, 0, 1);
      p.mat.color.copy(amarillo).lerp(verde, s); p.matClaro.color.copy(amarillo).lerp(verdeClaro, s);
      p.g.rotation.z = Math.sin(t * 1.3 + p.fase) * 0.04 * (1 - s * 0.4);
      p.g.scale.y = lerp(0.82, 1, s);
    });

    /* LEDs y OLED del gabinete */
    const ahora = performance.now();
    this.leds.sol.material.emissiveIntensity = (e.panel?.p ?? 0) > 1 ? 2.5 : 0.1;
    this.leds.bomba.material.emissiveIntensity = on ? 2.5 : 0.1;
    this.leds.wifi.material.emissiveIntensity = Math.sin(ahora / 180) > 0.2 ? 2.5 : 0.3;
    if (!this._oledT || ahora - this._oledT > 900) { this._oledT = ahora; this._dibujarOled({ p: e.panel?.p ?? 0, q, nivel: e.agua?.nivel ?? 0, soc: e.bateria?.soc, estado: e.estado }); }

    /* Etiquetas con valores vivos */
    if (!this._etqT || ahora - this._etqT > 500) {
      this._etqT = ahora;
      const v = { A1: `${(e.panel?.p ?? 0).toFixed(1)} W`, A3: e.bateria?.soc != null ? `${e.bateria.soc.toFixed(0)} %` : "", C1: `${q.toFixed(2)} L/min`, D3: `${(e.agua?.nivel ?? 0).toFixed(0)} %`, D1: on ? `${(e.bomba?.rpm ?? 0).toFixed(0)} rpm · ${(e.agua?.presion ?? 0).toFixed(0)} kPa` : "apagada", C3: e.zonas ? e.zonas.map((z) => z.humedad?.toFixed(0) + "%").join(" · ") : "", C4: e.clima?.t != null ? `${e.clima.t.toFixed(1)} °C · ${e.clima.hr.toFixed(0)} %` : "", D2: e.zonas ? e.zonas.map((z) => (z.valvula ? "abierta" : "cerrada")).join(" · ") : "" };
      const pw = new THREE.Vector3();
      for (const k of this.etqs) { k.o.getWorldPosition(pw); k.el.classList.toggle("lejos", k.detalle && pw.distanceTo(this.cam.position) > 4.5); }
      for (const k of this.etqs) { const i = k.el.querySelector("i"); const txt = v[k.cod] ?? ""; i.textContent = txt; i.style.cssText = txt ? "font-style:normal;color:#E8B04B;font-family:'JetBrains Mono',monospace;font-size:11px;margin-left:2px" : "display:none"; }
    }
  }

  _dibujarOled({ p, q, nivel, soc, estado }) {
    const x = this.oledCanvas.getContext("2d");
    x.fillStyle = "#020608"; x.fillRect(0, 0, 256, 128);
    x.fillStyle = "#6fe3ff"; x.font = "bold 22px monospace";
    x.fillText(`${q.toFixed(1)} L/min`, 12, 36);
    x.fillStyle = "#ffd36b"; x.fillText(`${p.toFixed(1)} W`, 12, 68);
    x.fillStyle = "#c9f7c9"; x.font = "16px monospace";
    x.fillText(`Tq ${nivel.toFixed(0)}%  Bat ${soc != null ? soc.toFixed(0) : "--"}%`, 12, 96);
    x.fillStyle = "#8fa"; x.font = "13px monospace"; x.fillText((estado || "").toUpperCase().replace("_", " "), 12, 118);
    this.oledTex.needsUpdate = true;
  }
}
