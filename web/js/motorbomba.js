/* AgroSol IoT · Modelo físico del conjunto motor CC + bomba centrífuga + tubería
   ---------------------------------------------------------------------------
   Motor de imanes permanentes (las mismas ecuaciones del curso):
       V = E + I·Ra        E = kΦ·ω        Tm = kΦ·I − Tf
   Bomba centrífuga con leyes de afinidad (impulsor de diámetro D a velocidad ω):
       H0 = ψ·(ω·D/2)²/g                    altura a válvula cerrada
       Qmax = φ·ω·D³                         caudal a descarga libre
       H(Q) = H0·[1 − (Q/Qmax)²]            curva de la bomba
       Pej(Q) = Pej,bep·(0,45 + 0,55·Q/Qbep) potencia en el eje (Qbep = 0,6·Qmax)
   Sistema (pozo → tanque elevado):
       Hsis(Q) = Hest + hf(Hazen-Williams) + K·v²/2g
   El punto de operación sale de igualar curva de bomba y curva del sistema, y la
   velocidad del motor sale de igualar el par del motor con el par que pide la bomba.
   Así, al cambiar la potencia, la velocidad o el impulsor cambian solos el caudal,
   la presión, la corriente, el consumo, las eficiencias y la temperatura. */

const G = 9.81, RHO = 1000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const PRESETS = {
  maqueta: { nombre: "Bomba de la maqueta · 18 W", pn: 18, rpm: 3000, d: 50, pwmMax: 100, autoD: false },
  economica: { nombre: "Mini bomba · 8 W", pn: 8, rpm: 2400, d: 50, pwmMax: 100, autoD: true },
  potente: { nombre: "Bomba de mayor capacidad · 40 W", pn: 40, rpm: 3600, d: 50, pwmMax: 100, autoD: true },
};

export const LIMITES = {
  pn: [6, 60, 1, "W"], rpm: [1200, 4800, 100, "rpm"], d: [30, 70, 1, "mm"], pwmMax: [20, 100, 1, "%"], manguera: [4, 16, 0.5, "mm"],
};

