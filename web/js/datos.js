/* AgroSol IoT · Fuentes de datos
   - Simulador: modelo físico de la maqueta (panel 20 W, MPPT, batería LiFePO4, bomba 12 V con PWM,
     tanque elevado de 5 L, 2 zonas con válvula motorizada, 3 sondas de humedad, BME280, etc.)
   - ESP32 real: lee /api del firmware, que entrega EXACTAMENTE el mismo formato.
   El dashboard y el gemelo 3D no saben de dónde vienen los datos: sólo leen "estado".
   La bomba D1 usa el modelo físico de motorbomba.js: velocidad, caudal, presión y consumo
   salen de la potencia, la velocidad y el impulsor que elija el usuario. */
import { MotorBomba, cargarMotor, guardarMotor } from "./motorbomba.js";

export const CFG = {
  panelWp: 20, vmp: 18.25, imp: 1.10, voc: 22.48,      // A1 · panel monocristalino
  bateriaWh: 76.8,                                     // A3 · LiFePO4 12.8 V 6 Ah
  tanqueL: 5, tanqueAltura: 0.6,                       // D3 · tanque elevado a 60 cm
  pozoL: 10,                                           // D3 · depósito inferior / pozo
  vMinSol: 13.0, batMinBomba: 40,
  flotAlta: 0.92, flotBaja: 0.30,
  latitud: -12.05,                                     // Lima
  areaZonaM2: 0.25,
  zonas: [
    { id: 1, nombre: "Zona 1", cultivo: "Lechuga", kc: 1.0, on: 40, off: 62 },
    { id: 2, nombre: "Zona 2", cultivo: "Tomate", kc: 1.1, on: 35, off: 58 },
  ],
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rad = Math.PI / 180;
const ruido = (a) => (Math.random() - 0.5) * 2 * a;

/* ---------- Posición del sol (aproximación de Cooper) ---------- */
export function posicionSol(fecha, latitud = CFG.latitud) {
  const inicio = new Date(fecha.getFullYear(), 0, 0);
  const dia = Math.floor((fecha - inicio) / 864e5);
  const decl = 23.45 * Math.sin(rad * (360 / 365) * (284 + dia));
  const h = fecha.getHours() + fecha.getMinutes() / 60 + fecha.getSeconds() / 3600;
  const ang = (h - 12) * 15;                                    // ángulo horario (hora solar ≈ local en Lima)
  const lat = latitud * rad, d = decl * rad, w = ang * rad;
  const sinEl = Math.sin(lat) * Math.sin(d) + Math.cos(lat) * Math.cos(d) * Math.cos(w);
  const el = Math.asin(clamp(sinEl, -1, 1));
  let az = Math.atan2(Math.sin(w), Math.cos(w) * Math.sin(lat) - Math.tan(d) * Math.cos(lat)); // desde el sur
  az = (az / rad + 180 + 360) % 360;                            // 0 = norte, 90 = este
  return { elev: el / rad, azim: az, decl };
}

/* LiFePO4: voltaje según estado de carga */
function vBateria(soc, cargando) {
  const tabla = [[0, 11.6], [10, 12.6], [20, 12.9], [40, 13.1], [70, 13.25], [90, 13.35], [100, 13.6]];
  for (let i = 1; i < tabla.length; i++) {
    if (soc <= tabla[i][0]) {
      const [s0, v0] = tabla[i - 1], [s1, v1] = tabla[i];
      return v0 + (v1 - v0) * (soc - s0) / (s1 - s0) + (cargando ? 0.25 : 0);
    }
  }
  return 13.6;
}

/* ================================================================
   SIMULADOR
   ================================================================ */
export class Simulador {
  constructor() {
    this.tipo = "sim";
    this.velocidad = 30;                     // 1 s real = 30 s simulados
    this.pausa = false;
    const h = new Date(); h.setHours(10, 30, 0, 0);
    this.reloj = h;
    this.clima = "soleado";                  // soleado | nublado | garua
    this.fallas = { suciedad: false, pozoSeco: false, tomaSeca: false, obstruccion: false, fuga: false, desbalance: false };
    this.modo = "auto";
    this.seguidor = false;
    this.suciedad = 0.04;
    this.limpiando = 0;                      // segundos simulados de limpieza restantes
    this.soc = 82;
    this.tanqueL = 2.1;
    this.pozoL = 8.6;
    this.bombaOn = false; this.pwm = 0; this.tArranque = 0; this.fallaHasta = 0; this.estadoFalla = null;
    this.tMotor = 22;
    this.ph = 6.8;
    this.humedad = [64, 31, 29];             // sondas C3 (zona 1, zona 2, zona 2)
    this.zonaModo = ["auto", "auto"];
    this.valvula = [false, false];
    this.litrosIn = 0; this.litrosOut = 0; this.whPanel = 0; this.whBomba = 0; this.pico = 0; this.ciclos = 0;
    this.horas = { in: Array(24).fill(0), out: Array(24).fill(0), wh: Array(24).fill(0) };
    this.tMin = 99; this.tMax = -99;
    this.nubeRuido = 1;
    this.t = 0;
    this.mb = new MotorBomba(cargarMotor());
    this.op = this.mb.operar({ duty: 0 });
    this.estado = null;
    this.paso(0.01);
  }

  /* --- Controles comunes con el ESP32 --- */
  setModo(m) { this.modo = m; if (m !== "off") this.estadoFalla = null; }
  setValvula(z, m) { this.zonaModo[z] = m; }
  limpiarPanel() { this.limpiando = 40; }
  setSeguidor(on) { this.seguidor = on; }
  setMotor(p) { this.mb.set(p); guardarMotor(this.mb); }
  reset() { this.litrosIn = 0; this.litrosOut = 0; this.whPanel = 0; this.whBomba = 0; this.pico = 0; this.ciclos = 0; }
  /* --- Controles sólo de simulación --- */
  setHora(h) { const d = new Date(this.reloj); d.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0); this.reloj = d; }
  setFalla(k, v) {
    this.fallas[k] = v;
    if (k === "suciedad") this.suciedad = v ? 0.38 : this.suciedad;
    if (k === "pozoSeco" && !v) this.pozoL = Math.max(this.pozoL, 7);
  }

  /* Avanza dtReal segundos reales */
  paso(dtReal) {
    if (this.pausa) return this.estado;
    let restante = dtReal * this.velocidad;
    while (restante > 0) {                    // pasos de máx. 2 s simulados para estabilidad
      const dt = Math.min(2, restante);
      this._integrar(dt);
      restante -= dt;
    }
    this.estado = this._foto();
    return this.estado;
  }

  _integrar(dt) {
    this.t += dt;
    const antes = this.reloj.getHours();
    this.reloj = new Date(this.reloj.getTime() + dt * 1000);
    if (this.reloj.getHours() < antes) { this.tMin = 99; this.tMax = -99; this.horas = { in: Array(24).fill(0), out: Array(24).fill(0), wh: Array(24).fill(0) }; }
    const hora = this.reloj.getHours() + this.reloj.getMinutes() / 60;

    /* --- Sol e irradiancia --- */
    const sol = posicionSol(this.reloj);
    this.sol = sol;
    let dni = 0, dif = 0;
    if (sol.elev > 0.5) {
      const am = 1 / Math.sin(Math.max(sol.elev, 2) * rad);
      dni = 1000 * Math.pow(0.7, Math.pow(am, 0.678));
      dif = 0.1 * dni + 20;
    }
    this.nubeRuido = clamp(this.nubeRuido + ruido(0.02) * dt, 0.7, 1);
    const nubes = this.clima === "soleado" ? 0.05 : this.clima === "nublado" ? 0.75 : 0.5;
    const fNub = 1 - nubes * this.nubeRuido;
    dni *= fNub; dif *= (1 + nubes * 0.8);

    // Orientación del panel: fijo (12° al norte) o seguidor de 2 ejes limitado a 45°
    let inc = 12, azP = 0;
    if (this.seguidor && sol.elev > 2) { inc = clamp(90 - sol.elev, 0, 45); azP = sol.azim; }
    this.panelInc = inc; this.panelAz = azP;
    const s = [Math.cos(sol.elev * rad) * Math.sin(sol.azim * rad), Math.sin(sol.elev * rad), Math.cos(sol.elev * rad) * Math.cos(sol.azim * rad)];
    const n = [Math.sin(inc * rad) * Math.sin(azP * rad), Math.cos(inc * rad), Math.sin(inc * rad) * Math.cos(azP * rad)];
    const cosT = Math.max(0, s[0] * n[0] + s[1] * n[1] + s[2] * n[2]);
    const poa = sol.elev > 0.5 ? dni * cosT + dif * (1 + Math.cos(inc * rad)) / 2 : 0;
    this.poa = poa; this.ghi = sol.elev > 0.5 ? dni * Math.sin(sol.elev * rad) + dif : 0;

    /* --- Clima (Lima, diciembre) --- */
    const tAire = 22.5 + 3.6 * Math.sin(2 * Math.PI * (hora - 9) / 24) - nubes * 1.2 + ruido(0.05);
    this.tAire = tAire;
    this.hr = clamp(76 - (tAire - 22.5) * 4.2 + nubes * 8 + ruido(0.3), 45, 98);
    this.pres = 1012 + 1.1 * Math.sin(2 * Math.PI * hora / 12) + ruido(0.05);
    this.tMin = Math.min(this.tMin, tAire); this.tMax = Math.max(this.tMax, tAire);
    this.tSuelo = 21.5 + 1.2 * Math.sin(2 * Math.PI * (hora - 12) / 24);

    /* --- Suciedad y limpieza (limpiaparabrisas) --- */
    if (this.limpiando > 0) { this.limpiando -= dt; this.suciedad = Math.max(0.02, this.suciedad - dt * 0.012); if (this.limpiando <= 0) this.fallas.suciedad = false; }
    else this.suciedad = clamp(this.suciedad + dt * 2.3e-7, 0, 0.6);

    /* --- Panel: potencia máxima disponible --- */
    const tCelda = tAire + poa * 0.028;
    const pExp = CFG.panelWp * poa / 1000 * (1 - 0.0039 * (tCelda - 25));
    const pMax = Math.max(0, pExp * (1 - this.suciedad * 0.65));
    this.pExp = Math.max(0, pExp); this.pMax = pMax;

    /* --- Bomba: lógica de control (igual al firmware) --- */
    const nivel = this.tanqueL / CFG.tanqueL;
    const alta = nivel >= CFG.flotAlta, baja = nivel >= CFG.flotBaja;
    const pozoPct = this.pozoL / CFG.pozoL * 100;
    if (this.fallas.pozoSeco) this.pozoL = Math.max(0, this.pozoL - dt * 0.05);
    const energiaOk = pMax >= 6 || this.soc > CFG.batMinBomba;
    let estado = "en_espera", quiere = false;
    if (this.estadoFalla && this.t < this.fallaHasta) { estado = this.estadoFalla; quiere = false; }
    else {
      if (this.estadoFalla) this.estadoFalla = null;
      if (this.modo === "off") { quiere = false; estado = "en_espera"; }
      else if (this.tMotor > 55) { quiere = false; estado = "motor_caliente"; }
      else if (this.modo === "on") { quiere = true; estado = "llenando"; }
      else if (alta) { quiere = false; estado = "lleno"; }
      else if (!energiaOk) { quiere = false; estado = "esperando_sol"; }
      else if (!baja) { quiere = true; estado = "llenando"; }
      else if (this.bombaOn) { quiere = true; estado = "llenando"; }
    }
    if (quiere && !this.bombaOn) { this.tArranque = this.t; this.ciclos++; }
    this.bombaOn = quiere;
    // PWM según la energía disponible (relativa a la potencia del motor elegido) y limitado por la velocidad de operación
    const ref = 0.8 * this.mb.pn, tope = this.mb.pwmMax;
    const pwmSol = pMax >= ref ? 100 : pMax >= ref / 3 ? 60 + (pMax - ref / 3) / (ref * 2 / 3) * 40 : 70;
    const pwmObj = !quiere ? 0 : this.modo === "on" ? tope : Math.min(tope, pwmSol);
    this.pwm += (pwmObj - this.pwm) * Math.min(1, dt / 1.5);          // arranque suave (rampa PWM)
    const duty = this.pwm / 100;
    const hayAgua = this.pozoL > 0.25 && !this.fallas.tomaSeca;
    const vBus = vBateria(this.soc, false);
    let op = this.mb.operar({ duty: this.bombaOn ? duty : 0, vBus, nivel, seco: !hayAgua, obstruccion: this.fallas.obstruccion });
    let q = op.q > 0 ? Math.max(0, op.q + ruido(0.02)) : 0, iB = op.I > 0 ? Math.max(0, op.I + ruido(0.008)) : 0;
    // Protecciones: 8 s sin caudal -> falla; la corriente dice si es seco, obstrucción o falta de altura. Reintento 60 s
    if (this.bombaOn && this.t - this.tArranque > 8 && q < 0.3) {
      const normal = this.mb.operar({ duty, vBus, nivel });
      this.estadoFalla = iB < 0.55 * normal.I ? "falla_seco" : normal.q < 0.3 ? "sin_altura" : "obstruccion";
      this.fallaHasta = this.t + 60; this.bombaOn = false; this.pwm = 0; q = 0; iB = 0;
      estado = this.estadoFalla; this.opFalla = op;
      op = this.mb.operar({ duty: 0, nivel });
    }
    if (this.bombaOn && pozoPct < 8) { this.bombaOn = false; q = 0; iB = 0; estado = "pozo_bajo"; op = this.mb.operar({ duty: 0, nivel }); }
    this.op = op;
    this.q = q; this.iBomba = Math.max(0, iB); this.pBomba = op.V * this.iBomba;
    this.estadoBomba = estado;

    /* --- Válvulas y goteo por zona --- */
    const etoInst = (this.ghi / 1000 * 0.62 + 0.03) * (1 + (tAire - 20) * 0.03) * (1 + (70 - this.hr) * 0.008); // mm/h
    this.etoInst = etoInst;
    let qSalida = 0;
    CFG.zonas.forEach((z, i) => {
      const h = i === 0 ? this.humedad[0] : (this.humedad[1] + this.humedad[2]) / 2;
      const m = this.zonaModo[i];
      let abre = this.valvula[i];
      if (m === "on") abre = true; else if (m === "off") abre = false;
      else {
        const ajuste = etoInst > 0.45 ? 4 : 0;                       // día caluroso: riega antes
        if (h < z.on + ajuste && nivel > 0.1) abre = true;
        if (h > z.off || nivel < 0.04) abre = false;
      }
      this.valvula[i] = abre;
      const qz = abre && this.tanqueL > 0.02 ? 0.1 * Math.sqrt(clamp(nivel, 0.05, 1)) : 0;  // L/min por gravedad
      qSalida += qz;
      const subida = qz * 11 * dt / 60;                              // % de humedad por litro aplicado
      const baja = etoInst * z.kc * 8.5 * dt / 3600;               // la planta consume agua (ET)
      if (i === 0) this.humedad[0] = clamp(this.humedad[0] + subida - baja + ruido(0.002), 8, 92);
      else { this.humedad[1] = clamp(this.humedad[1] + subida - baja * 1.05, 8, 92); this.humedad[2] = clamp(this.humedad[2] + subida * 0.92 - baja, 8, 92); }
    });
    const qFuga = this.fallas.fuga ? 0.12 : 0;
    this.qSalida = qSalida; this.qFuga = qFuga;

    /* --- Balance de agua --- */
    const tanqueNuevo = this.tanqueL + (q - qSalida - qFuga) * dt / 60;
    const rebalse = Math.max(0, tanqueNuevo - CFG.tanqueL);                // el rebalse vuelve al pozo (la maqueta recircula)
    this.tanqueL = clamp(tanqueNuevo, 0, CFG.tanqueL);
    this.pozoL = clamp(this.pozoL + rebalse, 0, CFG.pozoL);
    if (!this.fallas.pozoSeco) this.pozoL = clamp(this.pozoL - q * dt / 60 + qSalida * 0.85 * dt / 60 + 0.04 * dt / 60, 0, CFG.pozoL);
    else this.pozoL = clamp(this.pozoL - q * dt / 60, 0, CFG.pozoL);
    this.litrosIn += q * dt / 60; this.litrosOut += qSalida * dt / 60;
    const hh = this.reloj.getHours();
    this.horas.in[hh] += q * dt / 60; this.horas.out[hh] += qSalida * dt / 60;

    /* --- Energía: MPPT + batería --- */
    const pCtrl = 1.3 + (this.valvula.some(Boolean) ? 0.4 : 0);
    const demanda = this.pBomba + pCtrl;
    const aceptaCarga = this.soc < 99.5 ? 30 : 0;
    const pPanel = Math.min(pMax, (demanda + aceptaCarga) / 0.95);
    this.recortado = pPanel < pMax * 0.9;                           // MPPT limita (batería llena)
    const pNeta = pPanel * 0.95 - demanda;
    this.soc = clamp(this.soc + pNeta * dt / 3600 / CFG.bateriaWh * 100, 0, 100);
    this.pPanel = pPanel; this.pBat = pNeta;
    this.vPanel = pPanel > 0.2 ? CFG.vmp * (1 - 0.0035 * (tCelda - 25)) * (0.92 + 0.08 * Math.min(1, poa / 1000)) * (this.recortado ? 1.12 : 1) : (poa > 5 ? CFG.voc * 0.95 : 0.3);
    this.iPanel = this.vPanel > 1 ? pPanel / this.vPanel : 0;
    this.whPanel += pPanel * dt / 3600; this.whBomba += this.pBomba * dt / 3600;
    this.horas.wh[hh] += pPanel * dt / 3600;
    this.pico = Math.max(this.pico, pPanel);

    /* --- Motor (temperatura y vibración, MPU6050) --- */
    const tObj = this.bombaOn ? this.op.tObjetivo : 20;              // T = Tagua + Rth·(I²Ra + fricción)
    this.tMotor += (tObj - this.tMotor) * Math.min(1, dt / 120);
    const base = this.bombaOn ? 0.03 + 0.08 * (this.op.w / this.mb.wn) ** 2 : 0.004;
    const desb = this.fallas.desbalance && this.bombaOn ? 0.26 : 0;
    this.vib = { x: base + desb + ruido(0.01), y: base * 0.8 + desb * 0.35 + ruido(0.01), z: base * 0.6 + ruido(0.008) };
    this.ph = clamp(this.ph + ruido(0.002) * dt + (6.8 - this.ph) * 0.001 * dt, 5.5, 8);
  }

  _foto() {
    const nivel = this.tanqueL / CFG.tanqueL;
    const zonas = CFG.zonas.map((z, i) => {
      const h = i === 0 ? this.humedad[0] : (this.humedad[1] + this.humedad[2]) / 2;
      const estres = clamp((z.on - h) / 20, 0, 1) + clamp((h - 85) / 10, 0, 1);
      const tHoja = this.tAire + (estres > 0.2 ? 1.6 * estres : -1.2) + this.poa / 1000 * 0.8;
      return { id: z.id, nombre: z.nombre, cultivo: z.cultivo, humedad: h, valvula: this.valvula[i], modo: this.zonaModo[i],
        salud: Math.round(clamp(97 - estres * 55, 20, 99)), tHoja };
    });
    const rms = Math.sqrt((this.vib.x ** 2 + this.vib.y ** 2 + this.vib.z ** 2) / 3);
    const llenoEn = this.q > this.qSalida + 0.05 && nivel < CFG.flotAlta ? ((CFG.flotAlta - nivel) * CFG.tanqueL) / (this.q - this.qSalida) : null;
    const hmd = (this.tMax - this.tMin) > 0 ? this.tMax - this.tMin : 6;
    const etoHoy = 0.0023 * 16.6 * ((this.tMax + this.tMin) / 2 + 17.8) * Math.sqrt(Math.max(hmd, 1)); // Hargreaves (Ra Lima, dic.)
    const e = {
      fuente: "sim",
      hora: new Date(this.reloj),
      sol: { elev: this.sol.elev, azim: this.sol.azim, poa: this.poa, ghi: this.ghi, clima: this.clima },
      panel: { v: this.vPanel, i: this.iPanel, p: this.pPanel, pexp: this.pExp, wh: this.whPanel, pico: this.pico,
        pmax: this.pMax, inclinacion: this.panelInc, azimut: this.panelAz, seguidor: this.seguidor, suciedad: this.suciedad,
        limpiando: this.limpiando > 0, recortado: this.recortado },
      bateria: { soc: this.soc, v: vBateria(this.soc, this.pBat > 0.3), p: this.pBat },
      bomba: { on: this.bombaOn, pwm: this.pwm, i: this.iBomba, p: this.pBomba, wh: this.whBomba, temp: this.tMotor,
        vib: { ...this.vib, rms }, ciclos: this.ciclos, ...resumenMotor(this.mb, this.op) },
      agua: { caudal: this.q, salida: this.qSalida + this.qFuga, litrosIn: this.litrosIn, litrosOut: this.litrosOut,
        nivel: nivel * 100, litros: this.tanqueL, presion: this.op.presion, alta: nivel >= CFG.flotAlta, baja: nivel >= CFG.flotBaja,
        pozo: this.pozoL / CFG.pozoL * 100, ph: this.ph, llenoEn },
      zonas, sondas: [...this.humedad],
      clima: { t: this.tAire, hr: this.hr, p: this.pres, tSuelo: this.tSuelo, eto: etoHoy, etoInst: this.etoInst,
        riegoHoy: etoHoy * CFG.zonas.reduce((a, z) => a + z.kc, 0) * CFG.areaZonaM2 },
      modo: this.modo, estado: this.estadoBomba,
      horas: this.horas,
      sensores: { ina_panel: true, ina_bomba: true, bme280: true, vl53: true, ds18b20: true, mpu6050: true, mlx90614: true, ads1115: true, pozo: true, camara: false },
      fallasSim: { ...this.fallas },
      velocidad: this.velocidad,
    };
    e.diag = diagnosticar(e, this.fallas.fuga ? this.qFuga : 0);
    return e;
  }
}

