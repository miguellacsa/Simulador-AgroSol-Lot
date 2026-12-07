/* AgroSol IoT · Dashboard
   Mismo tablero para las dos modalidades: Simulación (modelo físico + gemelo 3D) y ESP32 real. */
import { Simulador, Historial, CFG } from "./datos.js";
import { Gemelo } from "./gemelo3d.js";
import { Camara } from "./camara.js";
import { Sonido } from "./sonido.js";
import { iniciarFondo } from "./fondo.js";
import { PRESETS, LIMITES } from "./motorbomba.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gsap = window.gsap;
const uPlot = window.uPlot;

const VISTAS = {
  general: ["Panel general", "Todo el sistema de un vistazo"],
  energia: ["Energía solar", "Panel A1, MPPT A2 y batería A3"],
  agua: ["Agua y riego", "Bomba D1, tanque elevado D3, válvulas D2 y goteo D4"],
  cultivos: ["Cultivos y cámara", "Supervisión visual y salud de las plantas"],
  clima: ["Clima", "Nodo de clima C4 y evapotranspiración"],
  bomba: ["Bomba y diagnóstico", "Motor, vibración y autodiagnóstico"],
  gemelo: ["Simulación 3D", "Gemelo digital del sistema en el campo"],
  dimensionar: ["Dimensionamiento", "Panel y bomba exactos para cada terreno"],
};
const TXT_ESTADO = {
  llenando: ["Llenando el tanque", "la bomba sube agua con energía solar", "cian"],
  lleno: ["Tanque lleno", "energía guardada como agua en altura", "verde"],
  esperando_sol: ["Esperando sol", "sin energía suficiente para bombear", "tenue"],
  en_espera: ["En espera", "el goteo riega por gravedad", "oro"],
  falla_seco: ["Bomba sin agua", "se apagó sola para protegerse", "rojo"],
  obstruccion: ["Obstrucción", "hay corriente pero no caudal", "rojo"],
  motor_caliente: ["Motor caliente", "detenida hasta enfriarse", "rojo"],
  pozo_bajo: ["Pozo bajo", "no hay agua para bombear", "oro"],
  sin_altura: ["Sin altura suficiente", "la bomba gira, pero a esta velocidad no sube el agua", "rojo"],
};
const COLOR = { cian: "#5CC8D6", verde: "#7FB77E", tenue: "#687069", oro: "#E8B04B", rojo: "#E0614B" };
const AYUDA_MODO = {
  auto: "El ESP32 decide: bombea cuando hay sol (o batería) y el tanque no está lleno.",
  on: "Bomba encendida a mano. Las protecciones siguen activas.",
  off: "Bomba apagada a mano. El riego por goteo continúa por gravedad.",
};

