/* AgroSol IoT · arranque
   Inicio (vórtice + selector) → Dashboard en modo Simulación o ESP32 real.
   Atajos: index.html?modo=sim entra directo a la simulación. */
import { iniciarIntro } from "./intro.js";
import { iniciarDashboard } from "./dashboard.js";
import { FuenteESP32 } from "./datos.js";

const params = new URLSearchParams(location.search);
const directo = params.get("modo");

if (directo === "sim") {
  document.getElementById("inicio").hidden = true;
  iniciarDashboard("sim");
} else if (directo === "real") {
  document.getElementById("inicio").hidden = true;
  const ip = params.get("ip") || (["localhost", "127.0.0.1", ""].includes(location.hostname) ? "http://192.168.4.1" : location.origin);
  iniciarDashboard("real", new FuenteESP32(ip));
} else {
  // Si la página la sirve el propio ESP32, se propone su misma dirección
  if (!["localhost", "127.0.0.1", ""].includes(location.hostname) && location.protocol.startsWith("http")) {
    const inp = document.getElementById("inIp"); if (inp && !localStorage.getItem("agrosol_ip")) inp.value = location.origin;
  }
  iniciarIntro({ onElegir: (modo, fuente) => iniciarDashboard(modo, fuente) });
}