/* ================================================================
   DIAGNÓSTICO (mismas reglas que el firmware)
   ================================================================ */
/* Valores del motor y la bomba que se muestran en el tablero */
export function resumenMotor(mb, op) {
  return {
    rpm: op.rpm, par: op.T, fcem: op.E, vAplicada: op.V, pEje: op.Peje, pHid: op.Phid,
    etaM: op.etaM * 100, etaB: op.etaB * 100, etaG: op.etaG * 100, whL: op.whL, presion: op.presion, altura: op.H, hEst: op.hEst,
    hf: op.hf, vAgua: op.vAgua, re: op.re, h0: op.H0, carga: op.Pel / mb.pn * 100,
    motor: { pn: mb.pn, rpm: mb.rpm, d: mb.d, pwmMax: mb.pwmMax, autoD: !!mb.autoD, manguera: mb.sis.D * 1000,
      ra: mb.Ra, kphi: mb.kphi, iarr: mb.Iarr, in: mb.In, rpm0: mb.w0 * 30 / Math.PI },
  };
}

export function diagnosticar(e, fugaDetectada = 0) {
  const d = [];
  const p = e.panel, b = e.bomba, a = e.agua;
  if (e.estado === "sin_altura") d.push({ id: "altura", nivel: "critico", titulo: "La bomba no alcanza la altura", texto: `A esta velocidad la bomba sólo levanta ${(b.h0 ?? 0).toFixed(2)} m y el tanque pide ${(b.hEst ?? 0).toFixed(2)} m. Suba la velocidad (PWM) o use una bomba de más capacidad.` });
  if (b.carga != null && b.on && b.carga > 110) d.push({ id: "sobrecarga", nivel: "aviso", titulo: "Motor sobrecargado", texto: `La bomba pide ${b.p?.toFixed(1)} W a un motor de ${b.motor?.pn} W (${b.carga.toFixed(0)} %). Se calentará más de lo normal.` });
  if (e.estado === "falla_seco") d.push({ id: "seco", nivel: "critico", titulo: "Bomba girando sin agua", texto: "Se apagó sola para protegerse. Revise el pozo o la toma; reintenta en 60 s." });
  if (e.estado === "obstruccion") d.push({ id: "obs", nivel: "critico", titulo: "Posible obstrucción", texto: "La bomba consume corriente normal pero no hay caudal. Revise el filtro y la manguera." });
  if (e.estado === "motor_caliente") d.push({ id: "temp", nivel: "critico", titulo: "Motor sobrecalentado", texto: `La bomba llegó a ${b.temp?.toFixed(0)} °C. Se detuvo hasta enfriarse.` });
  if (e.estado === "pozo_bajo" || (a.pozo != null && a.pozo < 12)) d.push({ id: "pozo", nivel: "aviso", titulo: "Pozo con poca agua", texto: `Nivel del pozo ${a.pozo?.toFixed(0)} %. La bomba no arranca bajo 8 %.` });
  const pMed = p.pmax != null ? p.pmax : (p.recortado ? null : p.p);   // con batería llena el MPPT recorta: no se juzga
  if (p.pexp != null && pMed != null && p.pexp > 6 && pMed < p.pexp * 0.8) {
    const perd = Math.round((1 - pMed / p.pexp) * 100);
    d.push({ id: "sucio", nivel: "aviso", titulo: "Panel sucio o con sombra", texto: `El panel rinde ${perd} % menos de lo esperado.`, accion: "limpiar" });
  }
  if (fugaDetectada > 0 || e.fugaDetectada) d.push({ id: "fuga", nivel: "aviso", titulo: "Posible fuga", texto: "El tanque baja más rápido que lo que sale por los goteros." });
  if (b.vib?.rms != null && b.vib.rms > 0.18) d.push({ id: "vib", nivel: "aviso", titulo: "Vibración anormal en la bomba", texto: `Vibración ${b.vib.rms.toFixed(2)} g (eje X dominante): posible desbalance o soporte flojo.` });
  if (b.temp != null && b.temp > 45 && e.estado !== "motor_caliente") d.push({ id: "tibio", nivel: "aviso", titulo: "Motor caliente", texto: `Temperatura de la bomba ${b.temp.toFixed(0)} °C.` });
  if (e.bateria?.soc != null && e.bateria.soc < 25) d.push({ id: "bat", nivel: "aviso", titulo: "Batería baja", texto: `Carga ${e.bateria.soc.toFixed(0)} %. Sólo se mantiene el control y los sensores.` });
  if (a.ph != null && (a.ph < 5.5 || a.ph > 7.8)) d.push({ id: "ph", nivel: "aviso", titulo: "pH del agua fuera de rango", texto: `pH ${a.ph.toFixed(1)}. Lo recomendable para riego es 5.5 – 7.5.` });
  e.zonas?.forEach((z) => { if (z.humedad != null && z.humedad < 22) d.push({ id: "seca" + z.id, nivel: "aviso", titulo: `${z.nombre} muy seca`, texto: `${z.cultivo}: humedad ${z.humedad.toFixed(0)} %.` }); });
  if (!d.length) d.push({ id: "ok", nivel: "ok", titulo: "Sistema normal", texto: "Todos los sensores dentro de rango." });
  return d;
}

