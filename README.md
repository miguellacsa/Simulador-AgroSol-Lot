# AgroSol IoT v3.1 · Dashboard, gemelo digital 3D y firmware ESP32

Un mismo tablero con dos modalidades, que se eligen en la pantalla de inicio:

- **Modo simulación:** un modelo físico de la maqueta (sol de Lima, panel de 20 W, MPPT, batería LiFePO4, bomba con PWM, tanque elevado, 2 zonas de riego, clima) mueve el dashboard y la **simulación 3D realista**. No necesita hardware. Sirve para ensayar el pitch y para mostrar fallas a pedido.
- **Conexión real · ESP32:** los mismos paneles y el mismo 3D, pero con los datos en vivo de la maqueta.

```
AgroSol_IoT_VSCode/
├── web/                  interfaz (abrir con Live Server para probar en la laptop)
│   ├── index.html
│   ├── css/app.css
│   ├── js/               main · intro (vórtice) · dashboard · datos (simulador) · gemelo3d · camara · fondo · sonido
│   ├── l/                librerías locales: Three.js r187, GSAP 3.15 + SplitText, uPlot
│   └── f/                tipografías: Cormorant Garamond, Manrope, JetBrains Mono
├── src/main.cpp          firmware del ESP32 v3.0
├── data/                 interfaz comprimida para el ESP32 (se genera con tools/preparar_data.py)
├── tools/preparar_data.py
├── camara/               proyecto aparte para la ESP32-CAM (opcional)
└── platformio.ini
```

Todo funciona **sin internet**: las librerías y fuentes están dentro del proyecto. En la feria, la red AgroSol-IoT no tiene internet.

## 1. Probar en la laptop, sin hardware

1. Instala **VS Code** y, desde Extensiones (Ctrl+Shift+X), **Live Server** y **PlatformIO IDE**.
2. *Archivo → Abrir carpeta…* → elige `AgroSol_IoT_VSCode`.
3. Clic derecho en `web/index.html` → **Open with Live Server**.
4. En la pantalla de inicio, elige **Modo simulación**.

Atajos: `…/web/index.html?modo=sim` entra directo a la simulación. `…/web/index.html?modo=real&ip=http://192.168.4.1` entra directo al modo real.

