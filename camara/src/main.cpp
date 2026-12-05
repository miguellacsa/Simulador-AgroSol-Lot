/*
  AgroSol IoT · Cámara de cultivo (ESP32-CAM AI-Thinker)
  Se conecta a la red del ESP32 principal (AgroSol-IoT) con IP fija 192.168.4.50.
   http://192.168.4.50/capture     -> una foto JPEG (el dashboard la analiza: cobertura verde y amarillamiento)
   http://192.168.4.50:81/stream   -> video en vivo (MJPEG)
  Ambas rutas envían CORS para que el dashboard pueda leer los píxeles.
*/
#include <Arduino.h>
#include <WiFi.h>
#include "esp_camera.h"
#include "esp_http_server.h"

const char* WIFI_NOMBRE = "AgroSol-IoT";
const char* WIFI_CLAVE  = "agrosol2026";
IPAddress IP_CAM(192, 168, 4, 50), PUERTA(192, 168, 4, 1), MASCARA(255, 255, 255, 0);

// Pines de la ESP32-CAM AI-Thinker
#define PWDN_GPIO_NUM 32
#define RESET_GPIO_NUM -1
#define XCLK_GPIO_NUM 0
#define SIOD_GPIO_NUM 26
#define SIOC_GPIO_NUM 27
#define Y9_GPIO_NUM 35
#define Y8_GPIO_NUM 34
#define Y7_GPIO_NUM 39
#define Y6_GPIO_NUM 36
#define Y5_GPIO_NUM 21
#define Y4_GPIO_NUM 19
#define Y3_GPIO_NUM 18
#define Y2_GPIO_NUM 5
#define VSYNC_GPIO_NUM 25
#define HREF_GPIO_NUM 23
#define PCLK_GPIO_NUM 22
#define LED_FLASH 4

httpd_handle_t servidor = NULL, servidorVideo = NULL;
#define LIMITE "agrosolframe"
static const char* TIPO_STREAM = "multipart/x-mixed-replace;boundary=" LIMITE;
static const char* SEPARADOR = "\r\n--" LIMITE "\r\n";
static const char* CABECERA = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

static esp_err_t foto(httpd_req_t* req) {
  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) { httpd_resp_send_500(req); return ESP_FAIL; }
  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  esp_err_t r = httpd_resp_send(req, (const char*)fb->buf, fb->len);
  esp_camera_fb_return(fb);
  return r;
}

static esp_err_t video(httpd_req_t* req) {
  char cab[64];
  esp_err_t r = httpd_resp_set_type(req, TIPO_STREAM);
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  while (r == ESP_OK) {
    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb) { r = ESP_FAIL; break; }
    size_t n = snprintf(cab, sizeof(cab), CABECERA, fb->len);
    r = httpd_resp_send_chunk(req, SEPARADOR, strlen(SEPARADOR));
    if (r == ESP_OK) r = httpd_resp_send_chunk(req, cab, n);
    if (r == ESP_OK) r = httpd_resp_send_chunk(req, (const char*)fb->buf, fb->len);
    esp_camera_fb_return(fb);
    delay(40);   // ~20 cuadros por segundo como máximo
  }
  return r;
}

static esp_err_t inicio(httpd_req_t* req) {
  const char* html = "<html><body style='background:#060D0B;color:#ECE7DA;font-family:sans-serif'><h2>AgroSol IoT · CAM-01</h2>"
                     "<img src='' id='v' style='width:100%;max-width:800px'><script>v.src=location.origin+':81/stream'</script></body></html>";
  httpd_resp_set_type(req, "text/html");
  return httpd_resp_send(req, html, strlen(html));
}

void iniciarServidores() {
  httpd_config_t c = HTTPD_DEFAULT_CONFIG();
  httpd_uri_t uInicio = {"/", HTTP_GET, inicio, NULL};
  httpd_uri_t uFoto = {"/capture", HTTP_GET, foto, NULL};
  if (httpd_start(&servidor, &c) == ESP_OK) { httpd_register_uri_handler(servidor, &uInicio); httpd_register_uri_handler(servidor, &uFoto); }
  c.server_port = 81; c.ctrl_port += 1;
  httpd_uri_t uVideo = {"/stream", HTTP_GET, video, NULL};
  if (httpd_start(&servidorVideo, &c) == ESP_OK) httpd_register_uri_handler(servidorVideo, &uVideo);
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_FLASH, OUTPUT); digitalWrite(LED_FLASH, LOW);
  camera_config_t cfg = {};
  cfg.ledc_channel = LEDC_CHANNEL_0; cfg.ledc_timer = LEDC_TIMER_0;
  cfg.pin_d0 = Y2_GPIO_NUM; cfg.pin_d1 = Y3_GPIO_NUM; cfg.pin_d2 = Y4_GPIO_NUM; cfg.pin_d3 = Y5_GPIO_NUM;
  cfg.pin_d4 = Y6_GPIO_NUM; cfg.pin_d5 = Y7_GPIO_NUM; cfg.pin_d6 = Y8_GPIO_NUM; cfg.pin_d7 = Y9_GPIO_NUM;
  cfg.pin_xclk = XCLK_GPIO_NUM; cfg.pin_pclk = PCLK_GPIO_NUM; cfg.pin_vsync = VSYNC_GPIO_NUM; cfg.pin_href = HREF_GPIO_NUM;
  cfg.pin_sccb_sda = SIOD_GPIO_NUM; cfg.pin_sccb_scl = SIOC_GPIO_NUM; cfg.pin_pwdn = PWDN_GPIO_NUM; cfg.pin_reset = RESET_GPIO_NUM;
  cfg.xclk_freq_hz = 20000000; cfg.pixel_format = PIXFORMAT_JPEG;
  cfg.frame_size = FRAMESIZE_VGA; cfg.jpeg_quality = 12;
  cfg.fb_count = psramFound() ? 2 : 1;
  cfg.fb_location = psramFound() ? CAMERA_FB_IN_PSRAM : CAMERA_FB_IN_DRAM;
  cfg.grab_mode = CAMERA_GRAB_LATEST;
  if (esp_camera_init(&cfg) != ESP_OK) { Serial.println("Error al iniciar la cámara: revisa el cable plano"); delay(3000); ESP.restart(); }
  sensor_t* s = esp_camera_sensor_get();
  s->set_whitebal(s, 1); s->set_awb_gain(s, 1); s->set_saturation(s, 1);   // colores naturales para el análisis de verde

  WiFi.mode(WIFI_STA);
  WiFi.config(IP_CAM, PUERTA, MASCARA);
  WiFi.begin(WIFI_NOMBRE, WIFI_CLAVE);
  Serial.print("Conectando a AgroSol-IoT");
  while (WiFi.status() != WL_CONNECTED) { delay(400); Serial.print("."); }
  Serial.printf("\nCámara lista: http://%s/capture  y  http://%s:81/stream\n", WiFi.localIP().toString().c_str(), WiFi.localIP().toString().c_str());
  iniciarServidores();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) { WiFi.reconnect(); delay(2000); }
  delay(100);
}
