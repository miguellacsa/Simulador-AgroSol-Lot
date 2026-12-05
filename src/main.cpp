/*
  AgroSol IoT v3.0 - Firmware ESP32
  Sistema autónomo de riego fotovoltaico con telemetría, autodiagnóstico y gemelo digital
  Grupo 1 - Feria de Emprendimiento UCV - Ing. Mecánica Eléctrica

  Hardware según "INFORMACIÓN DE AGROSOL IoT" (tabla maestra A1...E5):
   A1 panel 20 W · A2 MPPT · A3 batería LiFePO4 · B1 ESP32 · B2 MOSFET HW-517 (PWM)
   B3 INA219 x2 (panel 0x40, bomba 0x41) · B4 OLED 0.96" · C1 YF-S201 · C2 flotadores P45
   C3 3 sondas capacitivas · C4 BME280 · C5 VL53L0X (opcional) · D1 bomba 12 V · D2 2 válvulas

  Sensores extra de la hoja de requisitos (todos OPCIONALES: si no están, el sistema sigue):
   DS18B20 x2 (temperatura del suelo y del motor) · JSN-SR04T (nivel del pozo)
   MPU6050 (vibración del motor) · MLX90614 (temperatura de la hoja) · ADS1115 (pH, 2 LDR, batería)
   Servo limpiaparabrisas del panel · Servo seguidor solar

  Pines:
   GPIO 27 caudalímetro (divisor 10k/20k)    GPIO 32 / 33 flotador alto / bajo
   GPIO 26 bomba (PWM al MOSFET)             GPIO 25 / 14 válvula zona 1 / zona 2
   GPIO 34 / 35 / 36 sondas de humedad       GPIO 21 / 22 bus I2C (todos los sensores I2C)
   GPIO 4  bus OneWire (DS18B20)             GPIO 16 / 17 JSN-SR04T trig / echo (divisor en echo)
   GPIO 13 servo limpiaparabrisas            GPIO 18 servo seguidor solar

  La página web (carpeta data/) se sube con "Upload Filesystem Image".
  API: /api /modo /valvula /limpiar /seguidor /hora /reset /calibrar /config
*/
#include <Arduino.h>
#include <esp_arduino_version.h>
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <Wire.h>
#include <sys/time.h>
#include <Adafruit_INA219.h>
#include <Adafruit_BME280.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_VL53L0X.h>
#include <Adafruit_ADS1X15.h>
#include <Adafruit_MLX90614.h>
#include <Adafruit_MPU6050.h>
#include <OneWire.h>
#include <DallasTemperature.h>

// ---------------- PINES ----------------
const int PIN_CAUDAL = 27, PIN_BOYA_ALTA = 32, PIN_BOYA_BAJA = 33;
const int PIN_BOMBA = 26, PIN_VALV1 = 25, PIN_VALV2 = 14;
const int PIN_SONDA[3] = {34, 35, 36};
const int PIN_ONEWIRE = 4, PIN_TRIG = 16, PIN_ECHO = 17;
const int PIN_SERVO_LIMPIA = 13, PIN_SERVO_SEGUIDOR = 18;

// ---------------- AJUSTES (calibrar) ----------------
const int   BOYA_CON_AGUA      = LOW;     // con INPUT_PULLUP: contacto cerrado = LOW
const bool  VALVULA_ACTIVA_ALTO = true;   // HIGH = válvula abierta
const float PULSOS_POR_LITRO   = 450.0;   // calibrar con una jarra de 1 L
const float V_MIN_SOL          = 13.0;    // V del panel para considerar "hay sol"
const float BAT_MIN_BOMBA      = 40.0;    // % de batería para bombear sin sol (demo en el aula)
const float CAUDAL_MIN_LMIN    = 0.3;     // por debajo = sin caudal
const float I_BOMBA_NOMINAL    = 1.2;     // A al 100 % de PWM (medir con el INA219 de la bomba)
const unsigned long T_GRACIA_MS = 8000, T_REINTENTO_MS = 60000;
const float T_MOTOR_MAX        = 55.0;    // °C
const float POZO_MIN_PCT       = 8.0;
const int   SONDA_SECO[3]      = {3000, 3000, 3000};   // lectura ADC con la sonda al aire
const int   SONDA_MOJADO[3]    = {1300, 1300, 1300};   // lectura ADC con la sonda en un vaso de agua
const char* ZONA_NOMBRE[2]     = {"Zona 1", "Zona 2"};
const char* ZONA_CULTIVO[2]    = {"Lechuga", "Tomate"};
const float ZONA_ON[2]         = {40, 35};               // % humedad para abrir la válvula
const float ZONA_OFF[2]        = {62, 58};               // % humedad para cerrarla
const float TANQUE_LITROS      = 5.0, TANQUE_ALTURA_M = 0.6;
const int   VL53_LLENO_MM      = 30, VL53_VACIO_MM = 230; // distancia del sensor al agua
const int   POZO_LLENO_CM      = 25, POZO_VACIO_CM = 60;  // distancia del JSN-SR04T al agua
const float PH_V7 = 2.50, PH_PENDIENTE = 0.18, PH_DIVISOR = 1.5; // módulo PH-4502C con divisor 10k/20k
const float BAT_DIVISOR        = 4.0;     // 30k/10k en la entrada A3 del ADS1115
const float AREA_ZONA_M2       = 0.25;