const CLAVE = "agrosol_motor";
export function cargarMotor() { try { return JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch (e) { return {}; } }
export function guardarMotor(mb) {
  try { localStorage.setItem(CLAVE, JSON.stringify({ pn: mb.pn, rpm: mb.rpm, d: mb.d, pwmMax: mb.pwmMax, autoD: mb.autoD, manguera: mb.sis.D * 1000 })); } catch (e) {}
}

export class MotorBomba {
  constructor(params = {}, sistema = {}) {
    this.vn = 12;                                   // tensión nominal del motor (bus de 12 V)
    this.sis = { L: 1.8, D: 0.006, C: 140, K: 6, hPozo: 0.25, hTanque: 0.6, hNivel: 0.18, ...sistema };
    const { nombre, ...base } = PRESETS.maqueta;
    this.set({ ...base, ...params });
  }

  /* Recalcula las constantes cuando el usuario cambia un parámetro */
  set(p) {
    const { manguera, nombre, ...resto } = p;
    if (manguera != null) this.sis.D = manguera / 1000;   // diámetro interno de la manguera de impulsión
    Object.assign(this, resto);
    const wn = this.rpm * Math.PI / 30;
    this.In = this.pn / this.vn;                    // corriente nominal
    this.Ra = 0.15 * this.vn / this.In;             // 15 % de pérdidas en el cobre a plena carga
    this.kphi = (this.vn - this.In * this.Ra) / wn; // constante de fcem (V·s/rad = N·m/A)
    this.Tn = this.kphi * this.In;
    this.Tc = 0.015 * this.Tn;                      // fricción de Coulomb (escobillas/sellos)
    this.B = 0.015 * this.Tn / wn;                  // fricción viscosa
    this.wn = wn;
    this.Iarr = this.vn / this.Ra;                  // corriente de arranque sin rampa
    this.w0 = this.vn / this.kphi;                  // velocidad en vacío
    this.Rth = 12 / (0.18 * this.pn);               // K/W: +12 °C con las pérdidas nominales, sumergida
    this.etaMax = clamp(0.22 + 0.004 * this.pn, 0.22, 0.42); // las bombas pequeñas rinden menos
    if (this.autoD) this.acoplar();
    return this;
  }

  /* Elige el impulsor para que, a plena velocidad, la bomba cargue al motor al 70 % de su potencia nominal */
  acoplar(carga = 0.7) {
    let lo = 20, hi = 120;
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2; this.d = m;
      (this.operar({ duty: 1, vBus: 12.8, nivel: 0.5 }).Pel < carga * this.pn ? (lo = m) : (hi = m));
    }
    this.d = Math.round((lo + hi) / 2);
  }

  /* Leyes de afinidad: dependen de la velocidad ω y del impulsor D */
  bomba(w) {
    const D = this.d / 1000, u = w * D / 2;
    const H0 = 0.55 * u * u / G;                    // coeficiente de presión ψ = 0,55
    const Qmax = 0.0042 * w * D ** 3;               // coeficiente de caudal φ (m³/s)
    const Qb = 0.6 * Qmax, Hb = H0 * (1 - 0.36);
    const Pbep = RHO * G * Qb * Hb / this.etaMax;   // potencia en el eje en el punto de mejor eficiencia
    return { H0, Qmax, Qb, Pbep };
  }
  hBomba(Q, b) { return b.H0 * (1 - (Q / b.Qmax) ** 2); }
  pEje(Q, b, densidad = 1) { return b.Pbep * (0.45 + 0.55 * Q / b.Qb) * densidad; }

  /* Curva del sistema (m) para un caudal Q (m³/s) */
  hSistema(Q, hEst, kExtra = 1) {
    const s = this.sis, A = Math.PI * s.D ** 2 / 4, v = Q / A;
    const hf = Q > 0 ? 10.67 * s.L * Q ** 1.852 / (s.C ** 1.852 * s.D ** 4.87) : 0;
    return hEst + hf + s.K * kExtra * v * v / (2 * G);
  }
  hEstatica(nivel = 0.5) { const s = this.sis; return s.hPozo + s.hTanque + clamp(nivel, 0, 1) * s.hNivel; }

  /* Punto de operación hidráulico a una velocidad ω */
  puntoHidraulico(w, hEst, kExtra = 1) {
    const b = this.bomba(w);
    if (w <= 0 || b.H0 <= hEst) return { Q: 0, H: b.H0, b };
    let lo = 0, hi = b.Qmax;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; (this.hBomba(m, b) - this.hSistema(m, hEst, kExtra) > 0 ? (lo = m) : (hi = m)); }
    const Q = (lo + hi) / 2;
    return { Q, H: this.hBomba(Q, b), b };
  }

  /* Operación completa: tensión aplicada → velocidad, corriente, caudal, presión, potencias */
  operar({ duty = 1, vBus = 12.8, nivel = 0.5, seco = false, obstruccion = false } = {}) {
    const V = clamp(duty, 0, 1) * vBus;
    const hEst = this.hEstatica(nivel);
    if (V < 0.05) return this._cero(hEst);
    const kExtra = obstruccion ? 4000 : 1;          // filtro tapado: la curva del sistema se vuelve casi vertical
    const dens = seco ? 0.02 : 1;                   // en seco el impulsor sólo mueve aire
    const parCarga = (w) => {
      const p = seco ? { Q: 0, H: 0, b: this.bomba(w) } : this.puntoHidraulico(w, hEst, kExtra);
      return { p, T: w > 1e-3 ? this.pEje(p.Q, p.b, dens) / w : 0 };
    };
    const parMotor = (w) => this.kphi * (V - this.kphi * w) / this.Ra - this.Tc - this.B * w;
    let w = 0, carga;
    if (parMotor(0) <= 0) { carga = parCarga(0); }  // rotor bloqueado: no vence la fricción
    else {
      let lo = 0, hi = V / this.kphi;
      for (let i = 0; i < 46; i++) { const m = (lo + hi) / 2; (parMotor(m) - parCarga(m).T > 0 ? (lo = m) : (hi = m)); }
      w = (lo + hi) / 2; carga = parCarga(w);
    }
    const I = Math.max(0, (V - this.kphi * w) / this.Ra);
    const E = this.kphi * w, Pel = V * I;
    const Peje = w * carga.T;
    const Q = carga.p.Q, H = seco ? 0 : carga.p.H;
    const Phid = RHO * G * Q * H;
    const Ploss = I * I * this.Ra + (this.Tc + this.B * w) * w;
    const A = Math.PI * this.sis.D ** 2 / 4, vAgua = Q / A;
    const qLmin = Q * 60000;
    return {
      duty, V, w, rpm: w * 30 / Math.PI, I, E, T: this.kphi * I, Pel, Peje, Phid, Ploss,
      q: qLmin, H, hEst, hf: Math.max(0, H - hEst), presion: RHO * G * H / 1000,  // kPa (manométrica a la salida)
      etaM: Pel > 0 ? Peje / Pel : 0, etaB: Peje > 0 ? Phid / Peje : 0, etaG: Pel > 0 ? Phid / Pel : 0,
      whL: qLmin > 0.05 ? Pel / (qLmin * 60) : null, vAgua, re: vAgua * this.sis.D / 1.0e-6,
      H0: carga.p.b.H0, Qmax: carga.p.b.Qmax * 60000, bloqueado: w === 0, sinAltura: !seco && !obstruccion && w > 0 && Q === 0,
      tObjetivo: 20 + this.Rth * Ploss * (seco ? 3 : 1),
    };
  }
  _cero(hEst) {
    return { duty: 0, V: 0, w: 0, rpm: 0, I: 0, E: 0, T: 0, Pel: 0, Peje: 0, Phid: 0, Ploss: 0, q: 0, H: 0, hEst, hf: 0, presion: 0,
      etaM: 0, etaB: 0, etaG: 0, whL: null, vAgua: 0, re: 0, H0: 0, Qmax: 0, bloqueado: false, sinAltura: false, tObjetivo: 20 };
  }

  /* Estimación sin sensor de velocidad (modo ESP32 real): ω = (V − I·Ra)/kΦ */
  estimar({ duty, vBus, i, q }) {
    const V = duty * vBus;
    const w = Math.max(0, (V - i * this.Ra) / this.kphi);
    const b = this.bomba(w), Q = (q ?? 0) / 60000;
    const H = Q > 0 && Q < b.Qmax ? this.hBomba(Q, b) : 0;
    return { rpm: w * 30 / Math.PI, E: this.kphi * w, T: this.kphi * i, presion: RHO * G * H / 1000, H, Phid: RHO * G * Q * H, Pel: V * i };
  }

  /* Curvas para los gráficos: H–Q de la bomba y del sistema, y barrido de PWM */
  graficas(vBus = 12.8, nivel = 0.5, wActual = null) {
    const hEst = this.hEstatica(nivel);
    const op100 = this.operar({ duty: this.pwmMax / 100, vBus, nivel });
    const wRef = wActual && wActual > 0 ? wActual : op100.w;
    const bRef = this.bomba(Math.max(wRef, 1)), bNom = this.bomba(this.wn), bVacio = this.bomba(vBus / this.kphi);
    const qTope = bVacio.Qmax * 60000 * 1.02, N = 48;
    const x = [], hAct = [], hMax = [], hSis = [];  // hMax: curva a la velocidad nominal del motor
    for (let k = 0; k <= N; k++) {
      const ql = qTope * k / N, Q = ql / 60000; x.push(+ql.toFixed(3));
      hAct.push(Q <= bRef.Qmax ? this.hBomba(Q, bRef) : null);
      hMax.push(Q <= bNom.Qmax ? this.hBomba(Q, bNom) : null);
      const hs = this.hSistema(Q, hEst);
      hSis.push(hs <= bVacio.H0 * 1.35 ? hs : null);          // se corta arriba para que la escala muestre el cruce
    }
    const barrido = { pwm: [], q: [], pel: [], presion: [] };
    for (let p = 0; p <= 100; p += 4) {
      const o = this.operar({ duty: p / 100, vBus, nivel });
      barrido.pwm.push(p); barrido.q.push(+o.q.toFixed(3)); barrido.pel.push(+o.Pel.toFixed(2)); barrido.presion.push(+o.presion.toFixed(2));
    }
    return { x, hAct, hMax, hSis, barrido, hEst };
  }
}
