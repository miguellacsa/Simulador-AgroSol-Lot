/* AgroSol IoT · Cámara de cultivo y análisis visual
   - Simulación: cámara virtual del gemelo 3D (ESP32-CAM en su poste, mirando las camas)
   - Real: ESP32-CAM en la red AgroSol-IoT (http://192.168.4.50): /stream (video) y /capture (foto)
   Análisis por color, hecho en el navegador sobre los píxeles reales de la imagen:
     ExG = 2g − r − b (coordenadas cromáticas) → cobertura verde
     r ≥ g y g > b → amarillamiento (clorosis o estrés hídrico) */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Camara {
  constructor(gemelo, modoFuente) {
    this.gemelo = gemelo;
    this.real = modoFuente === "real";
    this.url = (() => { try { return localStorage.getItem("agrosol_cam") || "http://192.168.4.50"; } catch (e) { return "http://192.168.4.50"; } })();
    this.resultado = null;
    this.oyentes = [];
    this.mostrarMascara = false;
    this.mini = document.createElement("canvas"); this.mini.width = 160; this.mini.height = 90;
    this.mx = this.mini.getContext("2d", { willReadFrequently: true });
    this._ultimo = 0;
    this.camRealOk = null;                     // null = todavía no se probó
    // En simulación se analiza la cámara virtual. En modo real sólo se analiza la ESP32-CAM física.
    gemelo.onCuadroCultivo((cv) => { if (!this.real && performance.now() - this._ultimo > 1500) { this._ultimo = performance.now(); this._analizar(cv); } });
  }
  onAnalisis(cb) { this.oyentes.push(cb); }

  montar(marco) {
    this.marco = marco;
    marco.querySelectorAll(".cam-capa, img, .cam-vacia").forEach((n) => n.remove());
    this.usandoReal = this.real && this.camRealOk !== false && !this._forzarVirtual;
    if (this.usandoReal) this._montarReal(marco); else this.gemelo.montar(marco, "cultivo");
    this._capa(marco);
  }
  desmontar() { clearInterval(this._intCaptura); }

  _capa(marco) {
    const capa = document.createElement("div"); capa.className = "cam-capa";
    capa.innerHTML = `<div class="cam-retic"></div><div class="cam-osd">● REC · CAM-01 · ${this.usandoReal ? "ESP32-CAM" : "cámara virtual"}</div><div class="cam-osd der" data-cam-hora>--:--:--</div><canvas class="cam-mascara" width="160" height="90" style="position:absolute;inset:0;width:100%;height:100%;opacity:.55;mix-blend-mode:screen;display:${this.mostrarMascara ? "block" : "none"}"></canvas>`;
    marco.appendChild(capa);
    this.mascara = capa.querySelector(".cam-mascara");
  }
  setMascara(v) { this.mostrarMascara = v; document.querySelectorAll(".cam-mascara").forEach((m) => (m.style.display = v ? "block" : "none")); }
  ponerHora(txt) { document.querySelectorAll("[data-cam-hora]").forEach((n) => (n.textContent = txt)); }

  _montarReal(marco) {
    const img = document.createElement("img");
    img.alt = "Video de la cámara de cultivo"; img.crossOrigin = "anonymous";
    img.src = this.url.replace(/\/$/, "") + ":81/stream";
    img.onerror = () => {
      if (!img.isConnected) return;
      this.camRealOk = false; img.remove(); clearTimeout(this._espera);
      for (const cb of this.oyentes) cb(null);
      const v = document.createElement("div"); v.className = "cam-vacia";
      v.innerHTML = `<div><b>Cámara no conectada</b>La ESP32-CAM debe estar en la red AgroSol-IoT con la IP ${this.url.replace("http://", "")}.<br><button class="btn-texto" type="button">Usar la cámara virtual del gemelo 3D</button></div>`;
      v.querySelector("button").onclick = () => { this._forzarVirtual = true; this.montar(marco); };
      marco.prepend(v);
    };
    img.onload = () => { this.camRealOk = true; clearTimeout(this._espera); };
    clearTimeout(this._espera);
    this._espera = setTimeout(() => { if (!this.camRealOk) img.onerror(); }, 6000);   // sin respuesta en 6 s
    marco.prepend(img);
    clearInterval(this._intCaptura);
    this._intCaptura = setInterval(() => this._capturaReal(), 4000);
  }
  async _capturaReal() {
    if (!this.usandoReal) return;
    try {
      const r = await fetch(this.url.replace(/\/$/, "") + "/capture", { cache: "no-store" });
      const bmp = await createImageBitmap(await r.blob());
      this._analizar(bmp);
    } catch (e) { /* sin cámara: se mantiene el último resultado */ }
  }

  _analizar(fuente) {
    const W = 160, H = 90, x = this.mx;
    try { x.drawImage(fuente, 0, 0, W, H); } catch (e) { return; }
    const d = x.getImageData(0, 0, W, H).data;
    let luz = 0; for (let k = 0; k < d.length; k += 16) luz += d[k] + d[k + 1] + d[k + 2];
    luz /= (d.length / 16) * 3;
    if (luz < 40) {                            // de noche o tapada: no se puede juzgar el color
      this.resultado = { sinLuz: true, t: Date.now() };
      for (const cb of this.oyentes) cb(this.resultado);
      return;
    }
    let verde = 0, amarillo = 0, total = 0, exgSuma = 0;
    const m = this.mascara ? this.mascara.getContext("2d") : null;
    const mImg = m ? m.createImageData(W, H) : null;
    // Región de interés: el centro del cuadro (las camas), sin el cielo ni los bordes
    for (let j = Math.floor(H * 0.18); j < H; j++) for (let i = Math.floor(W * 0.06); i < W * 0.94; i++) {
      const k = (j * W + i) * 4, r = d[k], g = d[k + 1], b = d[k + 2], s = r + g + b;
      total++;
      if (s < 60) continue;
      const rn = r / s, gn = g / s, bn = b / s, exg = 2 * gn - rn - bn;
      if (exg > 0.09 && g > r) { verde++; exgSuma += exg; if (mImg) { mImg.data[k + 1] = 230; mImg.data[k + 3] = 170; } }
      else if (r >= g * 0.95 && g > b * 1.25 && rn > 0.36 && s > 210 && exg > -0.02) { amarillo++; if (mImg) { mImg.data[k] = 255; mImg.data[k + 1] = 190; mImg.data[k + 3] = 200; } }
    }
    if (m) m.putImageData(mImg, 0, 0);
    const vegetal = verde + amarillo || 1;
    const amarilloPct = (amarillo / vegetal) * 100;
    const verdePct = (verde / total) * 100;
    const salud = clamp(100 - amarilloPct * 2.4 - Math.max(0, 18 - verdePct) * 1.5, 5, 99);
    this.resultado = { verde: verdePct, amarillo: amarilloPct, exg: verde ? exgSuma / verde : 0, salud, t: Date.now() };
    for (const cb of this.oyentes) cb(this.resultado);
  }
}