// ---------------- WIFI ----------------
const char* WIFI_NOMBRE = "AgroSol-IoT";
const char* WIFI_CLAVE  = "agrosol2026";
const char* HOTSPOT_NOMBRE = "";          // opcional: hotspot del celular (para tener internet)
const char* HOTSPOT_CLAVE  = "";

// ---------------- PWM (compatible con núcleo 2.x y 3.x) ----------------
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  #define PWM_INICIAR(pin, canal, frec, bits) ledcAttach(pin, frec, bits)
  #define PWM_ESCRIBIR(pin, canal, valor) ledcWrite(pin, valor)
#else
  #define PWM_INICIAR(pin, canal, frec, bits) do { ledcSetup(canal, frec, bits); ledcAttachPin(pin, canal); } while (0)
  #define PWM_ESCRIBIR(pin, canal, valor) ledcWrite(canal, valor)
#endif
const int CANAL_BOMBA = 0, CANAL_LIMPIA = 2, CANAL_SEGUIDOR = 4;

// ---------------- OBJETOS ----------------
WebServer servidor(80);
Preferences prefs;
Adafruit_INA219 inaPanel(0x40), inaBomba(0x41);
Adafruit_BME280 bme;
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
Adafruit_VL53L0X vl53;
Adafruit_ADS1115 ads;
Adafruit_MLX90614 mlx;
Adafruit_MPU6050 mpu;
OneWire oneWire(PIN_ONEWIRE);
DallasTemperature ds18(&oneWire);
struct { bool inaPanel, inaBomba, bme, oled, vl53, ads, mlx, mpu, ds18, pozo, fs; } hay = {};

// ---------------- ESTADO ----------------
volatile unsigned long pulsos = 0;
float caudal = 0, salida = 0, litrosIn = 0, litrosOut = 0;
float vPanel = 0, iPanel = 0, pPanel = 0, whPanel = 0, pico = 0, pExp = -1, kPanel = 0;
float vBat = -1, soc = -1;
float iBomba = 0, pBomba = 0, whBomba = 0, tMotor = NAN, pwm = 0;
float vibX = 0, vibY = 0, vibZ = 0;
float humedad[3] = {NAN, NAN, NAN};
float tAire = NAN, hr = NAN, pres = NAN, tSuelo = NAN, tHoja = NAN, tMin = 99, tMax = -99;
float nivelPct = 0, pozoPct = NAN, ph = NAN, ldrE = NAN, ldrO = NAN;
bool boyaAlta = false, boyaBaja = false, bombaOn = false, fugaDetectada = false;
bool valvula[2] = {false, false};
String zonaModo[2] = {"auto", "auto"};
unsigned long ciclos = 0;
float horasIn[24] = {0}, horasOut[24] = {0}, horasWh[24] = {0};
int horaAnterior = -1;
bool horaValida = false;

enum Modo { AUTO, MANUAL_ON, MANUAL_OFF };
Modo modo = AUTO;
String estado = "en_espera";
unsigned long tArranque = 0, tFalla = 0, tLect = 0, tLentas = 0, tVib = 0, tOled = 0, tFuga = 0;
String estadoFalla = "";
float nivelFugaRef = -1;

// Servos (pulsos de 500 a 2500 µs a 50 Hz con 16 bits)
bool seguidor = false; float anguloSeg = 90;
int fasesLimpieza = 0; unsigned long tLimpieza = 0; bool limpiando = false;

void IRAM_ATTR contarPulso() { pulsos++; }

