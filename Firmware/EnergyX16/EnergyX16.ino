// EnergyMeneger — локальное управление макетом, ESP32 Relay X16 v1.2.
// Arduino IDE: ESP32 Dev Module. Монитор порта: 115200, Newline или Both NL & CR.
#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <esp_system.h>

constexpr uint8_t DATA_PIN = 14, CLOCK_PIN = 13, LATCH_PIN = 12;
constexpr uint8_t OE_PIN = 5, CLEAR_PIN = 4;
constexpr unsigned MAX_SECONDS = 30;
constexpr unsigned DEFAULT_SECONDS = 5;
constexpr char AP_NAME[] = "Energy-X16";
WebServer server(80);
String password, nonce;
bool wifiStarted = false;
SemaphoreHandle_t relayLock;
unsigned active = 0;
uint32_t started = 0, duration = 0;

// Сохраняем порядок байтов из рабочего sketch_dec11a.
void setRelays(uint16_t state) {
  digitalWrite(LATCH_PIN, LOW);
  shiftOut(DATA_PIN, CLOCK_PIN, MSBFIRST, highByte(state));
  shiftOut(DATA_PIN, CLOCK_PIN, MSBFIRST, lowByte(state));
  digitalWrite(LATCH_PIN, HIGH);
}

// Все изменения состояния после запуска защищены одним мьютексом.
void stopLocked() {
  setRelays(0);
  active = 0;
  duration = 0;
}

void timerTask(void *) {
  for (;;) {
    xSemaphoreTake(relayLock, portMAX_DELAY);
    if (active && uint32_t(millis() - started) >= duration) stopLocked();
    xSemaphoreGive(relayLock);
    vTaskDelay(pdMS_TO_TICKS(10) + 1);
  }
}

String statusText() {
  xSemaphoreTake(relayLock, portMAX_DELAY);
  unsigned channel = active;
  uint32_t elapsed = millis() - started;
  unsigned left = elapsed >= duration ? 0 : (duration - elapsed + 999) / 1000;
  xSemaphoreGive(relayLock);
  if (!channel) return "ALL OFF";
  return String("ON ") + channel + " / " + left + " s";
}

// Допускаем только целые десятичные числа в указанном диапазоне.
unsigned parseNumber(const String &s, unsigned limit) {
  if (!s.length() || s.length() > 3) return 0;
  unsigned n = 0;
  for (size_t i = 0; i < s.length(); ++i) {
    if (s[i] < '0' || s[i] > '9') return 0;
    n = 10 * n + s[i] - '0';
  }
  return n <= limit ? n : 0;
}

String command(String line) {
  line.trim();
  line.toUpperCase();
  if (line == "STATUS") return statusText();
  if (line == "STOP" || line == "OFF" || line == "ALL OFF") {
    xSemaphoreTake(relayLock, portMAX_DELAY);
    stopLocked();
    xSemaphoreGive(relayLock);
    return "ALL OFF";
  }
  bool on = line.startsWith("ON ");
  if (!on && !line.startsWith("OFF ")) return "ERR: HELP";
  String args = line.substring(on ? 3 : 4);
  args.trim();
  int split = args.indexOf(' ');
  unsigned seconds = DEFAULT_SECONDS;
  if (split >= 0) {
    if (!on) return "ERR: OFF 1..16";
    String timeArg = args.substring(split + 1);
    timeArg.trim();
    seconds = parseNumber(timeArg, MAX_SECONDS);
    args.remove(split);
  }
  unsigned channel = parseNumber(args, 16);
  if (!channel || !seconds) return "ERR: channel 1..16, seconds 1..30";
  xSemaphoreTake(relayLock, portMAX_DELAY);
  if (on && active) {
    xSemaphoreGive(relayLock);
    return "ERR: STOP first";
  }
  if (on) {
    started = millis();
    duration = seconds * 1000UL;
    active = channel;
    setRelays(uint16_t(1U << (channel - 1)));
  } else if (active == channel) {
    stopLocked();
  }
  xSemaphoreGive(relayLock);
  return statusText();
}

