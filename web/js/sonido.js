/* Sonido sintetizado con Web Audio (sin archivos). Los navegadores sólo permiten
   audio después del primer clic o toque: Sonido.iniciar() se llama en ese momento. */
const leer = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

export const Sonido = {
  ctx: null,
  activo: leer("agrosol_sonido") !== "0",
  iniciar() {
    if (this.ctx) { if (this.ctx.state === "suspended") this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.5;
    const eco = this.ctx.createDelay(); eco.delayTime.value = 0.21;
    const fb = this.ctx.createGain(); fb.gain.value = 0.3;
    const lp = this.ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2200;
    this.master.connect(this.ctx.destination);
    this.master.connect(eco); eco.connect(lp); lp.connect(fb); fb.connect(eco); lp.connect(this.ctx.destination);
  },
  alternar() { this.activo = !this.activo; guardar("agrosol_sonido", this.activo ? "1" : "0"); return this.activo; },
  _ok() { return this.activo && this.ctx; },
  tono(f, ini, dur, tipo = "sine", vol = 0.16, fFin = null) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime + ini;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = tipo; o.frequency.setValueAtTime(f, t);
    if (fFin) o.frequency.exponentialRampToValueAtTime(fFin, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  },
  // Remolino del vórtice: ruido filtrado que sube y baja
  remolino(dur = 2) {
    if (!this._ok()) return;
    const c = this.ctx, t = c.currentTime;
    const buf = c.createBuffer(1, c.sampleRate * dur, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 6;
    bp.frequency.setValueAtTime(220, t); bp.frequency.exponentialRampToValueAtTime(3200, t + dur * 0.8);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g); g.connect(this.master); src.start(t);
    [261.6, 329.6, 392, 523.3, 659.3].forEach((f, i) => this.tono(f, dur * 0.78 + i * 0.05, 1.8, "sine", 0.08));
  },
  entrada() { [392, 587.3, 784].forEach((f, i) => this.tono(f, i * 0.12, 1.6, "sine", 0.06)); },
  bombaOn() { [392, 493.9, 587.3, 784].forEach((f, i) => this.tono(f, i * 0.07, 1.1, "sine", 0.1)); },
  bombaOff() { [587.3, 440, 329.6].forEach((f, i) => this.tono(f, i * 0.09, 0.7, "triangle", 0.08)); },
  gota() { this.tono(1400 + Math.random() * 500, 0, 0.18, "sine", 0.05, 600); },
  lleno() { [1046.5, 1318.5, 1568].forEach((f, i) => { this.tono(f, i * 0.12, 1.8, "sine", 0.07); this.tono(f * 2.01, i * 0.12, 1.2, "sine", 0.02); }); },
  alarma() { for (let i = 0; i < 3; i++) { this.tono(880, i * 0.5, 0.22, "square", 0.04); this.tono(660, i * 0.5 + 0.25, 0.22, "square", 0.04); } },
  aviso() { this.tono(740, 0, 0.35, "triangle", 0.07); this.tono(988, 0.15, 0.5, "triangle", 0.06); },
  clic() { this.tono(2200, 0, 0.05, "triangle", 0.04, 1200); },
  valvula() { this.tono(180, 0, 0.25, "sawtooth", 0.025, 120); },
};