// ---------------- UTILIDADES ----------------
void servoGrados(int pin, int canal, float grados) {
  grados = constrain(grados, 0, 180);
  uint32_t us = 500 + (uint32_t)(grados / 180.0 * 2000);
  PWM_ESCRIBIR(pin, canal, (uint32_t)(us * 65535UL / 20000UL));
}
float mapear(float x, float a, float b, float c, float d) { return c + (x - a) * (d - c) / (b - a); }
float socLiFePO4(float v) {
  const float t[][2] = {{11.6, 0}, {12.6, 10}, {12.9, 20}, {13.1, 40}, {13.25, 70}, {13.35, 90}, {13.6, 100}};
  if (v <= t[0][0]) return 0;
  for (int i = 1; i < 7; i++) if (v <= t[i][0]) return t[i - 1][1] + (v - t[i - 1][0]) * (t[i][1] - t[i - 1][1]) / (t[i][0] - t[i - 1][0]);
  return 100;
}
void ponerBomba(bool on, float dutyPct) {
  if (on && !bombaOn) { tArranque = millis(); ciclos++; }
  bombaOn = on;
  pwm = on ? dutyPct : 0;
  PWM_ESCRIBIR(PIN_BOMBA, CANAL_BOMBA, (uint32_t)(pwm / 100.0 * 255));
}
void ponerValvula(int z, bool abrir) {
  valvula[z] = abrir;
  digitalWrite(z == 0 ? PIN_VALV1 : PIN_VALV2, (abrir == VALVULA_ACTIVA_ALTO) ? HIGH : LOW);
}
int horaActual() {
  if (!horaValida) return (millis() / 3600000UL) % 24;
  time_t t = time(nullptr); struct tm tmv; localtime_r(&t, &tmv); return tmv.tm_hour;
}

// ---------------- LECTURAS ----------------
void leerRapidas() {                         // cada 1 s
  unsigned long ahora = millis();
  float dt = (ahora - tLect) / 1000.0;
  if (dt < 1.0) return;
  tLect = ahora;
  noInterrupts(); unsigned long p = pulsos; pulsos = 0; interrupts();
  float litros = p / PULSOS_POR_LITRO;
  caudal = litros / dt * 60.0;
  litrosIn += litros;
  boyaAlta = digitalRead(PIN_BOYA_ALTA) == BOYA_CON_AGUA;
  boyaBaja = digitalRead(PIN_BOYA_BAJA) == BOYA_CON_AGUA;

  if (hay.inaPanel) {
    vPanel = inaPanel.getBusVoltage_V() + inaPanel.getShuntVoltage_mV() / 1000.0;
    iPanel = max(0.0f, inaPanel.getCurrent_mA() / 1000.0f);
    pPanel = vPanel * iPanel;
    whPanel += pPanel * dt / 3600.0; pico = max(pico, pPanel);
  }
  if (hay.inaBomba) {
    iBomba = max(0.0f, inaBomba.getCurrent_mA() / 1000.0f);
    pBomba = (inaBomba.getBusVoltage_V()) * iBomba;
    whBomba += pBomba * dt / 3600.0;
  }
  // Nivel del tanque: láser (continuo) o flotadores (3 estados)
  float nivelAntes = nivelPct;
  if (hay.vl53) {
    VL53L0X_RangingMeasurementData_t m; vl53.rangingTest(&m, false);
    if (m.RangeStatus != 4) nivelPct = constrain(mapear(m.RangeMilliMeter, VL53_VACIO_MM, VL53_LLENO_MM, 0, 100), 0, 100);
    // Salida estimada por balance de masa: entra − variación del tanque
    float dLitros = (nivelPct - nivelAntes) / 100.0 * TANQUE_LITROS;
    salida = max(0.0f, caudal - dLitros / dt * 60.0f);
  } else {
    nivelPct = boyaAlta ? 100 : boyaBaja ? 55 : 15;
    salida = (valvula[0] || valvula[1]) ? 0.1 * (valvula[0] + valvula[1]) : 0;   // estimado: 0.1 L/min por zona
  }
  litrosOut += salida * dt / 60.0;
  int h = horaActual();
  if (horaAnterior >= 0 && h < horaAnterior) {   // nuevo día
    for (int i = 0; i < 24; i++) { horasIn[i] = horasOut[i] = horasWh[i] = 0; }
    litrosIn = litrosOut = whPanel = whBomba = pico = 0; ciclos = 0; tMin = 99; tMax = -99;
  }
  horaAnterior = h;
  horasIn[h] += litros; horasOut[h] += salida * dt / 60.0; horasWh[h] += pPanel * dt / 3600.0;
  for (int i = 0; i < 3; i++) {
    int raw = analogRead(PIN_SONDA[i]);
    humedad[i] = constrain(mapear(raw, SONDA_SECO[i], SONDA_MOJADO[i], 0, 100), 0, 100);
  }
}

