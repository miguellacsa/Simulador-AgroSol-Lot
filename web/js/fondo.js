/* Fondo animado del dashboard: curvas de nivel que ondulan como andenes,
   halos de luz que se desplazan (sol, agua, cultivo) y partículas de polen/rocío. Ligero: 30 fps. */
export function iniciarFondo(lienzo) {
  const x = lienzo.getContext("2d");
  const reducir = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let W = 0, H = 0, ultimo = 0, t = 0, activo = true;
  const motas = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: 0.004 + Math.random() * 0.01, f: Math.random() * 6, r: 0.6 + Math.random() * 1.6, c: Math.random() < 0.6 ? "232,176,75" : "92,200,214" }));
  function tam() { W = lienzo.width = innerWidth; H = lienzo.height = innerHeight; }
  addEventListener("resize", tam); tam();

  const halos = [
    { c: "232,176,75", x: 0.12, y: 0.05, r: 0.55, a: 0.12, sx: 0.05, sy: 0.04, f: 0 },
    { c: "92,200,214", x: 0.92, y: 0.35, r: 0.5, a: 0.07, sx: 0.04, sy: 0.06, f: 2 },
    { c: "127,183,126", x: 0.45, y: 1.0, r: 0.6, a: 0.08, sx: 0.06, sy: 0.03, f: 4 },
  ];

  function cuadro(now) {
    if (!activo) return;
    requestAnimationFrame(cuadro);
    if (now - ultimo < 33) return;
    const dt = Math.min(0.1, (now - ultimo) / 1000); ultimo = now;
    if (!reducir) t += dt;
    x.fillStyle = "#060D0B"; x.fillRect(0, 0, W, H);
    for (const h of halos) {
      const cx = (h.x + Math.sin(t * 0.07 + h.f) * h.sx) * W, cy = (h.y + Math.cos(t * 0.05 + h.f) * h.sy) * H, r = h.r * Math.max(W, H);
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(${h.c},${h.a})`); g.addColorStop(1, `rgba(${h.c},0)`);
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
    // Curvas de nivel (andenes)
    const n = 18;
    for (let k = 0; k < n; k++) {
      const base = H * (0.12 + k * 0.052);
      const oro = k % 5 === 2;
      x.beginPath();
      for (let px = -20; px <= W + 20; px += 14) {
        const u = px / W;
        const y = base + Math.sin(u * 5.1 + t * 0.12 + k * 0.6) * 22 + Math.sin(u * 11.3 - t * 0.08 + k) * 8 + Math.sin(u * 2.2 + k * 0.3 + t * 0.05) * 34;
        px === -20 ? x.moveTo(px, y) : x.lineTo(px, y);
      }
      x.strokeStyle = oro ? "rgba(232,176,75,0.075)" : `rgba(127,183,126,${0.035 + (k % 3) * 0.012})`;
      x.lineWidth = oro ? 1.3 : 1;
      x.stroke();
    }
    // Partículas
    for (const m of motas) {
      m.y -= m.v * dt * 3; m.x += Math.sin(t * 0.4 + m.f) * 0.0004;
      if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); }
      const a = 0.25 + 0.35 * Math.sin(t * 1.7 + m.f) ** 2;
      x.fillStyle = `rgba(${m.c},${a})`;
      x.beginPath(); x.arc(m.x * W, m.y * H, m.r, 0, 6.3); x.fill();
    }
    // Viñeta
    const v = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.45)");
    x.fillStyle = v; x.fillRect(0, 0, W, H);
  }
  requestAnimationFrame(cuadro);
  return { detener() { activo = false; } };
}