> Si abres `index.html` con doble clic (file://), el navegador bloquea los módulos. Usa siempre Live Server o el ESP32.

## 2. Cargar en el ESP32

1. Conecta el ESP32 con un cable USB **de datos**. Si no aparece el puerto, instala el driver **CP2102** o **CH340** según tu placa.
2. En la barra azul de PlatformIO: **✓ Build** y luego **→ Upload**. Si se queda en `Connecting...`, mantén presionado **BOOT**. La primera vez PlatformIO descarga la plataforma y las librerías, así que necesita internet.
3. En la terminal de VS Code: `python tools/preparar_data.py`. Comprime `web/` dentro de `data/`; ocupa unos 510 KB de los 1 318 KB disponibles.
4. Ícono de la hormiga → *PROJECT TASKS → esp32dev → Platform* → **Upload Filesystem Image**.
5. **Serial Monitor** (115200): verás qué sensores detectó y las lecturas cada 2 s.
6. Conecta el celular, la tablet o la laptop a la red **AgroSol-IoT** (clave **agrosol2026**) y abre **http://192.168.4.1** (o http://agrosol.local).

Cada vez que cambies algo en `web/`, repite los pasos 3 y 4.

## 3. Conexiones

Pines del documento del equipo (tabla maestra A1…E5) y sensores extra de la hoja de requisitos. **Todos los extra son opcionales:** si no están conectados, el firmware los detecta y el dashboard muestra "—".

| Componente | Conexión |
| --- | --- |
| C1 Caudalímetro YF-S201 | Rojo 5 V · Negro GND · Amarillo → 10 kΩ → **GPIO 27** (y 20 kΩ de GPIO 27 a GND) |
| C2 Flotador alto / bajo | **GPIO 32** / **GPIO 33** y GND |
| B2 MOSFET de la bomba | Señal ← **GPIO 26** (PWM 1 kHz). Bomba entre salida y +12 V, con diodo de rueda libre |
| D2 Válvula zona 1 / zona 2 | Módulo MOSFET ← **GPIO 25** / **GPIO 14** (HIGH = abierta) |
| C3 Sondas de humedad 1 · 2 · 3 | **GPIO 34 · 35 · 36** (sólo entrada, ADC1: funcionan con WiFi) |
| Bus I2C (SDA / SCL) | **GPIO 21 / 22**. INA219 panel 0x40 · INA219 bomba 0x41 (puentear A0) · BME280 0x76 · OLED 0x3C · VL53L0X 0x29 · ADS1115 0x48 · MLX90614 0x5A · MPU6050 0x68 |
| DS18B20 (suelo y motor) | Bus OneWire en **GPIO 4** con resistencia de 4.7 kΩ a 3.3 V. El 1.er sensor es el del suelo; el 2.º, el del motor |
| JSN-SR04T (nivel del pozo) | Trig **GPIO 16** · Echo → divisor 10k/20k → **GPIO 17** · 5 V |
| ADS1115 A0 · A1 · A2 · A3 | pH (PH-4502C con divisor 10k/20k) · LDR este · LDR oeste · batería (divisor 30k/10k) |
| Servo limpiaparabrisas | Señal **GPIO 13** · 5 V aparte · GND común |
| Servo seguidor solar | Señal **GPIO 18** · 5 V aparte · GND común |

## 4. La hoja de requisitos: qué se incluyó

| Requisito | Decisión | Cómo |
| --- | --- | --- |
| Humedad del suelo | ✔ Incluido | 3 sondas capacitivas C3 |
| Temperatura del suelo | ✔ Incluido | DS18B20 impermeable enterrado en la cama |
| Caída de agua controlada | ✔ Incluido | Válvulas D2 por zona + goteros regulables; el sistema abre y cierra según la humedad |
| Cámara externa | ✔ Incluido | ESP32-CAM (proyecto `camara/`) + cámara virtual en la simulación |
| Tamaño y color del vegetal | ✔ Parcial | El color sí: índice ExG (verde) y amarillamiento sobre la imagen real. El tamaño exacto necesita una cámara calibrada y no se mide |
| Temperatura del vegetal | ✔ Incluido | MLX90614 (termómetro infrarrojo): hoja más caliente que el aire = estrés |
| Medir caudal | ✔ Incluido | YF-S201 (C1) |
| Diámetro de tubería | ✔ Como dato | No se mide con un sensor: es un dato de entrada del dimensionamiento |
| Válvulas manuales | ✔ Sin sensor | Se instalan, pero el sistema no las controla |
| Válvulas automatizadas | ✔ Incluido | D2, con modo Auto / Abrir / Cerrar por zona desde el dashboard |
| Nivel bajo / alto del tanque | ✔ Cambiado | Flotadores (protección) + **láser VL53L0X** en lugar del ultrasónico: dentro del tanque el ultrasónico da ecos falsos (lo dice el documento del equipo) |
| pH del agua | ✔ Opcional | Módulo PH-4502C por el ADS1115. Requiere calibrarlo con soluciones pH 4 y 7 |
| Agua que entra al tanque y que sale por hora | ✔ Incluido | Entra: caudalímetro. Sale: balance de masa (entra − lo que varía el tanque). Gráfico por hora |
| Panel que sigue al sol | ✔ Opcional | Servo + 2 LDR. Un panel de 20 W pesa 2 kg: usar servo de alto torque (MG996R o mayor) con brazo corto, o demostrarlo con un panel pequeño. En la simulación funciona completo |
| Autolimpieza tipo limpiaparabrisas | ✔ Opcional | Servo con escobilla. Se activa con un botón o cuando el autodiagnóstico detecta "panel sucio" |
| Nivel del pozo (ultrasonido) | ✔ Incluido | JSN-SR04T impermeable. Aquí el ultrasonido sí sirve: pozo abierto, sin paredes cerca |
| Tacómetro del motor | ✘ No | La bomba es sumergible y sellada; no hay eje accesible. La velocidad se deduce del PWM y la corriente (INA219 de la bomba) |
| Temperatura del motor | ✔ Incluido | 2.º DS18B20 pegado a la carcasa de la bomba |
| Vibración X, Y, Z | ✔ Incluido | MPU6050 en el soporte de la bomba (no sumergido) |
| Ver todas las variables y la carga de la batería 0–100 % | ✔ Incluido | Dashboard completo; la batería se estima por su voltaje (curva LiFePO4) |

## 4.1 Motor y bomba con parámetros ajustables (v3.1)

En **Bomba y diagnóstico → Motor y bomba** se pueden cambiar la potencia nominal del motor, su velocidad nominal, la velocidad de operación (PWM máximo), el diámetro del impulsor y el diámetro de la manguera. El simulador recalcula con `web/js/motorbomba.js`:

- **Motor CC:** V = E + I·Ra, E = kΦ·ω, T = kΦ·I. Ra y kΦ salen de la potencia y la velocidad nominales.
- **Bomba centrífuga (leyes de afinidad):** H0 ∝ (ωD)², Qmax ∝ ωD³, H(Q) = H0·[1 − (Q/Qmax)²].
- **Sistema:** Hest + Hazen-Williams + pérdidas menores. El punto de operación es el cruce de ambas curvas, y la velocidad sale del equilibrio entre el par del motor y el par de la bomba.

Con eso cambian solos el caudal, la presión, la corriente, la potencia, las eficiencias, la energía por litro, la temperatura del motor y la vibración. Si la velocidad no alcanza la altura del tanque, aparece la falla «La bomba no alcanza la altura». Con el ESP32 real, el mismo modelo estima rpm, par y presión a partir del PWM, la corriente del INA219 y el caudalímetro. Los valores elegidos se guardan en el navegador.

## 5. Calibrar (al inicio de `src/main.cpp`)

| Constante | Cómo |
| --- | --- |
| `PULSOS_POR_LITRO` | Llena una jarra de 1 L y ajusta hasta que el dashboard marque 1 L (±10 %) |
| `SONDA_SECO` / `SONDA_MOJADO` | Lee el valor de cada sonda en el aire y en un vaso de agua (Serial Monitor) |
| `BOYA_CON_AGUA` | Si los flotadores marcan al revés, cámbialo a HIGH |
| `I_BOMBA_NOMINAL` | Corriente de la bomba al 100 %, medida con el INA219 de la bomba |
| `VL53_LLENO_MM` / `VL53_VACIO_MM` | Distancia del láser al agua con el tanque lleno y vacío |
| `POZO_LLENO_CM` / `POZO_VACIO_CM` | Igual, para el pozo |
| `PH_V7` / `PH_PENDIENTE` | Con soluciones buffer pH 7 y pH 4 |
| Panel limpio | Con el panel limpio, al sol y con la bomba encendida, abre `http://192.168.4.1/calibrar?que=panel`. Desde ahí, el sistema avisa si el panel rinde menos de lo esperado |

## 6. Cámara de cultivo (opcional)

1. En VS Code: *Archivo → Abrir carpeta…* → `AgroSol_IoT_VSCode/camara`.
2. Conecta la ESP32-CAM con la base ESP32-CAM-MB (o un adaptador USB-serie con GPIO0 a GND) y pulsa **Upload**.
3. Enciende primero el ESP32 principal: la cámara se conecta sola a la red AgroSol-IoT con la IP **192.168.4.50**.
4. El dashboard muestra el video y analiza una foto cada 4 s. Si la cámara no está, ofrece usar la cámara virtual del gemelo 3D.

## 7. API del ESP32

| Ruta | Qué hace |
| --- | --- |
| `GET /api` | Todos los datos en JSON (el mismo formato que usa el simulador) |
| `GET /modo?m=auto\|on\|off` | Modo de la bomba |
| `GET /valvula?z=1\|2&m=auto\|on\|off` | Modo de cada válvula |
| `GET /limpiar` | Pone en marcha el limpiaparabrisas |
| `GET /seguidor?e=on\|off` | Seguidor solar |
| `GET /hora?t=<epoch>&tz=<min>` | El dashboard envía la hora al conectarse (el ESP32 no tiene internet) |
| `GET /reset` | Contadores del día en cero |
| `GET /calibrar?que=panel` | Guarda la referencia del panel limpio |

## 8. Problemas frecuentes

| Problema | Solución |
| --- | --- |
| Error al compilar (Build) | Este firmware no se pudo compilar en el entorno donde se escribió: se revisó con un chequeo de tipos, pero falta la compilación real. Copia el error de la terminal y pídelo corregir |
| No aparece el puerto COM | Cable USB de datos y driver CP2102 o CH340 |
| `Failed to connect to ESP32` | Mantén BOOT durante `Connecting...` |
| Se ve la página de respaldo | Faltan los pasos 3 y 4 de la sección 2 |
| La pantalla de inicio se queda en negro | Abriste el archivo con doble clic: usa Live Server o el ESP32 |
| "Sin conexión" en modo real | Conéctate a la red AgroSol-IoT y desactiva los datos móviles del celular |
| La bomba se apaga a los 8 s | Es la protección: revisa que esté sumergida y la flecha del caudalímetro |
| El 3D va lento en un celular antiguo | Usa la laptop para la vista 3D; el resto del dashboard es liviano |