void leerLentas() {                          // cada 2 s
  if (millis() - tLentas < 2000) return;
  tLentas = millis();
  if (hay.bme) {
    tAire = bme.readTemperature(); hr = bme.readHumidity(); pres = bme.readPressure() / 100.0;
    tMin = min(tMin, tAire); tMax = max(tMax, tAire);
  }
  if (hay.ds18) {
    float t0 = ds18.getDeviceCount() > 0 ? ds18.getTempCByIndex(0) : NAN;   // 1.er sensor: suelo
    float t1 = ds18.getDeviceCount() > 1 ? ds18.getTempCByIndex(1) : NAN;   // 2.º sensor: motor
    if (t0 > -100) tSuelo = t0;
    if (t1 > -100) tMotor = t1;
    ds18.requestTemperatures();                // queda midiendo para la próxima vuelta
  }
  if (hay.mlx) tHoja = mlx.readObjectTempC();
  if (hay.ads) {
    float vph = ads.computeVolts(ads.readADC_SingleEnded(0)) * PH_DIVISOR;
    ph = 7.0 + (PH_V7 - vph) / PH_PENDIENTE;
    ldrE = ads.computeVolts(ads.readADC_SingleEnded(1));
    ldrO = ads.computeVolts(ads.readADC_SingleEnded(2));
    vBat = ads.computeVolts(ads.readADC_SingleEnded(3)) * BAT_DIVISOR;
    soc = socLiFePO4(vBat);
    float luz = (ldrE + ldrO) / 2;
    pExp = kPanel > 0 ? kPanel * luz : -1;     // potencia que el panel LIMPIO daría con esta luz
  }
  if (hay.pozo) {
    digitalWrite(PIN_TRIG, LOW); delayMicroseconds(3);
    digitalWrite(PIN_TRIG, HIGH); delayMicroseconds(12); digitalWrite(PIN_TRIG, LOW);
    unsigned long us = pulseIn(PIN_ECHO, HIGH, 30000);
    if (us > 0) pozoPct = constrain(mapear(us / 58.0, POZO_VACIO_CM, POZO_LLENO_CM, 0, 100), 0, 100);
  }
  // Detección de fuga: con bomba y válvulas cerradas, el tanque no debería bajar
  if (hay.vl53 && !bombaOn && !valvula[0] && !valvula[1]) {
    if (nivelFugaRef < 0) { nivelFugaRef = nivelPct; tFuga = millis(); }
    else if (millis() - tFuga > 600000UL) { fugaDetectada = (nivelFugaRef - nivelPct) > 3; nivelFugaRef = nivelPct; tFuga = millis(); }
  } else nivelFugaRef = -1;
}

// Vibración: RMS de la aceleración sin la gravedad, muestreada cada 10 ms
float mediaX = 0, mediaY = 0, mediaZ = 0, sumX = 0, sumY = 0, sumZ = 0; int nVib = 0; unsigned long tVibCalc = 0;
void leerVibracion() {
  if (!hay.mpu || millis() - tVib < 10) return;
  tVib = millis();
  sensors_event_t a, g, t; mpu.getEvent(&a, &g, &t);
  float x = a.acceleration.x / 9.81, y = a.acceleration.y / 9.81, z = a.acceleration.z / 9.81;
  mediaX += (x - mediaX) * 0.02; mediaY += (y - mediaY) * 0.02; mediaZ += (z - mediaZ) * 0.02;
  sumX += sq(x - mediaX); sumY += sq(y - mediaY); sumZ += sq(z - mediaZ); nVib++;
  if (millis() - tVibCalc > 1000 && nVib > 0) {
    vibX = sqrt(sumX / nVib); vibY = sqrt(sumY / nVib); vibZ = sqrt(sumZ / nVib);
    sumX = sumY = sumZ = 0; nVib = 0; tVibCalc = millis();
  }
}

// ---------------- CONTROL (mismas reglas que el simulador) ----------------
bool calorAhora() { return !isnan(tAire) && tAire > 26 && !isnan(hr) && hr < 60; }

void controlar() {
  unsigned long ahora = millis();
  bool energiaOk = (hay.inaPanel ? vPanel >= V_MIN_SOL : true) || (soc >= BAT_MIN_BOMBA);
  float duty = (!hay.inaPanel || vPanel >= 16.0) ? 100 : vPanel >= V_MIN_SOL ? 75 : 70;

  if (estadoFalla.length() && ahora - tFalla < T_REINTENTO_MS) { ponerBomba(false, 0); estado = estadoFalla; }
  else {
    estadoFalla = "";
    if (modo == MANUAL_OFF)                       { ponerBomba(false, 0); estado = "en_espera"; }
    else if (!isnan(tMotor) && tMotor > T_MOTOR_MAX) { ponerBomba(false, 0); estado = "motor_caliente"; }
    else if (!isnan(pozoPct) && pozoPct < POZO_MIN_PCT) { ponerBomba(false, 0); estado = "pozo_bajo"; }
    else if (modo == MANUAL_ON)                   { ponerBomba(true, duty); estado = "llenando"; }
    else if (boyaAlta)                            { ponerBomba(false, 0); estado = "lleno"; }
    else if (!energiaOk)                          { ponerBomba(false, 0); estado = "esperando_sol"; }
    else if (!boyaBaja)                           { ponerBomba(true, duty); estado = "llenando"; }
    else if (bombaOn)                             { ponerBomba(true, duty); estado = "llenando"; }
    else                                          { estado = "en_espera"; }
    // Protección: 8 s sin caudal -> sin agua (corriente baja) u obstrucción (corriente normal)
    if (bombaOn && ahora - tArranque > T_GRACIA_MS && caudal < CAUDAL_MIN_LMIN) {
      bool corrienteBaja = !hay.inaBomba || iBomba < 0.6 * I_BOMBA_NOMINAL * pwm / 100.0;
      estadoFalla = corrienteBaja ? "falla_seco" : "obstruccion";
      tFalla = ahora; ponerBomba(false, 0); estado = estadoFalla;
    }
  }
  // Riego por zonas
  bool calor = calorAhora();
  for (int z = 0; z < 2; z++) {
    float h = z == 0 ? humedad[0] : (humedad[1] + humedad[2]) / 2;
    bool abrir = valvula[z];
    if (zonaModo[z] == "on") abrir = true;
    else if (zonaModo[z] == "off") abrir = false;
    else {
      if (h < ZONA_ON[z] + (calor ? 4 : 0) && nivelPct > 10) abrir = true;
      if (h > ZONA_OFF[z] || nivelPct < 4) abrir = false;
    }
    if (abrir != valvula[z]) ponerValvula(z, abrir);
  }
}

