/* AgroSol IoT · Pantalla de inicio
   - Fondo: vórtice de partículas (Three.js) en oro (sol), cian (agua) y verde (cultivo)
   - Título: letras que entran girando desde el vórtice (GSAP + SplitText) con brillo dorado
   - Selector de modo: Simulación o ESP32 real
   - Transición tipo "Vórtice" de PowerPoint: la pantalla se parte en teselas que giran
     hacia el centro mientras el remolino se acelera */
import * as THREE from "three";
import { Sonido } from "./sonido.js";
import { FuenteESP32 } from "./datos.js";

const gsap = window.gsap;
gsap.registerPlugin(window.SplitText, window.CustomEase);
const reducir = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function iniciarIntro({ onElegir }) {
  const lienzo = document.getElementById("lienzoVortice");
  const renderer = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.autoClear = false;
  const escena = new THREE.Scene();
  const camara = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
  camara.position.set(0, 3.4, 6.2);
  camara.lookAt(0, 0, 0);

  /* ---------------- Vórtice de partículas ---------------- */
  const N = reducir ? 4000 : 16000;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const radio = new Float32Array(N), ang = new Float32Array(N), alt = new Float32Array(N), tam = new Float32Array(N), vel = new Float32Array(N);
  const cOro = new THREE.Color("#F2C25E"), cBlanco = new THREE.Color("#FFF3D2"), cCian = new THREE.Color("#5CC8D6"), cVerde = new THREE.Color("#7FB77E"), cLima = new THREE.Color("#B5D86A");
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const brazo = i % 3;
    const r = Math.pow(Math.random(), 0.65) * 5.2 + 0.08;
    radio[i] = r;
    ang[i] = brazo * (Math.PI * 2 / 3) + r * 1.75 + (Math.random() - 0.5) * (0.9 / (0.4 + r * 0.35));
    alt[i] = (Math.random() - 0.5) * 0.35 * Math.exp(-r * 0.25);
    tam[i] = Math.random() < 0.04 ? 3.2 + Math.random() * 3 : 0.8 + Math.random() * 1.6;
    vel[i] = 0.18 + Math.random() * 0.12;
    if (r < 0.9) c.copy(cBlanco).lerp(cOro, r / 0.9);
    else if (r < 2.4) c.copy(cOro).lerp(cCian, (r - 0.9) / 1.5);
    else c.copy(cCian).lerp(Math.random() < 0.5 ? cVerde : cLima, Math.min(1, (r - 2.4) / 2));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("aRadio", new THREE.BufferAttribute(radio, 1));
  geo.setAttribute("aAng", new THREE.BufferAttribute(ang, 1));
  geo.setAttribute("aAlt", new THREE.BufferAttribute(alt, 1));
  geo.setAttribute("aTam", new THREE.BufferAttribute(tam, 1));
  geo.setAttribute("aVel", new THREE.BufferAttribute(vel, 1));
  const uniforms = { uTiempo: { value: 0 }, uGiro: { value: 0 }, uAtraer: { value: 0 }, uPR: { value: renderer.getPixelRatio() }, uBrillo: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute float aRadio; attribute float aAng; attribute float aAlt; attribute float aTam; attribute float aVel;
      uniform float uTiempo; uniform float uGiro; uniform float uAtraer; uniform float uPR;
      varying vec3 vColor; varying float vAlfa;
      void main(){
        float r = aRadio * (1.0 - uAtraer * 0.985);
        float w = aVel * (1.0 + uGiro * 4.0) / (0.35 + aRadio * 0.55);
        float a = aAng + uTiempo * w + uAtraer * uAtraer * 26.0 / (0.25 + aRadio);
        vec3 p = vec3(cos(a) * r, aAlt * (1.0 - uAtraer) + sin(a * 2.0 + uTiempo) * 0.04 * r, sin(a) * r);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aTam * uPR * (2.6 / -mv.z) * 6.0 * (1.0 - uAtraer * 0.45);
        vColor = color; vAlfa = smoothstep(5.4, 3.0, aRadio) * 0.9 + 0.1;
      }`,
    fragmentShader: /* glsl */`
      uniform float uBrillo; varying vec3 vColor; varying float vAlfa;
      void main(){
        vec2 d = gl_PointCoord - 0.5; float l = length(d);
        float a = smoothstep(0.5, 0.0, l); a *= a;
        gl_FragColor = vec4(vColor * uBrillo, a * vAlfa);
      }`,
  });
  const puntos = new THREE.Points(geo, mat);
  const grupo = new THREE.Group();
  grupo.add(puntos);
  escena.add(grupo);

  // Núcleo solar: halo con textura radial
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: texturaHalo(), color: 0xffd98e, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(2.6);
  grupo.add(halo);

  /* ---------------- Tamaño y bucle ---------------- */
  let W = 0, H = 0;
  function redimensionar() {
    W = innerWidth; H = innerHeight;
    renderer.setSize(W, H, false);
    camara.aspect = W / H; camara.updateProjectionMatrix();
    if (ortho) { ortho.left = -W / 2; ortho.right = W / 2; ortho.top = H / 2; ortho.bottom = -H / 2; ortho.updateProjectionMatrix(); }
  }
  let ortho = null, escenaTeselas = null;
  addEventListener("resize", redimensionar);
  const raton = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", (e) => { raton.x = e.clientX / innerWidth - 0.5; raton.y = e.clientY / innerHeight - 0.5; });
  redimensionar();

  let activo = true, t0 = performance.now();
  function bucle(now) {
    if (!activo) return;
    const t = (now - t0) / 1000;
    uniforms.uTiempo.value = t;
    raton.sx += (raton.x - raton.sx) * 0.04; raton.sy += (raton.y - raton.sy) * 0.04;
    grupo.rotation.z = raton.sx * 0.25; grupo.rotation.x = raton.sy * 0.18;
    halo.scale.setScalar((2.5 + Math.sin(t * 1.3) * 0.15) * (1 + uniforms.uAtraer.value * 2.5));
    renderer.clear();
    renderer.render(escena, camara);
    if (escenaTeselas) { renderer.clearDepth(); renderer.render(escenaTeselas, ortho); }
    requestAnimationFrame(bucle);
  }
  requestAnimationFrame(bucle);

  /* ---------------- Animación de entrada del texto ---------------- */
  document.fonts.ready.then(() => animarEntrada());

  function animarEntrada() {
    const agro = new SplitText(".t-agro", { type: "chars", charsClass: "char" });
    const iot = new SplitText(".t-iot", { type: "chars", charsClass: "char" });
    // Degradado continuo a lo ancho de la palabra aunque cada letra se anime sola
    const pintar = (split, ancho) => split.chars.forEach((ch) => { ch.style.backgroundSize = `${ancho * 2.2}px 100%`; ch.dataset.x = ch.offsetLeft - split.chars[0].offsetLeft; });
    const anchoAgro = document.querySelector(".t-agro").offsetWidth;
    const anchoIot = document.querySelector(".t-iot").offsetWidth;
    pintar(agro, anchoAgro); pintar(iot, anchoIot);
    const brillo = { d: 1 };
    const aplicarBrillo = () => {
      agro.chars.forEach((ch) => { ch.style.backgroundPosition = `${-ch.dataset.x - brillo.d * anchoAgro * 1.2}px 0`; });
      iot.chars.forEach((ch) => { ch.style.backgroundPosition = `${-ch.dataset.x - brillo.d * anchoIot * 1.2}px 0`; });
    };
    aplicarBrillo();
    const letras = [...agro.chars, ...iot.chars];
    const lema = new SplitText("#introLema", { type: "words", wordsClass: "palabra" });
    const tl = gsap.timeline({ delay: 0.25 });
    if (reducir) { gsap.set(".acceso .opcion, #introKicker, #introPie", { opacity: 1 }); return; }
    tl.from("#introKicker", { opacity: 0, letterSpacing: "1.1em", duration: 1.6, ease: "expo.out" })
      .from(letras, {
        opacity: 0, scale: 0.15, filter: "blur(16px) drop-shadow(0px 6px 30px rgba(232,176,75,0))",
        x: (i) => Math.cos(i * 1.1 + 0.6) * (380 + i * 30),
        y: (i) => Math.sin(i * 1.1 + 0.6) * (220 + i * 14),
        rotation: (i) => (i % 2 ? 1 : -1) * (160 + i * 25),
        duration: 2.1, ease: "expo.out", stagger: { each: 0.07, from: "center" },
      }, 0.2)
      .to(brillo, { d: 0, duration: 2.2, ease: "power2.inOut", onUpdate: aplicarBrillo }, 1.4)
      .from(lema.words, { opacity: 0, y: 24, rotateX: -60, filter: "blur(8px)", duration: 1, ease: "power3.out", stagger: 0.07 }, 1.5)
      .from(".acceso .opcion", { opacity: 0, y: 46, scale: 0.96, duration: 1.1, ease: "power4.out", stagger: 0.14 }, 1.9)
      .from("#introPie", { opacity: 0, duration: 1 }, 2.4);
    // brillo que recorre el título cada 7 s
    gsap.timeline({ repeat: -1, repeatDelay: 5, delay: 5 })
      .fromTo(brillo, { d: 1 }, { d: 0, duration: 2.2, ease: "power2.inOut", onUpdate: aplicarBrillo });
  }

  /* ---------------- Interacción con las opciones ---------------- */
  document.querySelectorAll(".opcion").forEach((op) => op.addEventListener("pointermove", (e) => {
    const r = op.getBoundingClientRect();
    op.style.setProperty("--mx", `${e.clientX - r.left}px`); op.style.setProperty("--my", `${e.clientY - r.top}px`);
  }));
  const despertarAudio = () => Sonido.iniciar();
  addEventListener("pointerdown", despertarAudio);

  document.getElementById("opSim").addEventListener("click", () => { Sonido.iniciar(); elegir("sim", null); });

  const inIp = document.getElementById("inIp"), btnReal = document.getElementById("btnReal"), estadoReal = document.getElementById("estadoReal");
  try { const g = localStorage.getItem("agrosol_ip"); if (g) inIp.value = g; } catch (e) {}
  async function conectar() {
    Sonido.iniciar();
    let base = inIp.value.trim();
    if (!/^https?:\/\//.test(base)) base = "http://" + base;
    try { localStorage.setItem("agrosol_ip", base); } catch (e) {}
    const fuente = new FuenteESP32(base);
    btnReal.disabled = true;
    estadoReal.className = "op-estado"; estadoReal.textContent = `Buscando el ESP32 en ${base}…`;
    try {
      await fuente.probar();
      estadoReal.className = "op-estado ok"; estadoReal.textContent = `Conectado · ${fuente.latencia} ms`;
      setTimeout(() => elegir("real", fuente), 350);
    } catch (e) {
      btnReal.disabled = false;
      estadoReal.className = "op-estado mal";
      estadoReal.innerHTML = `No responde. ¿Estás conectado a la red AgroSol-IoT? <button type="button" id="btnIgual">Entrar igual</button>`;
      document.getElementById("btnIgual").onclick = () => elegir("real", fuente);
      Sonido.aviso();
    }
  }
  btnReal.addEventListener("click", conectar);
  inIp.addEventListener("keydown", (e) => { if (e.key === "Enter") conectar(); });

  /* ---------------- Transición "Vórtice" ---------------- */
  let eligiendo = false;
  function elegir(modo, fuente) {
    if (eligiendo) return; eligiendo = true;
    if (reducir) { cerrar(); onElegir(modo, fuente); return; }
    Sonido.remolino(2.1);
    const teselas = crearTeselas();
    document.querySelector(".inicio-contenido").style.visibility = "hidden";
    document.querySelector(".inicio-velo").style.opacity = "0";
    const prog = { p: 0 };
    const tl = gsap.timeline();
    tl.to(prog, { p: 1, duration: 2.0, ease: "power2.in", onUpdate: () => moverTeselas(teselas, prog.p) }, 0)
      .to(uniforms.uGiro, { value: 7, duration: 2.0, ease: "power2.in" }, 0)
      .to(uniforms.uAtraer, { value: 1, duration: 2.1, ease: "power3.in" }, 0.15)
      .to(camara.position, { y: 6.8, z: 1.2, duration: 2.1, ease: "power2.inOut", onUpdate: () => camara.lookAt(0, 0, 0) }, 0)
      .to(uniforms.uBrillo, { value: 1.8, duration: 2.0, ease: "power2.in" }, 0)
      .to("#destello", { opacity: 1, duration: 0.28, ease: "power2.in" }, 1.85)
      .add(() => { cerrar(); onElegir(modo, fuente); }, 2.15)
      .to("#destello", { opacity: 0, duration: 0.9, ease: "power2.out" }, 2.2);
  }

  function crearTeselas() {
    const lienzoFoto = fotografiarInicio();
    const tex = new THREE.CanvasTexture(lienzoFoto);
    tex.colorSpace = THREE.SRGBColorSpace;
    ortho = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, -2000, 2000);
    escenaTeselas = new THREE.Scene();
    const cols = W > 900 ? 26 : 14, tamT = W / cols, filas = Math.ceil(H / tamT);
    const lista = [];
    const rmax = Math.hypot(W / 2, H / 2);
    for (let f = 0; f < filas; f++) for (let k = 0; k < cols; k++) {
      const g = new THREE.PlaneGeometry(tamT + 0.6, tamT + 0.6);
      const u0 = k / cols, u1 = (k + 1) / cols, v1 = 1 - (f * tamT) / H, v0 = 1 - ((f + 1) * tamT) / H;
      const uv = g.attributes.uv;
      uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      const x = -W / 2 + (k + 0.5) * tamT, y = H / 2 - (f + 0.5) * tamT;
      m.position.set(x, y, 0);
      const r = Math.hypot(x, y);
      m.userData = { r, a: Math.atan2(y, x), retraso: 0.4 * (1 - r / rmax) + Math.random() * 0.08, giro: (Math.random() - 0.5) * 2 };
      escenaTeselas.add(m); lista.push(m);
    }
    return lista;
  }
  function moverTeselas(lista, p) {
    for (const m of lista) {
      const u = m.userData;
      const q = Math.min(1, Math.max(0, (p - u.retraso) / 0.6));
      const e = q * q;
      const r = u.r * Math.pow(1 - e, 1.25);
      const a = u.a + e * (Math.PI * 2.4 + 2.6 * (1 - u.r / 900));
      m.position.set(Math.cos(a) * r, Math.sin(a) * r, e * 300);
      m.rotation.z = e * (6 + u.giro * 3);
      m.scale.setScalar(Math.max(0.001, 1 - e * 0.92));
      m.material.opacity = 1 - Math.pow(q, 3);
    }
  }

  // Dibuja en un canvas lo que se ve en pantalla (título, lema y tarjetas) para las teselas
  function fotografiarInicio() {
    const pr = Math.min(devicePixelRatio, 2);
    const cv = document.createElement("canvas"); cv.width = W * pr; cv.height = H * pr;
    const x = cv.getContext("2d"); x.scale(pr, pr);
    const texto = (el, opts = {}) => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      x.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      if ("letterSpacing" in x) x.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
      x.fillStyle = opts.color || cs.color; x.textBaseline = "middle"; x.textAlign = opts.align || "center";
      const px = opts.align === "left" ? r.left : r.left + r.width / 2;
      let txt = opts.texto ?? el.textContent.trim(); if (cs.textTransform === "uppercase") txt = txt.toUpperCase();
      x.fillText(txt, px, r.top + r.height / 2 + (opts.dy || 0));
      if ("letterSpacing" in x) x.letterSpacing = "0px";
    };
    const degradado = (el, stops) => { const r = el.getBoundingClientRect(); const g = x.createLinearGradient(r.left, r.top, r.right, r.bottom); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
    texto(document.getElementById("introKicker"));
    const agro = document.querySelector(".t-agro"), iot = document.querySelector(".t-iot");
    texto(agro, { color: degradado(agro, [[0, "#C98A2E"], [0.35, "#F7D98E"], [0.6, "#E8B04B"], [1, "#B9781F"]]), dy: 4 });
    texto(iot, { color: degradado(iot, [[0, "#9BE7EF"], [0.5, "#5CC8D6"], [1, "#7FB77E"]]), dy: 4 });
    texto(document.getElementById("introLema"));
    document.querySelectorAll(".opcion").forEach((op) => {
      const r = op.getBoundingClientRect();
      x.fillStyle = "rgba(236,231,218,0.07)"; x.strokeStyle = "rgba(236,231,218,0.14)"; x.lineWidth = 1;
      x.beginPath(); x.roundRect(r.left, r.top, r.width, r.height, 22); x.fill(); x.stroke();
      const ic = op.querySelector(".op-icono").getBoundingClientRect();
      x.fillStyle = op.id === "opSim" ? "rgba(232,176,75,0.22)" : "rgba(92,200,214,0.2)";
      x.beginPath(); x.roundRect(ic.left, ic.top, ic.width, ic.height, 15); x.fill();
      texto(op.querySelector(".op-titulo"), { align: "left" });
      const d = op.querySelector(".op-desc"), dr = d.getBoundingClientRect(), cs = getComputedStyle(d);
      x.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; x.fillStyle = cs.color; x.textAlign = "left"; x.textBaseline = "top";
      envolver(x, d.textContent.trim(), dr.left, dr.top + 2, dr.width, parseFloat(cs.lineHeight) || 21);
      const ir = op.querySelector(".op-ir");
      if (ir) { const rr = ir.getBoundingClientRect(); x.fillStyle = "#E8B04B"; x.beginPath(); x.arc(rr.left + rr.width / 2, rr.top + rr.height / 2, rr.width / 2, 0, 7); x.fill(); }
      const inp = op.querySelector(".op-ip");
      if (inp) {
        const ri = op.querySelector("input").getBoundingClientRect(), rb = op.querySelector(".op-entrar").getBoundingClientRect();
        x.fillStyle = "rgba(0,0,0,0.35)"; x.beginPath(); x.roundRect(ri.left, ri.top, ri.width, ri.height, 12); x.fill();
        x.fillStyle = "#5CC8D6"; x.beginPath(); x.roundRect(rb.left, rb.top, rb.width, rb.height, 12); x.fill();
        texto(op.querySelector("input"), { texto: op.querySelector("input").value, align: "left", color: "#ECE7DA" });
        texto(op.querySelector(".op-entrar"), { color: "#04191c" });
      }
    });
    texto(document.getElementById("introPie"));
    return cv;
  }

  function cerrar() {
    activo = false;
    removeEventListener("resize", redimensionar);
    removeEventListener("pointerdown", despertarAudio);
    document.getElementById("inicio").hidden = true;
    geo.dispose(); mat.dispose();
    renderer.dispose();
  }
}

function envolver(x, txt, left, top, ancho, alto) {
  const palabras = txt.split(/\s+/); let linea = "", y = top;
  for (const p of palabras) {
    const prueba = linea ? linea + " " + p : p;
    if (x.measureText(prueba).width > ancho && linea) { x.fillText(linea, left, y); linea = p; y += alto; }
    else linea = prueba;
  }
  if (linea) x.fillText(linea, left, y);
}

function texturaHalo() {
  const cv = document.createElement("canvas"); cv.width = cv.height = 256;
  const x = cv.getContext("2d");
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(255,248,225,1)"); g.addColorStop(0.12, "rgba(255,226,150,0.85)");
  g.addColorStop(0.35, "rgba(232,176,75,0.28)"); g.addColorStop(1, "rgba(232,176,75,0)");
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