export function iniciarDashboard(modo, fuenteReal) {
  const app = $("#app");
  app.hidden = false;
  app.classList.toggle("real", modo === "real");
  const fondo = iniciarFondo($("#lienzoFondo"));
  const fuente = modo === "real" ? fuenteReal : new Simulador();
  const hist = new Historial(1440);
  const vib = new Historial(150);
  const gemelo = new Gemelo();
  const camara = new Camara(gemelo, modo);
  let e = null, previo = null, vista = "general", analisis = null, sinLuz = false, ultimoHist = 0, diagPrevios = new Set();

  /* ---------------- Encabezado y modo ---------------- */
  $("#latModoTitulo").textContent = modo === "real" ? "ESP32 en vivo" : "Simulación";
  $("#latModoSub").textContent = modo === "real" ? fuente.base.replace("http://", "") : "Gemelo digital";
  $$("[data-fuente-txt]").forEach((n) => (n.textContent = modo === "real" ? "reales del ESP32" : "simulados"));
  VISTAS.gemelo[1] = modo === "real" ? "Gemelo digital con los datos en vivo del ESP32" : "Gemelo digital: mueve la hora, el clima y provoca fallas";

  /* ---------------- Navegación ---------------- */
  function irA(v) {
    vista = v;
    $$("#nav button").forEach((b) => b.classList.toggle("activo", b.dataset.vista === v));
    $$(".vista").forEach((s) => s.classList.toggle("activa", s.dataset.vista === v));
    $("#tituloVista").textContent = VISTAS[v][0]; $("#subtituloVista").textContent = VISTAS[v][1];
    app.classList.remove("menu-abierto");
    montarCamara();
    requestAnimationFrame(() => { Object.values(graficos).forEach((g) => g?.ajustar()); pintarGraficos(); });
    const sec = $(`.vista[data-vista="${v}"]`);
    if (v !== "gemelo") gsap.from(sec.querySelectorAll(".kpi, .tarjeta, .cta-sim, .tira"), { opacity: 0, y: 18, duration: 0.6, ease: "power3.out", stagger: 0.04, clearProps: "all" });
  }
  function montarCamara() {
    if (vista === "gemelo") { camara.desmontar(); gemelo.montar($('[data-camara="gemelo"]'), "orbital"); }
    else if (vista === "general" || vista === "cultivos") camara.montar($(`[data-camara="${vista}"]`));
    else { camara.desmontar(); gemelo.desmontar(); }
  }
  $$("#nav button").forEach((b) => b.addEventListener("click", () => { Sonido.clic(); irA(b.dataset.vista); }));
  document.addEventListener("click", (ev) => { const b = ev.target.closest("[data-ir]"); if (b) { Sonido.clic(); irA(b.dataset.ir); } });
  $("#btnMenu").addEventListener("click", () => app.classList.toggle("menu-abierto"));
  $("#btnSalir").addEventListener("click", () => { location.href = location.pathname; });
  $("#btnPantalla").addEventListener("click", () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}); });
  const pintarSonido = () => $("#btnSonido").classList.toggle("mudo", !Sonido.activo);
  $("#btnSonido").addEventListener("click", () => { Sonido.iniciar(); Sonido.alternar(); pintarSonido(); Sonido.clic(); });
  pintarSonido();
  $("#btnCampana").addEventListener("click", (ev) => { ev.stopPropagation(); $("#panelAlertas").hidden = !$("#panelAlertas").hidden; });
  document.addEventListener("click", (ev) => { if (!ev.target.closest("#panelAlertas, #btnCampana")) $("#panelAlertas").hidden = true; });

  /* ---------------- Controles ---------------- */
  const selModo = $("#selModo");
  $$("#selModo button").forEach((b) => b.addEventListener("click", () => { Sonido.clic(); fuente.setModo(b.dataset.m); marcarModo(b.dataset.m); }));
  function marcarModo(m) {
    const i = { auto: 0, on: 1, off: 2 }[m] ?? 0;
    $$("#selModo button").forEach((b, k) => b.classList.toggle("activo", k === i));
    const d = $(".sel-desliz", selModo);
    d.style.transform = `translateX(${i * 100}%)`;
    d.style.background = i === 1 ? "linear-gradient(180deg,#A6EEF5,#5CC8D6)" : i === 2 ? "linear-gradient(180deg,#F2B9AB,#E0614B)" : "linear-gradient(180deg,#F7D98E,#E8B04B)";
  }
  $("#chkSeguidor").addEventListener("change", (ev) => { Sonido.clic(); fuente.setSeguidor(ev.target.checked); });
  $("#btnLimpiar").addEventListener("click", () => { Sonido.valvula(); fuente.limpiarPanel(); aviso("Limpiaparabrisas en marcha", "ok"); });
  $$("#fallas input").forEach((c) => c.addEventListener("change", () => { Sonido.clic(); fuente.setFalla?.(c.dataset.falla, c.checked); }));
  $("#chkMascara").addEventListener("change", (ev) => camara.setMascara(ev.target.checked));
  $$("#hudCamaras button").forEach((b) => b.addEventListener("click", () => {
    $$("#hudCamaras button").forEach((x) => x.classList.toggle("activo", x === b));
    if (b.dataset.cam === "cultivo") gemelo.setCamara("cultivo"); else gemelo.setCamara(b.dataset.cam);
  }));
  $("#chkEtiquetas").addEventListener("change", (ev) => gemelo.setEtiquetas(ev.target.checked));
  if (modo === "sim") {
    const rng = $("#rngHora");
    rng.addEventListener("input", () => fuente.setHora(+rng.value));
    $$("#hudVel button").forEach((b) => b.addEventListener("click", () => { $$("#hudVel button").forEach((x) => x.classList.toggle("activo", x === b)); fuente.velocidad = +b.dataset.vel; }));
    $$("#hudClima button").forEach((b) => b.addEventListener("click", () => { $$("#hudClima button").forEach((x) => x.classList.toggle("activo", x === b)); fuente.clima = b.dataset.c; }));
  }

  /* ---------------- Zonas (se construyen una vez) ---------------- */
  function construirZonas(cont, conControl) {
    cont.innerHTML = CFG.zonas.map((z, i) => `
      <div class="zona" data-zona="${i}">
        <div class="zona-cab"><b>${z.nombre} · ${z.cultivo}</b><span data-z="estado">—</span></div>
        <div class="zona-val"><span data-z="hum">—</span><small> %</small></div>
        <div class="barra"><i data-z="barra"></i></div>
        <div class="zona-pie"><span data-z="pie">—</span>${conControl ? `<span class="zona-modo">${["auto", "on", "off"].map((m) => `<button data-zm="${m}">${m === "auto" ? "Auto" : m === "on" ? "Abrir" : "Cerrar"}</button>`).join("")}</span>` : ""}</div>
      </div>`).join("");
    if (conControl) $$("[data-zm]", cont).forEach((b) => b.addEventListener("click", () => { Sonido.valvula(); const z = +b.closest("[data-zona]").dataset.zona; fuente.setValvula(z, b.dataset.zm); }));
  }
  construirZonas($("#zonasGeneral"), false);
  construirZonas($("#zonasCtrl"), true);
  $("#zonasSalud").innerHTML = CFG.zonas.map((z, i) => `
    <div class="zs" data-zs="${i}"><div class="anillo"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" class="an-fondo"/><circle cx="60" cy="60" r="50" class="an-valor"/></svg><b><span>—</span><small>%</small></b></div>
    <div><h3>${z.nombre} · ${z.cultivo}</h3><p data-zs-txt>—</p></div></div>`).join("");

  function pintarZonas() {
    (e.zonas || []).forEach((z, i) => {
      const seca = z.humedad != null && z.humedad < CFG.zonas[i].on;
      $$(`.zona[data-zona="${i}"]`).forEach((n) => {
        n.classList.toggle("regando", !!z.valvula); n.classList.toggle("seca", seca && !z.valvula);
        $("[data-z=hum]", n).textContent = z.humedad != null ? z.humedad.toFixed(0) : "—";
        $("[data-z=estado]", n).textContent = z.valvula ? "regando ahora" : seca ? "seca" : "húmeda · no riega";
        $("[data-z=barra]", n).style.width = (z.humedad ?? 0) + "%";
        $("[data-z=pie]", n).textContent = `objetivo ${CFG.zonas[i].on}–${CFG.zonas[i].off} % · válvula ${z.valvula ? "abierta" : "cerrada"}`;
        $$("[data-zm]", n).forEach((b) => b.classList.toggle("activo", b.dataset.zm === (z.modo || "auto")));
      });
      const zs = $(`[data-zs="${i}"]`);
      if (zs) {
        anillo($(".anillo", zs), z.salud ?? 0);
        $(".anillo b span", zs).textContent = z.salud != null ? z.salud.toFixed(0) : "—";
        const dif = z.tHoja != null && e.clima?.t != null ? z.tHoja - e.clima.t : null;
        $("[data-zs-txt]", zs).textContent = `Humedad ${z.humedad?.toFixed(0) ?? "—"} %` + (dif != null ? ` · hoja ${dif >= 0 ? "+" : ""}${dif.toFixed(1)} °C sobre el aire` : "") + (dif != null && dif > 0.5 ? ": estrés, la planta transpira poco." : ": transpira con normalidad.");
      }
    });
  }
  function anillo(el, v) {
    const c = $(".an-valor", el); if (!c) return;
    c.style.strokeDashoffset = 314.16 * (1 - clamp(v, 0, 100) / 100);
    c.style.stroke = v >= 75 ? "#7FB77E" : v >= 50 ? "#E8B04B" : "#E0614B";
  }

  /* ---------------- Derivados para el texto ---------------- */
  function derivados() {
    const zs = e.zonas || [];
    const saludZ = zs.length ? zs.reduce((a, z) => a + (z.salud ?? 0), 0) / zs.length : null;
    const salud = analisis ? (saludZ != null ? saludZ * 0.5 + analisis.salud * 0.5 : analisis.salud) : saludZ;
    const [ec, el, col] = TXT_ESTADO[e.estado] || TXT_ESTADO.en_espera;
    const peor = (e.diag || []).find((d) => d.nivel === "critico") || (e.diag || []).find((d) => d.nivel === "aviso");
    const humMedia = zs.length ? zs.reduce((a, z) => a + (z.humedad ?? 0), 0) / zs.length : null;
    const difHoja = zs.length && e.clima?.t != null && zs[0].tHoja != null ? zs.reduce((a, z) => a + z.tHoja, 0) / zs.length - e.clima.t : null;
    const real = e.fuente === "real";
    return {
      vals: { salud, humMedia, difHoja, epot: (e.agua?.litros ?? 0) * 9.81 * CFG.tanqueAltura, suciedadPct: (e.panel?.suciedad ?? 0) * 100 * 1.6, analisis: analisis || {} },
      txt: {
        saludTxt: salud == null ? "—" : salud >= 80 ? "Excelente" : salud >= 60 ? "Atención" : "Estrés",
        batTxt: e.bateria?.soc == null ? "sin medición" : e.bateria.p > 0.3 ? `cargando +${e.bateria.p.toFixed(1)} W` : `${e.bateria.v?.toFixed(2)} V`,
        tanqueTxt: e.agua?.alta ? "lleno" : e.agua?.llenoEn ? `lleno en ${Math.ceil(e.agua.llenoEn)} min` : e.agua?.baja ? "nivel medio" : "nivel bajo",
        estadoCorto: peor ? (peor.nivel === "critico" ? "Falla" : "Aviso") : "Normal",
        estadoLargo: peor ? peor.titulo : `${ec.toLowerCase()} · ${el}`,
        analisisTxt: sinLuz ? "Poca luz: análisis en pausa" : !analisis ? (modo === "real" && camara.camRealOk !== true ? "Conecta la ESP32-CAM" : "Analizando…") : analisis.salud >= 80 ? "Cultivo saludable" : analisis.salud >= 60 ? "Leve amarillamiento" : "Estrés visible",
        conexTxt: real ? (fuente.conectado ? `${fuente.latencia} ms` : "sin señal") : "simulada",
        modoAyuda: AYUDA_MODO[e.modo] || "",
        bombaTxt: e.bomba?.on ? "encendida" : (TXT_ESTADO[e.estado]?.[0] || "apagada"),
        llenoTxt: e.agua?.llenoEn ? `Se llena en ${Math.ceil(e.agua.llenoEn)} min` : e.agua?.alta ? "Flotador alto activo: bomba detenida" : "",
        camInfo: `Cama de cultivo · ${camara.usandoReal ? (camara.camRealOk === false ? "ESP32-CAM sin conexión" : "ESP32-CAM 192.168.4.50") : "cámara virtual del gemelo"}`,
      },
      estado: [ec, el, col], peor,
    };
  }

  /* ---------------- Pintado general ---------------- */
  const leer = (obj, ruta) => ruta.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
  function pintar() {
    if (!e) return;
    const D = derivados();
    const datos = { ...e, ...D.vals };
    $$("[data-v]").forEach((n) => {
      const v = leer(datos, n.dataset.v);
      const dec = +(n.dataset.d ?? 1);
      n.textContent = v == null || Number.isNaN(v) ? "—" : (n.hasAttribute("data-signo") && v > 0 ? "+" : "") + (+v).toFixed(dec);
    });
    $$("[data-t]").forEach((n) => { const t = D.txt[n.dataset.t]; if (t != null) n.textContent = t; });
    $$("[data-w]").forEach((n) => { const v = leer(datos, n.dataset.w); n.style.width = clamp(v ?? 0, 0, 100) + "%"; });
    $$("[data-h]").forEach((n) => { const v = leer(datos, n.dataset.h); n.style.height = clamp(v ?? 0, 0, 100) + "%"; });
    $$("[data-on]").forEach((n) => n.classList.toggle("on", !!leer(datos, n.dataset.on)));
    // KPI de estado
    const ke = $("#kpiEstado"); ke.dataset.tono = D.peor ? (D.peor.nivel === "critico" ? "rojo" : "oro") : "verde";
    // Anillo de análisis
    anillo($('[data-anillo="salud"]'), analisis?.salud ?? 0);
    const anEst = $(".an-estado"); if (anEst) anEst.style.color = !analisis ? "#A3A79C" : analisis.salud >= 80 ? "#7FB77E" : analisis.salud >= 60 ? "#E8B04B" : "#E0614B";
    // Medidor grande de energía
    const mg = $('[data-medidor="panel.p"]'); const max = +mg.dataset.max;
    $(".m-valor", mg).style.strokeDashoffset = 282.7 * (1 - clamp((e.panel?.p ?? 0) / max, 0, 1));
    $(".m-esperado", mg).style.strokeDashoffset = -282.7 * clamp((e.panel?.pexp ?? 0) / max, 0, 1);
    // Flujo de energía: animación sólo si hay potencia
    $("#flujoEnergia").style.setProperty("--flujo", (e.panel?.p ?? 0) > 0.5 ? 1 : 0.1);
    // Brújula
    $("#brujulaSol").style.transform = `rotate(${(e.sol?.azim ?? 0) + 180}deg)`;
    $("#brujulaSol").style.opacity = (e.sol?.elev ?? 0) > 0 ? 1 : 0.25;
    $("#brujulaPanel").style.transform = `rotate(${e.panel?.azimut ?? 0}deg)`;
    $("#chkSeguidor").checked = !!e.panel?.seguidor;
    $("#btnLimpiar span").textContent = e.panel?.limpiando ? "Limpiando…" : "Limpiar panel";
    marcarModo(e.modo);
    pintarZonas();
    pintarAlertas();
    pintarRecos();
    pintarReloj();
    // HUD 3D
    const [ec, el, col] = D.estado;
    $("#hudEstado").textContent = ec; $("#hudDetalle").textContent = el; $("#hudPunto").style.background = COLOR[col]; $("#hudPunto").style.boxShadow = `0 0 12px ${COLOR[col]}`;
    // Fallas (sólo simulación)
    if (e.fallasSim) $$("#fallas input").forEach((c) => { c.checked = !!e.fallasSim[c.dataset.falla]; });
    // Contadores de alertas
    const n = (e.diag || []).filter((d) => d.nivel !== "ok").length;
    $("#campanaN").hidden = !n; $("#campanaN").textContent = n;
    $("#navDiag").hidden = !n; $("#navDiag").textContent = n;
  }

  function pintarReloj() {
    const h = e.hora instanceof Date ? e.hora : new Date();
    const hh = h.toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit", hour12: false });
    $("#reloj").textContent = hh;
    $("#relojSub").textContent = modo === "sim" ? `simulado ×${fuente.velocidad}` : h.toLocaleDateString("es-PE", { day: "numeric", month: "short" });
    $("#hudHora").textContent = hh;
    if (modo === "sim" && document.activeElement !== $("#rngHora")) $("#rngHora").value = h.getHours() + h.getMinutes() / 60;
    camara.ponerHora(h.toLocaleTimeString("es-PE", { hour12: false }));
    const cf = $("#chipFuente");
    if (modo === "sim") { cf.className = "chip-fuente"; $("#chipFuenteTxt").textContent = `Simulación`; }
    else { cf.className = "chip-fuente " + (fuente.conectado ? "real" : "mal"); $("#chipFuenteTxt").textContent = fuente.conectado ? `ESP32 · ${fuente.latencia} ms` : "Sin conexión"; }
  }

  const ICONO = { critico: "#i-alerta", aviso: "#i-alerta", ok: "#i-check" };
  function itemAlerta(d, hora) {
    return `<li class="${d.nivel}"><svg><use href="${ICONO[d.nivel]}"/></svg><div><b>${d.titulo}</b><span>${d.texto}</span>${d.accion === "limpiar" ? ` <button data-accion="limpiar">Limpiar ahora</button>` : ""}</div><small>${hora}</small></li>`;
  }
  let firmaAlertas = "";
  function pintarAlertas() {
    const firma = (e.diag || []).map((d) => d.id + d.texto).join("|");
    if (firma === firmaAlertas) return;
    firmaAlertas = firma;
    const hora = (e.hora || new Date()).toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit", hour12: false });
    const html = (e.diag || []).map((d) => itemAlerta(d, hora)).join("");
    $("#alertasGeneral").innerHTML = html; $("#alertasBomba").innerHTML = html;
    $("#panelAlertas").innerHTML = `<ul class="alertas">${html}</ul>`;
    $$('[data-accion="limpiar"]').forEach((b) => (b.onclick = () => { fuente.limpiarPanel(); Sonido.valvula(); aviso("Limpiaparabrisas en marcha", "ok"); }));
  }

  let firmaRecos = "";
  function pintarRecos() {
    const r = [];
    (e.zonas || []).forEach((z, i) => {
      if (z.valvula) r.push(["cian", "#i-gota", `Regando ${z.nombre} · ${z.cultivo}`, `Humedad ${z.humedad.toFixed(0)} % → objetivo ${CFG.zonas[i].off} %.`]);
      else if (z.humedad < CFG.zonas[i].on) r.push(["oro", "#i-gota", `${z.nombre} necesita agua`, `Humedad ${z.humedad.toFixed(0)} %, pero el tanque está bajo.`]);
    });
    const sucio = (e.diag || []).find((d) => d.id === "sucio");
    if (sucio) r.push(["oro", "#i-limpiar", "Limpiar el panel", sucio.texto, "limpiar"]);
    if ((e.clima?.etoInst ?? 0) > 0.45) r.push(["oro", "#i-sol", "Día caluroso", `ETo alta (${(e.clima.eto ?? 0).toFixed(1)} mm/día): el sistema adelanta el riego.`]);
    const dz = (e.zonas || []).find((z) => z.tHoja != null && e.clima?.t != null && z.tHoja - e.clima.t > 0.5);
    if (dz) r.push(["oro", "#i-hoja", `Estrés térmico en ${dz.nombre}`, `La hoja está ${(dz.tHoja - e.clima.t).toFixed(1)} °C sobre el aire.`]);
    if ((e.sol?.elev ?? 0) < 0) r.push(["cian", "#i-tanque", "Riego nocturno por gravedad", `El tanque guarda ${(e.agua?.litros ?? 0).toFixed(1)} L sin usar baterías.`]);
    if ((e.bateria?.soc ?? 0) > 95 && e.panel?.recortado && !e.agua?.alta) r.push(["verde", "#i-sol", "Energía de sobra", "Batería llena: buen momento para llenar el tanque en modo manual."]);
    if (!r.length) r.push(["verde", "#i-check", "Todo en orden", "Cultivos con humedad adecuada y equipos dentro de rango."]);
    const top = r.slice(0, 3);
    const firma = top.map((x) => x[2] + x[3]).join("|");
    if (firma === firmaRecos) return; firmaRecos = firma;
    $("#recos").innerHTML = top.map(([c, ic, t, d, acc]) => `<li class="${c}"><i><svg><use href="${ic}"/></svg></i><div><b>${t}</b><span>${d}</span>${acc ? `<br><button data-accion="limpiar">Limpiar ahora</button>` : ""}</div></li>`).join("");
    $$('#recos [data-accion="limpiar"]').forEach((b) => (b.onclick = () => { fuente.limpiarPanel(); Sonido.valvula(); aviso("Limpiaparabrisas en marcha", "ok"); }));
  }

  /* ---------------- Eventos con sonido ---------------- */
  function eventos() {
    if (!previo) { previo = e; return; }
    if (e.bomba?.on && !previo.bomba?.on) { Sonido.bombaOn(); aviso("Bomba encendida · el agua sube al tanque", "agua"); }
    if (!e.bomba?.on && previo.bomba?.on) Sonido.bombaOff();
    if (e.agua?.alta && !previo.agua?.alta) { Sonido.lleno(); aviso("Tanque lleno · energía guardada como agua", "ok"); }
    (e.zonas || []).forEach((z, i) => { if (z.valvula !== previo.zonas?.[i]?.valvula) { Sonido.valvula(); aviso(`${z.nombre} (${z.cultivo}): válvula ${z.valvula ? "abierta, regando" : "cerrada"}`, "agua"); } });
    const actuales = new Set((e.diag || []).filter((d) => d.nivel !== "ok").map((d) => d.id));
    for (const d of e.diag || []) if (d.nivel !== "ok" && !diagPrevios.has(d.id)) { d.nivel === "critico" ? Sonido.alarma() : Sonido.aviso(); aviso(d.titulo, d.nivel === "critico" ? "mal" : ""); }
    diagPrevios = actuales;
    if (e.bomba?.on && Math.random() < 0.15) Sonido.gota();
    previo = e;
  }

  /* ---------------- Historial y gráficos ---------------- */
  function registrar() {
    const tSeg = Math.floor((e.hora?.getTime?.() ?? Date.now()) / 1000);
    const paso = modo === "sim" ? 60 : 10;
    if (tSeg - ultimoHist >= paso || tSeg < ultimoHist) {
      if (tSeg < ultimoHist) hist.limpiar();
      ultimoHist = tSeg;
      hist.agregar(tSeg, {
        p: e.panel?.p ?? null, pexp: e.panel?.pexp ?? null, q: e.agua?.caudal ?? null, nivel: e.agua?.nivel ?? null, soc: e.bateria?.soc ?? null,
        h1: e.zonas?.[0]?.humedad ?? null, h2: e.zonas?.[1]?.humedad ?? null, t: e.clima?.t ?? null, hr: e.clima?.hr ?? null,
        salud: derivados().vals.salud ?? null,
      });
    }
    vib.agregar(Date.now() / 1000, { x: e.bomba?.vib?.x ?? null, y: e.bomba?.vib?.y ?? null, z: e.bomba?.vib?.z ?? null });
  }

  const ejes = (extra = {}) => ({ stroke: "#A3A79C", grid: { stroke: "rgba(236,231,218,0.06)", width: 1 }, ticks: { stroke: "rgba(236,231,218,0.08)" }, font: "11px Manrope", ...extra });
  function crearGrafico(cont, series, ejesExtra, opts = {}) {
    if (!cont || !uPlot) return null;
    const conf = {
      width: cont.clientWidth || 600, height: opts.alto || 230,
      cursor: { points: { size: 7 } }, legend: { show: true },
      scales: { x: { time: opts.tiempo !== false }, ...(opts.escalas || {}) },
      axes: [ejes(opts.ejeX || {}), ...ejesExtra.map((a) => ejes(a))],
      series: [{}, ...series], hooks: opts.hooks || {},
    };
    const u = new uPlot(conf, [[], ...series.map(() => [])], cont);
    return { u, ajustar() { const w = cont.clientWidth; if (w) u.setSize({ width: w, height: opts.alto || 230 }); } };
  }
  const relleno = (c) => (u) => { const t = u.bbox?.top, h = u.bbox?.height; if (!Number.isFinite(t) || !Number.isFinite(h) || h <= 0) return c + "33"; const g = u.ctx.createLinearGradient(0, t, 0, t + h); g.addColorStop(0, c + "55"); g.addColorStop(1, c + "00"); return g; };
  const graficos = {
    tend: crearGrafico($("#grafTend"), [
      { label: "Potencia (W)", stroke: "#E8B04B", width: 2, fill: relleno("#E8B04B"), scale: "w" },
      { label: "Tanque (%)", stroke: "#5CC8D6", width: 2, scale: "%" },
      { label: "Humedad Z1 (%)", stroke: "#7FB77E", width: 1.6, scale: "%" },
      { label: "Humedad Z2 (%)", stroke: "#B5D86A", width: 1.6, dash: [5, 4], scale: "%" },
    ], [{ scale: "w", label: "W", size: 44 }, { scale: "%", side: 1, label: "%", size: 44, grid: { show: false } }], { escalas: { "%": { range: [0, 100] } } }),
    energia: crearGrafico($("#grafEnergia"), [
      { label: "Medida (W)", stroke: "#E8B04B", width: 2.2, fill: relleno("#E8B04B") },
      { label: "Esperada con panel limpio (W)", stroke: "#F7D98E", width: 1.5, dash: [6, 5] },
    ], [{ label: "W", size: 44 }]),
    agua: crearGrafico($("#grafAgua"), [
      { label: "Entra al tanque (L)", stroke: "#5CC8D6", fill: "#5CC8D6AA", paths: uPlot.paths.bars({ size: [0.35, 40], align: -1 }), points: { show: false } },
      { label: "Sale por goteo (L)", stroke: "#7FB77E", fill: "#7FB77EAA", paths: uPlot.paths.bars({ size: [0.35, 40], align: 1 }), points: { show: false } },
    ], [{ label: "L", size: 44 }], { tiempo: false, ejeX: { values: (u, v) => v.map((x) => `${x}h`) } }),
    clima: crearGrafico($("#grafClima"), [
      { label: "Temperatura (°C)", stroke: "#E8B04B", width: 2, scale: "c", fill: relleno("#E8B04B") },
      { label: "Humedad relativa (%)", stroke: "#5CC8D6", width: 2, scale: "%" },
    ], [{ scale: "c", label: "°C", size: 44 }, { scale: "%", side: 1, label: "%", size: 44, grid: { show: false } }]),
    vib: crearGrafico($("#grafVib"), [
      { label: "X", stroke: "#E0614B", width: 1.6 }, { label: "Y", stroke: "#7FB77E", width: 1.6 }, { label: "Z", stroke: "#5CC8D6", width: 1.6 },
    ], [{ label: "g", size: 44 }], { escalas: { y: { range: (u, mn, mx) => [0, Math.max(0.3, mx * 1.2)] } } }),
  };
  /* Marcador del punto de operación sobre las curvas del motor y la bomba */
  const marcador = (fn) => (u) => {
    const p = fn(); if (!p || p.x == null || p.y == null) return;
    const r = devicePixelRatio || 1, cx = u.valToPos(p.x, "x", true), cy = u.valToPos(p.y, p.escala || "y", true);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
    const c = u.ctx; c.save();
    c.beginPath(); c.arc(cx, cy, 11 * r, 0, 2 * Math.PI); c.fillStyle = "rgba(224,97,75,.22)"; c.fill();
    c.beginPath(); c.arc(cx, cy, 5.5 * r, 0, 2 * Math.PI); c.fillStyle = "#E0614B"; c.fill(); c.lineWidth = 2 * r; c.strokeStyle = "#ECE7DA"; c.stroke();
    const der = cx > u.bbox.left + u.bbox.width * 0.55;
    c.font = `${11 * r}px JetBrains Mono, monospace`; c.fillStyle = "#ECE7DA"; c.textAlign = der ? "right" : "left"; c.textBaseline = "bottom";
    c.fillText(p.txt || "", cx + (der ? -14 : 14) * r, cy - 8 * r);
    c.restore();
  };
  let puntoHQ = null, puntoPWM = null;
  graficos.hq = crearGrafico($("#grafHQ"), [
    { label: "Bomba a la velocidad actual (m)", stroke: "#5CC8D6", width: 2.4 },
    { label: "Bomba a velocidad nominal (m)", stroke: "#5CC8D6", width: 1.3, dash: [6, 5] },
    { label: "Sistema: Hest + pérdidas (m)", stroke: "#E8B04B", width: 2.2 },
  ], [{ label: "Altura (m)", size: 48 }], { tiempo: false, alto: 250, ejeX: { label: "Caudal (L/min)", labelSize: 22 }, hooks: { draw: [marcador(() => puntoHQ)] },
    escalas: { y: { range: (u, mn, mx) => [0, Math.max(1, mx * 1.08)] } } });
  graficos.pwm = crearGrafico($("#grafPWM"), [
    { label: "Caudal (L/min)", stroke: "#5CC8D6", width: 2.4, scale: "q", fill: relleno("#5CC8D6") },
    { label: "Potencia eléctrica (W)", stroke: "#E8B04B", width: 2, scale: "w" },
    { label: "Presión (kPa)", stroke: "#7FB77E", width: 1.6, dash: [5, 4], scale: "kpa" },
  ], [{ scale: "q", label: "L/min", size: 46 }, { scale: "w", side: 1, label: "W", size: 44, grid: { show: false } }, { scale: "kpa", show: false }],
    { tiempo: false, alto: 250, ejeX: { label: "PWM (%)", labelSize: 22 }, hooks: { draw: [marcador(() => puntoPWM)] },
      escalas: { q: { range: (u, mn, mx) => [0, Math.max(1, mx * 1.1)] }, w: { range: (u, mn, mx) => [0, Math.max(1, mx * 1.1)] }, kpa: { range: (u, mn, mx) => [0, Math.max(1, mx * 1.1)] } } });

  function pintarCurvas() {
    if (vista !== "bomba" || !e || !fuente.mb) return;
    const b = e.bomba || {}, on = !!b.on;
    const w = on && b.rpm > 0 ? b.rpm * Math.PI / 30 : null;
    const g = fuente.mb.graficas(e.bateria?.v ?? 12.8, (e.agua?.nivel ?? 50) / 100, w);
    const q = e.agua?.caudal ?? 0;
    puntoHQ = on ? { x: q, y: q > 0.05 ? b.altura : b.h0, txt: `${q.toFixed(2)} L/min · ${(b.altura ?? 0).toFixed(2)} m` } : null;
    puntoPWM = on ? { x: b.pwm, y: q, escala: "q", txt: `${(b.rpm ?? 0).toFixed(0)} rpm` } : null;
    graficos.hq?.u.setData([g.x, g.hAct, g.hMax, g.hSis]);
    graficos.pwm?.u.setData([g.barrido.pwm, g.barrido.q, g.barrido.pel, g.barrido.presion]);
  }

  /* ---------------- Motor y bomba: controles ---------------- */
  const mb = fuente.mb;
  $("#mbPresets").innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button type="button" data-preset="${k}">${p.nombre}</button>`).join("");
  $$("[data-mb]").forEach((inp) => { const l = LIMITES[inp.dataset.mb]; if (l && inp.type === "range") { inp.min = l[0]; inp.max = l[1]; inp.step = l[2]; } });
  function pintarMotor() {
    const val = { pn: mb.pn, rpm: mb.rpm, pwmMax: mb.pwmMax, d: mb.d, manguera: +(mb.sis.D * 1000).toFixed(1) };
    $$("[data-mb]").forEach((inp) => {
      const k = inp.dataset.mb;
      if (inp.type === "checkbox") inp.checked = !!mb.autoD; else if (document.activeElement !== inp) inp.value = val[k];
      if (k === "d") inp.disabled = !!mb.autoD;
    });
    $$("[data-mbo]").forEach((o) => (o.textContent = val[o.dataset.mbo]));
    const k = { ra: mb.Ra.toFixed(2), kphi: mb.kphi.toFixed(4), in: mb.In.toFixed(2), iarr: mb.Iarr.toFixed(1), rpm0: (mb.w0 * 30 / Math.PI).toFixed(0) };
    $$("[data-mbk]").forEach((n) => (n.textContent = k[n.dataset.mbk]));
    $$("#mbPresets button").forEach((b) => {
      const p = PRESETS[b.dataset.preset];
      b.classList.toggle("activo", p.pn === mb.pn && p.rpm === mb.rpm && p.pwmMax === mb.pwmMax && !!p.autoD === !!mb.autoD && (p.autoD || p.d === mb.d) && Math.abs(mb.sis.D - 0.006) < 1e-6);
    });
  }
  let tAvisoMotor;
  function cambiarMotor(p) {
    fuente.setMotor(p); pintarMotor();
    if (modo === "sim") e = fuente.paso(0.001) || e;
    pintar(); pintarCurvas();
    clearTimeout(tAvisoMotor);
    tAvisoMotor = setTimeout(() => aviso(`Motor ${mb.pn} W · ${mb.rpm} rpm · impulsor ${mb.d} mm · PWM máx. ${mb.pwmMax} %`, "agua", 2600), 600);
  }
  $$("[data-mb]").forEach((inp) => inp.addEventListener(inp.type === "checkbox" ? "change" : "input", () => {
    cambiarMotor({ [inp.dataset.mb]: inp.type === "checkbox" ? inp.checked : +inp.value });
  }));
  $("#mbPresets").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-preset]"); if (!b) return;
    Sonido.clic(); const { nombre, ...p } = PRESETS[b.dataset.preset]; cambiarMotor({ ...p, manguera: 6 });
  });
  pintarMotor();

  let rangoTend = 60;
  $$("#segTend button").forEach((b) => b.addEventListener("click", () => { $$("#segTend button").forEach((x) => x.classList.toggle("activo", x === b)); rangoTend = +b.dataset.r; pintarGraficos(); }));
  const ultimos = (k, n) => hist.ultimos(k, n);
  function pintarGraficos() {
    const n = rangoTend, tx = hist.t.slice(-n);
    if (vista === "general" && graficos.tend) graficos.tend.u.setData([tx, ultimos("p", n), ultimos("nivel", n), ultimos("h1", n), ultimos("h2", n)]);
    if (vista === "energia" && graficos.energia) graficos.energia.u.setData([hist.t, hist.ultimos("p", 1e9), hist.ultimos("pexp", 1e9)]);
    if (vista === "clima" && graficos.clima) graficos.clima.u.setData([hist.t, hist.ultimos("t", 1e9), hist.ultimos("hr", 1e9)]);
    if (vista === "agua" && graficos.agua && e?.horas) { const h = [...Array(24).keys()]; graficos.agua.u.setData([h, e.horas.in.map((v) => +v.toFixed(2)), e.horas.out.map((v) => +v.toFixed(2))]); }
    if (vista === "bomba" && graficos.vib) graficos.vib.u.setData([vib.t, vib.ultimos("x", 1e9), vib.ultimos("y", 1e9), vib.ultimos("z", 1e9)]);
    if (vista === "bomba") pintarCurvas();
    if (vista === "general") pintarChispas();
  }
  function pintarChispas() {
    $$(".chispa").forEach((cv) => {
      const s = hist.ultimos(cv.dataset.serie, 90).filter((v) => v != null);
      const w = cv.clientWidth, h = cv.clientHeight; if (!w) return;
      if (cv.width !== w * 2) { cv.width = w * 2; cv.height = h * 2; }
      const x = cv.getContext("2d"); x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, w, h);
      if (s.length < 2) return;
      const mn = Math.min(...s), mx = Math.max(...s), rg = mx - mn || 1;
      const color = getComputedStyle(cv.closest(".kpi")).getPropertyValue("--c").trim() || "#7FB77E";
      x.beginPath();
      s.forEach((v, i) => { const px = (i / (s.length - 1)) * w, py = h - 3 - ((v - mn) / rg) * (h - 6); i ? x.lineTo(px, py) : x.moveTo(px, py); });
      x.strokeStyle = color; x.lineWidth = 1.6; x.stroke();
      x.lineTo(w, h); x.lineTo(0, h); x.closePath();
      const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, color + "40"); g.addColorStop(1, color + "00"); x.fillStyle = g; x.fill();
    });
  }
  addEventListener("resize", () => Object.values(graficos).forEach((g) => g?.ajustar()));

  /* ---------------- Cámara ---------------- */
  camara.onAnalisis((r) => { analisis = r && !r.sinLuz ? r : null; sinLuz = !!r?.sinLuz; });

  /* ---------------- Avisos ---------------- */
  function aviso(texto, tipo = "", ms = 3800) {
    const el = document.createElement("div"); el.className = "aviso " + tipo; el.textContent = texto;
    $("#avisos").appendChild(el);
    gsap.from(el, { x: 40, opacity: 0, duration: 0.5, ease: "back.out(1.6)" });
    setTimeout(() => gsap.to(el, { x: 40, opacity: 0, duration: 0.35, onComplete: () => el.remove() }), ms);
    while ($("#avisos").children.length > 4) $("#avisos").firstChild.remove();
  }

  /* ---------------- Dimensionar ---------------- */
  const PANELES = [10, 20, 30, 50, 100, 150, 200, 300, 400, 550];
  $("#formDim").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target).entries());
    const hsp = +f.hsp, q = (+f.q / 1000) / (hsp * 3600), dm = +f.d / 1000;
    const hf = 10.67 * +f.L * Math.pow(q, 1.852) / (Math.pow(150, 1.852) * Math.pow(dm, 4.87));
    const adt = +f.h + hf * 1.1, ph = 1000 * 9.81 * q * adt, pb = ph / +f.eta, pp = pb / 0.8;
    const panel = PANELES.find((p) => p >= pp);
    $("#dPanel").textContent = panel ? `${panel} W` : "> 550 W";
    $("#dCaudal").textContent = (q * 60000).toFixed(2) + " L/min"; $("#dHf").textContent = hf.toFixed(2) + " m"; $("#dAdt").textContent = adt.toFixed(2) + " m";
    $("#dPh").textContent = ph.toFixed(1) + " W"; $("#dPb").textContent = pb.toFixed(1) + " W"; $("#dPr").textContent = pp.toFixed(1) + " W";
    $("#dBarra").style.width = clamp(pp / (panel || pp) * 100, 0, 100) + "%";
    $("#dNota").textContent = `Requerido ${pp.toFixed(1)} W · comercial ${panel ?? "—"} W · margen ${panel ? ((panel / pp - 1) * 100).toFixed(0) : "—"} %`;
    Sonido.clic();
  });
  $("#formDim").requestSubmit();

  /* ---------------- Bucle de datos ---------------- */
  function nuevoEstado(nuevo) {
    e = nuevo;
    gemelo.actualizar(e);
    eventos();
    registrar();
    pintar();
  }
  let cuadros = 0;
  if (modo === "sim") {
    let t0 = performance.now();
    setInterval(() => { const ahora = performance.now(); const dt = (ahora - t0) / 1000; t0 = ahora; nuevoEstado(fuente.paso(dt)); if (++cuadros % 4 === 0) pintarGraficos(); }, 250);
    nuevoEstado(fuente.paso(0.01));
  } else {
    const leerReal = async () => {
      try { nuevoEstado(await fuente.leer()); } catch (err) { if (e) pintarReloj(); if (fuente.fallos === 3) aviso("No llegan datos del ESP32. Revisa la red AgroSol-IoT.", "mal", 6000); }
      if (++cuadros % 2 === 0) pintarGraficos();
      setTimeout(leerReal, 1000);
    };
    leerReal();
    // Mientras llegan los primeros datos, el gemelo muestra un estado vacío
    if (!e) gemelo.actualizar({ sol: { elev: 40, azim: 0 }, panel: {}, bomba: {}, agua: { nivel: 0 }, zonas: [] });
  }

  /* ---------------- Entrada ---------------- */
  irA("general");
  gsap.from(".lateral", { x: -40, opacity: 0, duration: 0.9, ease: "power3.out" });
  gsap.from(".lat-nav button", { x: -20, opacity: 0, duration: 0.6, ease: "power3.out", stagger: 0.05, delay: 0.2 });
  gsap.from(".superior", { y: -20, opacity: 0, duration: 0.8, ease: "power3.out", delay: 0.1 });
  Sonido.entrada();
}