// ---------------- SERVOS: seguidor y limpiaparabrisas ----------------
void moverServos() {
  static unsigned long tSeg = 0;
  if (seguidor && millis() - tSeg > 1000) {
    tSeg = millis();
    if (hay.ads && !isnan(ldrE)) {             // equilibra las dos LDR
      float d = ldrE - ldrO;
      if (fabs(d) > 0.05) anguloSeg += d > 0 ? -1 : 1;
    } else if (horaValida) {                    // sin LDR: según la hora (6 h → 45°, 18 h → 135°)
      time_t t = time(nullptr); struct tm tmv; localtime_r(&t, &tmv);
      anguloSeg = mapear(tmv.tm_hour + tmv.tm_min / 60.0, 6, 18, 45, 135);
    }
    anguloSeg = constrain(anguloSeg, 45, 135);
    servoGrados(PIN_SERVO_SEGUIDOR, CANAL_SEGUIDOR, anguloSeg);
  }
  if (limpiando && millis() - tLimpieza > 900) {   // 3 pasadas ida y vuelta
    tLimpieza = millis();
    servoGrados(PIN_SERVO_LIMPIA, CANAL_LIMPIA, fasesLimpieza % 2 == 0 ? 175 : 5);
    if (++fasesLimpieza >= 6) { limpiando = false; servoGrados(PIN_SERVO_LIMPIA, CANAL_LIMPIA, 5); }
  }
}

// ---------------- OLED ----------------
void dibujarOled() {
  if (!hay.oled || millis() - tOled < 1000) return;
  tOled = millis();
  static int pagina = 0; static unsigned long tPag = 0;
  if (millis() - tPag > 3000) { pagina = (pagina + 1) % 3; tPag = millis(); }
  oled.clearDisplay(); oled.setTextColor(SSD1306_WHITE); oled.setTextSize(1); oled.setCursor(0, 0);
  oled.print("AgroSol IoT  "); oled.println(estado);
  oled.setTextSize(2); oled.setCursor(0, 16);
  if (pagina == 0) { oled.printf("%.1f L/m\n%.1f W", caudal, pPanel); }
  else if (pagina == 1) { oled.printf("Tq %3.0f%%\nBat %3.0f%%", nivelPct, soc < 0 ? 0 : soc); }
  else { oled.printf("Z1 %2.0f%%\nZ2 %2.0f%%", humedad[0], (humedad[1] + humedad[2]) / 2); }
  oled.display();
}

// ---------------- JSON ----------------
String num(float v, int d = 2) { return (isnan(v) || isinf(v)) ? String("null") : String(v, d); }
String numPos(float v, int d = 2) { return v < 0 ? String("null") : num(v, d); }
const char* bol(bool b) { return b ? "true" : "false"; }
String arreglo(const float* a, int n) { String s = "["; for (int i = 0; i < n; i++) { if (i) s += ","; s += num(a[i], 3); } return s + "]"; }

void cors() {
  servidor.sendHeader("Access-Control-Allow-Origin", "*");
  servidor.sendHeader("Cache-Control", "no-store");
}