/* ================================================================
   ESP32 REAL
   ================================================================ */
export class FuenteESP32 {
  constructor(base) {
    this.tipo = "real";
    this.base = base.replace(/\/$/, "");
    this.estado = null;
    this.latencia = 0;
    this.fallos = 0;
    this.conectado = false;
    this._horaEnviada = false;
    this.mb = new MotorBomba(cargarMotor());
  }
  setMotor(p) { this.mb.set(p); guardarMotor(this.mb); }
  async _get(ruta, ms = 2500) {
    const c = new AbortController(); const id = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(this.base + ruta, { signal: c.signal, cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const tipo = r.headers.get("content-type") || "";
      return tipo.includes("json") ? r.json() : r.text();
    } finally { clearTimeout(id); }
  }
  async probar() {
    const t0 = performance.now();
    const d = await this._get("/api", 3000);
    this.latencia = Math.round(performance.now() - t0);
    return d;
  }
  async leer() {
    const t0 = performance.now();
    try {
      if (!this._horaEnviada) { await this._get("/hora?t=" + Math.floor(Date.now() / 1000) + "&tz=" + new Date().getTimezoneOffset()); this._horaEnviada = true; }
      const d = await this._get("/api");
      this.latencia = Math.round(performance.now() - t0);
      this.fallos = 0; this.conectado = true;
      d.fuente = "real";
      d.hora = new Date();
      const s = posicionSol(d.hora);
      d.sol = { ...(d.sol || {}), elev: s.elev, azim: s.azim };
      // Velocidad, par y presión estimados sin sensor: ω = (V − I·Ra)/kΦ con los datos del INA219 y del caudalímetro
      if (d.bomba && d.bomba.i != null && d.bomba.rpm == null) {
        const est = this.mb.estimar({ duty: (d.bomba.pwm ?? 0) / 100, vBus: d.bateria?.v ?? 12.8, i: d.bomba.on ? d.bomba.i : 0, q: d.agua?.caudal });
        const op = { ...this.mb.operar({ duty: 0 }), rpm: est.rpm, T: est.T, E: est.E, V: (d.bomba.pwm ?? 0) / 100 * (d.bateria?.v ?? 12.8), Phid: est.Phid, Pel: est.Pel, presion: est.presion, H: est.H,
          etaG: est.Pel > 0 ? est.Phid / est.Pel : 0, whL: d.agua?.caudal > 0.05 ? est.Pel / (d.agua.caudal * 60) : null };
        Object.assign(d.bomba, resumenMotor(this.mb, op));
        d.agua = { ...(d.agua || {}), presion: est.presion };
      }
      if (!d.diag) d.diag = diagnosticar(d);
      this.estado = d;
      return d;
    } catch (err) {
      this.fallos++; this.conectado = this.fallos < 3 && this.conectado;
      throw err;
    }
  }
  setModo(m) { return this._get("/modo?m=" + m).catch(() => {}); }
  setValvula(z, m) { return this._get(`/valvula?z=${z + 1}&m=${m}`).catch(() => {}); }
  limpiarPanel() { return this._get("/limpiar").catch(() => {}); }
  setSeguidor(on) { return this._get("/seguidor?e=" + (on ? "on" : "off")).catch(() => {}); }
  reset() { return this._get("/reset").catch(() => {}); }
}

/* ================================================================
   HISTORIAL (para gráficos)
   ================================================================ */
export class Historial {
  constructor(max = 1440) { this.max = max; this.t = []; this.series = {}; }
  agregar(tSeg, valores) {
    this.t.push(tSeg);
    for (const k in valores) { (this.series[k] ||= []).push(valores[k]); }
    for (const k in this.series) while (this.series[k].length < this.t.length) this.series[k].unshift(null);
    if (this.t.length > this.max) { this.t.shift(); for (const k in this.series) this.series[k].shift(); }
  }
  ultimos(k, n) { const s = this.series[k] || []; return s.slice(-n); }
  limpiar() { this.t = []; this.series = {}; }
}