const char PAGE[] PROGMEM = R"HTML(<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Цех 3 · Energy X16</title>
<style>
body{background:#151719;color:#eee;font:17px system-ui;margin:28px auto;padding:0 16px;max-width:560px}
small{color:#ffa044;letter-spacing:2px}h1{margin:8px 0}p{color:#bbc1c8}
div{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin:18px 0}
button,select{font:bold 18px system-ui;background:#303438;color:white;border:1px solid #52575b;border-radius:10px;padding:14px 6px}
button{cursor:pointer}button:disabled{opacity:.5}button.live{background:#ff932f;color:#151719;opacity:1}
#stop{width:100%;background:#c73830}output{color:#ffa044;display:block;margin:12px 0}
</style>
<small>ENERGY / X16</small><h1>Цех №3</h1>
<p>Нажми номер реле для запуска. Одновременно доступен один канал.</p>
<label>Время работы <select id="sec"><option>1</option><option>2</option><option selected>5</option><option>10</option><option>15</option><option>30</option></select> с</label>
<output id="state">Подключение…</output><button id="stop">Выключить всё</button>
<div id="grid"></div><p>Показана команда платы. Датчика вращения нет. При закрытии страницы таймер продолжит работу.</p>
<script>
const grid=document.querySelector('#grid'),state=document.querySelector('#state');
let version=0;
async function request(cmd){
 const id=++version;
 try{
  const res=await fetch(cmd?'/relay':'/status',cmd?{method:'POST',headers:{'X-Key':'%KEY%'},body:new URLSearchParams({cmd})}:{cache:'no-store'});
  const s=await res.text();
  if(id!==version)return;
  state.textContent=s==='ALL OFF'?'Все реле выключены':s.replace(/^ON (\d+) \/ (\d+) s$/,'Реле $1 · осталось $2 с');
  for(const b of grid.children){b.disabled=s!=='ALL OFF';b.classList.toggle('live',s.startsWith('ON '+b.value+' '))}
 }catch(e){if(id===version){state.textContent='Нет связи с платой';for(const b of grid.children)b.disabled=true}}
}
for(let n=1;n<=16;n++){
 const b=document.createElement('button');b.value=n;b.textContent=n;b.disabled=true;
 b.onclick=()=>request('ON '+n+' '+document.querySelector('#sec').value);grid.append(b);
}
document.querySelector('#stop').onclick=()=>request('STOP');
request();setInterval(()=>request(),1000);
</script></html>)HTML";

String randomKey() {
  char key[17];
  snprintf(key, sizeof(key), "%08lx%08lx", (unsigned long)esp_random(), (unsigned long)esp_random());
  return String(key);
}

void startWifi() {
  if (!wifiStarted) {
    if (statusText() != "ALL OFF") {
      Serial.println("STOP first");
      return;
    }
    WiFi.mode(WIFI_AP);
    password = randomKey();
    nonce = randomKey();
    if (!WiFi.softAP(AP_NAME, password.c_str())) {
      WiFi.mode(WIFI_OFF);
      Serial.println("ERR: AP");
      return;
    }
    static const char *headers[] = {"X-Key"};
    server.collectHeaders(headers, 1);
    server.on("/", HTTP_GET, []() {
      String page = PAGE;
      page.replace("%KEY%", nonce);
      server.sendHeader("Cache-Control", "no-store");
      server.send(200, "text/html; charset=utf-8", page);
    });
    server.on("/status", HTTP_GET, []() {
      server.sendHeader("Cache-Control", "no-store");
      server.send(200, "text/plain", statusText());
    });
    server.on("/relay", HTTP_POST, []() {
      if (server.header("X-Key") != nonce) {
        server.send(403, "text/plain", "Reload page");
        return;
      }
      String result = command(server.arg("cmd"));
      server.send(result.startsWith("ERR") ? 400 : 200, "text/plain", result);
    });
    server.begin();
    wifiStarted = true;
  }
  Serial.printf("SSID: %s\nPassword: %s\nhttp://%s/\n", AP_NAME, password.c_str(), WiFi.softAPIP().toString().c_str());
}

void setup() {
  pinMode(OE_PIN, OUTPUT);
  digitalWrite(OE_PIN, HIGH);
  pinMode(DATA_PIN, OUTPUT);
  pinMode(CLOCK_PIN, OUTPUT);
  pinMode(LATCH_PIN, OUTPUT);
  pinMode(CLEAR_PIN, OUTPUT);
  digitalWrite(CLEAR_PIN, HIGH);
  setRelays(0);
  Serial.begin(115200);
  relayLock = xSemaphoreCreateMutex();
  if (!relayLock || xTaskCreate(timerTask, "relayTimer", 3072, nullptr, 3, nullptr) != pdPASS) {
    Serial.println("ERR: timer unavailable, outputs disabled");
    for (;;) delay(1000);
  }
  digitalWrite(OE_PIN, LOW);
  Serial.println("Energy X16 | ALL OFF | HELP");
}

void loop() {
  static String line;
  static bool invalid = false;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r' || c == '\n') {
      line.trim();
      line.toUpperCase();
      if (invalid) Serial.println("ERR: invalid line");
      else if (line == "HELP") Serial.println("ON <1..16> [1..30 seconds] | OFF <1..16> | STOP | STATUS | WIFI");
      else if (line == "WIFI") startWifi();
      else if (line.length()) Serial.println(command(line));
      line = "";
      invalid = false;
    } else if (c < 32 || c > 126 || line.length() >= 48) invalid = true;
    else if (!invalid) line += c;
  }
  if (wifiStarted) server.handleClient();
  delay(2);
}