void enviarApi() {
  float rms = sqrt((sq(vibX) + sq(vibY) + sq(vibZ)) / 3);
  float litrosTq = nivelPct / 100.0 * TANQUE_LITROS;
  float llenoEn = (caudal > salida + 0.05 && !boyaAlta) ? (0.92 - nivelPct / 100.0) * TANQUE_LITROS / (caudal - salida) : -1;
  float hmd = (tMax > tMin) ? tMax - tMin : 6;
  float eto = (tMax > -50) ? 0.0023 * 16.6 * ((tMax + tMin) / 2 + 17.8) * sqrt(max(hmd, 1.0f)) : NAN;  // Hargreaves (Ra Lima, dic.)
  float pMax = (pExp > 0 && bombaOn) ? pPanel : -1;
  float suciedad = (pMax > 0 && pExp > 6) ? constrain(1 - pMax / pExp, 0, 1) : -1;
  String s; s.reserve(2400);
  s += "{\"modo\":\""; s += modo == AUTO ? "auto" : modo == MANUAL_ON ? "on" : "off";
  s += "\",\"estado\":\""; s += estado; s += "\",\"uptime\":"; s += millis() / 1000;
  s += ",\"fugaDetectada\":"; s += bol(fugaDetectada);
  s += ",\"panel\":{\"v\":" + num(vPanel) + ",\"i\":" + num(iPanel, 3) + ",\"p\":" + num(pPanel) + ",\"pexp\":" + numPos(pExp) + ",\"pmax\":" + numPos(pMax);
  s += ",\"wh\":" + num(whPanel) + ",\"pico\":" + num(pico) + ",\"inclinacion\":" + num(seguidor ? fabs(anguloSeg - 90) : 12, 0);
  s += ",\"azimut\":" + String(seguidor ? (anguloSeg < 90 ? 90 : 270) : 0) + ",\"seguidor\":" + bol(seguidor) + ",\"suciedad\":" + numPos(suciedad);
  s += ",\"limpiando\":"; s += bol(limpiando); s += ",\"recortado\":false}";
  s += ",\"bateria\":{\"soc\":" + numPos(soc, 1) + ",\"v\":" + numPos(vBat) + ",\"p\":null}";
  s += ",\"bomba\":{\"on\":"; s += bol(bombaOn); s += ",\"pwm\":" + num(pwm, 0) + ",\"i\":" + num(iBomba, 3) + ",\"p\":" + num(pBomba) + ",\"wh\":" + num(whBomba);
  s += ",\"temp\":" + num(tMotor, 1) + ",\"ciclos\":" + String(ciclos);
  s += ",\"vib\":{\"x\":" + (hay.mpu ? num(vibX, 3) : String("null")) + ",\"y\":" + (hay.mpu ? num(vibY, 3) : String("null")) + ",\"z\":" + (hay.mpu ? num(vibZ, 3) : String("null")) + ",\"rms\":" + (hay.mpu ? num(rms, 3) : String("null")) + "}}";
  s += ",\"agua\":{\"caudal\":" + num(caudal) + ",\"salida\":" + num(salida) + ",\"litrosIn\":" + num(litrosIn) + ",\"litrosOut\":" + num(litrosOut);
  s += ",\"nivel\":" + num(nivelPct, 1) + ",\"litros\":" + num(litrosTq) + ",\"alta\":"; s += bol(boyaAlta); s += ",\"baja\":"; s += bol(boyaBaja);
  s += ",\"pozo\":" + num(pozoPct, 0) + ",\"ph\":" + num(ph) + ",\"llenoEn\":" + numPos(llenoEn, 1) + "}";
  s += ",\"zonas\":[";
  for (int z = 0; z < 2; z++) {
    float h = z == 0 ? humedad[0] : (humedad[1] + humedad[2]) / 2;
    float estres = constrain((ZONA_ON[z] - h) / 20.0, 0, 1) + constrain((h - 85) / 10.0, 0, 1);
    if (z) s += ",";
    s += "{\"id\":" + String(z + 1) + ",\"nombre\":\"" + ZONA_NOMBRE[z] + "\",\"cultivo\":\"" + ZONA_CULTIVO[z] + "\",\"humedad\":" + num(h, 1);
    s += ",\"valvula\":"; s += bol(valvula[z]); s += ",\"modo\":\"" + zonaModo[z] + "\",\"salud\":" + num(constrain(97 - estres * 55, 20, 99), 0) + ",\"tHoja\":" + num(tHoja, 1) + "}";
  }
  s += "],\"sondas\":" + arreglo(humedad, 3);
  s += ",\"clima\":{\"t\":" + num(tAire, 1) + ",\"hr\":" + num(hr, 1) + ",\"p\":" + num(pres, 1) + ",\"tSuelo\":" + num(tSuelo, 1);
  s += ",\"eto\":" + num(eto) + ",\"etoInst\":" + String(calorAhora() ? 0.5 : 0.2) + ",\"riegoHoy\":" + num(isnan(eto) ? NAN : eto * 2.1 * AREA_ZONA_M2) + "}";
  s += ",\"horas\":{\"in\":" + arreglo(horasIn, 24) + ",\"out\":" + arreglo(horasOut, 24) + ",\"wh\":" + arreglo(horasWh, 24) + "}";
  s += ",\"sensores\":{\"ina_panel\":"; s += bol(hay.inaPanel); s += ",\"ina_bomba\":"; s += bol(hay.inaBomba); s += ",\"bme280\":"; s += bol(hay.bme);
  s += ",\"vl53\":"; s += bol(hay.vl53); s += ",\"ds18b20\":"; s += bol(hay.ds18); s += ",\"mpu6050\":"; s += bol(hay.mpu); s += ",\"mlx90614\":"; s += bol(hay.mlx);
  s += ",\"ads1115\":"; s += bol(hay.ads); s += ",\"pozo\":"; s += bol(hay.pozo); s += ",\"oled\":"; s += bol(hay.oled); s += "}}";
  cors();
  servidor.send(200, "application/json", s);
}
void ok() { cors(); servidor.send(200, "text/plain", "ok"); }
void rutaModo() {
  String m = servidor.arg("m");
  modo = m == "on" ? MANUAL_ON : m == "off" ? MANUAL_OFF : AUTO;
  if (modo != MANUAL_OFF) estadoFalla = "";
  ok();
}
void rutaValvula() {
  int z = servidor.arg("z").toInt() - 1; String m = servidor.arg("m");
  if (z >= 0 && z < 2 && (m == "auto" || m == "on" || m == "off")) { zonaModo[z] = m; if (m != "auto") ponerValvula(z, m == "on"); }
  ok();
}
void rutaLimpiar() { limpiando = true; fasesLimpieza = 0; tLimpieza = 0; ok(); }
void rutaSeguidor() { seguidor = servidor.arg("e") == "on"; if (!seguidor) servoGrados(PIN_SERVO_SEGUIDOR, CANAL_SEGUIDOR, 90 - 12); ok(); }
void rutaHora() {
  long t = servidor.arg("t").toInt(); int tz = servidor.arg("tz").toInt();   // tz = minutos (getTimezoneOffset)
  if (t > 1600000000L) {
    char zona[16]; snprintf(zona, sizeof(zona), "UTC%+d", tz / 60);         // Lima: getTimezoneOffset()=300 -> "UTC+5"
    setenv("TZ", zona, 1); tzset();
    struct timeval tv = {t, 0}; settimeofday(&tv, nullptr); horaValida = true;
  }
  ok();
}
void rutaReset() { litrosIn = litrosOut = whPanel = whBomba = pico = 0; ciclos = 0; ok(); }
void rutaCalibrar() {           // con el panel LIMPIO y la bomba encendida al sol: /calibrar?que=panel
  if (servidor.arg("que") == "panel" && hay.ads && pPanel > 3) {
    kPanel = pPanel / max(0.05f, (ldrE + ldrO) / 2); prefs.putFloat("kPanel", kPanel);
  }
  ok();
}
void rutaConfig() {
  String s = "{\"version\":\"3.0\",\"wifi\":\"" + String(WIFI_NOMBRE) + "\",\"ip\":\"" + WiFi.softAPIP().toString() + "\",\"kPanel\":" + num(kPanel, 3) + "}";
  cors(); servidor.send(200, "application/json", s);
}

// ---------------- ARCHIVOS (interfaz web comprimida en LittleFS) ----------------
String tipo(const String& r) {
  if (r.endsWith(".html")) return "text/html";
  if (r.endsWith(".css")) return "text/css";
  if (r.endsWith(".js")) return "application/javascript";
  if (r.endsWith(".woff2")) return "font/woff2";
  if (r.endsWith(".svg")) return "image/svg+xml";
  if (r.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}
bool servirArchivo(String r) {
  if (r.endsWith("/")) r += "index.html";
  if (!hay.fs) return false;
  String real = LittleFS.exists(r) ? r : (LittleFS.exists(r + ".gz") ? r + ".gz" : "");
  if (!real.length()) return false;
  File f = LittleFS.open(real, "r");
  if (r.startsWith("/l/") || r.startsWith("/f/")) servidor.sendHeader("Cache-Control", "max-age=604800");
  servidor.streamFile(f, tipo(r));        // el núcleo agrega Content-Encoding: gzip a los .gz
  f.close();
  return true;
}
const char RESPALDO[] PROGMEM = R"HTML(<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AgroSol IoT</title><body style="font-family:sans-serif;background:#060D0B;color:#ECE7DA;padding:20px">
<h1>AgroSol IoT</h1><p>Falta subir la interfaz: ejecuta <b>python tools/preparar_data.py</b> y luego <b>Upload Filesystem Image</b>.</p>
<pre id="d">Conectando...</pre><script>setInterval(async()=>{try{d.textContent=JSON.stringify(await(await fetch('/api')).json(),null,1)}catch(e){}},1500)</script></body></html>)HTML";
void raiz() { if (!servirArchivo("/index.html")) servidor.send_P(200, "text/html", RESPALDO); }
void noEncontrado() {
  if (servidor.method() == HTTP_OPTIONS) { cors(); servidor.send(204); return; }
  if (!servirArchivo(servidor.uri())) servidor.send(404, "text/plain", "No encontrado");
}

// ---------------- SETUP Y LOOP ----------------
void setup() {
  Serial.begin(115200); delay(200);
  Serial.println("\n=== AgroSol IoT v3.0 ===");
  pinMode(PIN_BOYA_ALTA, INPUT_PULLUP); pinMode(PIN_BOYA_BAJA, INPUT_PULLUP);
  pinMode(PIN_CAUDAL, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_CAUDAL), contarPulso, FALLING);
  pinMode(PIN_VALV1, OUTPUT); pinMode(PIN_VALV2, OUTPUT); ponerValvula(0, false); ponerValvula(1, false);
  PWM_INICIAR(PIN_BOMBA, CANAL_BOMBA, 1000, 8); ponerBomba(false, 0); ciclos = 0;
  PWM_INICIAR(PIN_SERVO_LIMPIA, CANAL_LIMPIA, 50, 16); servoGrados(PIN_SERVO_LIMPIA, CANAL_LIMPIA, 5);
  PWM_INICIAR(PIN_SERVO_SEGUIDOR, CANAL_SEGUIDOR, 50, 16); servoGrados(PIN_SERVO_SEGUIDOR, CANAL_SEGUIDOR, 78);
  pinMode(PIN_TRIG, OUTPUT); pinMode(PIN_ECHO, INPUT);
  analogReadResolution(12);

  Wire.begin(21, 22);
  hay.inaPanel = inaPanel.begin();
  hay.inaBomba = inaBomba.begin();
  hay.bme = bme.begin(0x76) || bme.begin(0x77);
  hay.oled = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  hay.vl53 = vl53.begin();
  hay.ads = ads.begin(0x48); if (hay.ads) ads.setGain(GAIN_ONE);
  hay.mlx = mlx.begin();
  hay.mpu = mpu.begin(); if (hay.mpu) mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
  ds18.begin(); ds18.setWaitForConversion(false); hay.ds18 = ds18.getDeviceCount() > 0; if (hay.ds18) ds18.requestTemperatures();
  digitalWrite(PIN_TRIG, LOW); delayMicroseconds(3); digitalWrite(PIN_TRIG, HIGH); delayMicroseconds(12); digitalWrite(PIN_TRIG, LOW);
  hay.pozo = pulseIn(PIN_ECHO, HIGH, 30000) > 0;
  prefs.begin("agrosol", false); kPanel = prefs.getFloat("kPanel", 0);
  Serial.printf("Sensores: INA panel %d | INA bomba %d | BME280 %d | OLED %d | VL53L0X %d | ADS1115 %d | MLX90614 %d | MPU6050 %d | DS18B20 %d | pozo %d\n",
                hay.inaPanel, hay.inaBomba, hay.bme, hay.oled, hay.vl53, hay.ads, hay.mlx, hay.mpu, hay.ds18, hay.pozo);

  hay.fs = LittleFS.begin(true);
  Serial.println(hay.fs && (LittleFS.exists("/index.html") || LittleFS.exists("/index.html.gz")) ? "Interfaz encontrada" : "Falta la interfaz: Upload Filesystem Image");

  bool conHotspot = strlen(HOTSPOT_NOMBRE) > 0;
  WiFi.mode(conHotspot ? WIFI_AP_STA : WIFI_AP);
  WiFi.softAP(WIFI_NOMBRE, WIFI_CLAVE);
  if (conHotspot) WiFi.begin(HOTSPOT_NOMBRE, HOTSPOT_CLAVE);
  if (MDNS.begin("agrosol")) MDNS.addService("http", "tcp", 80);
  Serial.printf("Red %s (clave %s) -> http://%s  o  http://agrosol.local\n", WIFI_NOMBRE, WIFI_CLAVE, WiFi.softAPIP().toString().c_str());

  servidor.on("/", raiz);
  servidor.on("/api", enviarApi);
  servidor.on("/modo", rutaModo);
  servidor.on("/valvula", rutaValvula);
  servidor.on("/limpiar", rutaLimpiar);
  servidor.on("/seguidor", rutaSeguidor);
  servidor.on("/hora", rutaHora);
  servidor.on("/reset", rutaReset);
  servidor.on("/calibrar", rutaCalibrar);
  servidor.on("/config", rutaConfig);
  servidor.onNotFound(noEncontrado);
  servidor.begin();
  tLect = millis();
}

void loop() {
  servidor.handleClient();
  leerRapidas();
  leerLentas();
  leerVibracion();
  controlar();
  moverServos();
  dibujarOled();
  static unsigned long tSerie = 0;
  if (millis() - tSerie > 2000) {
    tSerie = millis();
    Serial.printf("P=%.1fW V=%.1fV Q=%.2fL/min Tq=%.0f%% Z1=%.0f%% Z2=%.0f%% Bomba=%d(%.0f%%) %s\n",
                  pPanel, vPanel, caudal, nivelPct, humedad[0], (humedad[1] + humedad[2]) / 2, bombaOn, pwm, estado.c_str());
  }
}
