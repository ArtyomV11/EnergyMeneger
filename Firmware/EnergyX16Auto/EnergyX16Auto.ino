// EnergyMeneger — локальное управление макетом, ESP32 Relay X16 v1.2.
// Arduino IDE: ESP32 Dev Module. Монитор порта: 115200, Newline или Both NL & CR.
#include <Arduino.h>
#include <Preferences.h>
#include <psa/crypto.h>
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
bool wifiStarted = false, homeMode = false;
uint32_t lastKeep = 0;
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
    if (active && (uint32_t(millis() - started) >= duration ||
        (homeMode && uint32_t(millis() - lastKeep) >= 3000))) stopLocked();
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

// Режим HOME для Arduino ESP32 4.0.0. Локальный ключ создаётся при подключении.
String homeKey, challenge, networkName;
String networkPassword;
bool autoJoining = false;
uint32_t issuedAt = 0;
int promptStep = 0;
mbedtls_svc_key_id_t macKey = {};

String signMessage(const String &message) {
  uint8_t bytes[32];
  size_t count = 0;
  if (psa_mac_compute(macKey, PSA_ALG_HMAC(PSA_ALG_SHA_256),
      (const uint8_t*)message.c_str(), message.length(), bytes, sizeof(bytes), &count)
      != PSA_SUCCESS || count != sizeof(bytes)) return "";
  char hex[65];
  for (size_t i = 0; i < count; ++i) snprintf(hex + i * 2, 3, "%02x", bytes[i]);
  return String(hex);
}

bool prepareKey() {
  if (psa_crypto_init() != PSA_SUCCESS) return false;
  if (!autoJoining) homeKey = randomKey() + randomKey();
  psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
  psa_set_key_type(&attr, PSA_KEY_TYPE_HMAC);
  psa_set_key_usage_flags(&attr, PSA_KEY_USAGE_SIGN_MESSAGE);
  psa_set_key_algorithm(&attr, PSA_ALG_HMAC(PSA_ALG_SHA_256));
  bool ok = homeKey.length() == 32 && psa_import_key(&attr,
    (const uint8_t*)homeKey.c_str(), homeKey.length(), &macKey) == PSA_SUCCESS;
  psa_reset_key_attributes(&attr);
  return ok && signMessage("check").length() == 64;
}

void handleControl() {
  String body = server.arg("plain");
  String token = challenge;
  challenge = "";
  int split = body.indexOf(':');
  if (token.length() != 32 || uint32_t(millis()-issuedAt) > 1600 ||
      split < 1 || split > 6 || body.length() != split + 65) {
    server.send(403, "text/plain", "expired");
    return;
  }
  String action = body.substring(0, split);
  String msg = token + ":" + action;
  String expected = signMessage(msg);
  uint8_t diff = 0;
  if (expected.length() == 64) {
    for (int i=0; i<64; ++i) diff |= expected[i] ^ body[split+1+i];
  } else diff = 1;
  if (diff || (action!="START" && action!="KEEP" && action!="STOP" && action!="STATUS")) {
    server.send(403, "text/plain", "invalid");
    return;
  }
  xSemaphoreTake(relayLock, portMAX_DELAY);
  uint32_t now = millis();
  if (active && (uint32_t(now-started)>=duration || uint32_t(now-lastKeep)>=3000)) stopLocked();
  if (action=="STOP") stopLocked();
  if (action=="START" && !active) {
    active = 1;
    started = lastKeep = now;
    duration = 30000;
    setRelays(1);
  }
  if (action=="KEEP" && active) lastKeep = now;
  bool running = active == 1;
  xSemaphoreGive(relayLock);
  String state = running ? "ON" : "OFF";
  server.send(200, "text/plain", state + ":" + signMessage(msg + ":" + state));
}

void printHome() {
  Serial.printf("IP: %s\nKEY: %s\n", WiFi.localIP().toString().c_str(), homeKey.c_str());
}

void joinHome(const String &pass) {
  if (pass.length()<8 || pass.length()>63) {
    Serial.println("Password must be 8..63 bytes. Retry HOME.");
    return;
  }
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(networkName.c_str(), pass.c_str());
  uint32_t t = millis();
  while (WiFi.status()!=WL_CONNECTED && uint32_t(millis()-t)<18000) delay(100);
  if (WiFi.status()!=WL_CONNECTED || !prepareKey()) {
    WiFi.disconnect(true);
    Serial.println("HOME failed. Check 2.4 GHz Wi-Fi and retry HOME.");
    return;
  }
  server.on("/challenge", HTTP_GET, [](){
    challenge = randomKey() + randomKey();
    issuedAt = millis();
    server.sendHeader("Cache-Control", "no-store");
    server.send(200, "text/plain", challenge);
  });
  server.on("/control", HTTP_POST, handleControl);
  xSemaphoreTake(relayLock, portMAX_DELAY);
  homeMode = true;
  xSemaphoreGive(relayLock);
  server.begin();
  wifiStarted = true;
  networkPassword = pass;
  if (autoJoining) {
    Serial.printf("HOME connected. IP: %s. Type HOME for KEY.\n", WiFi.localIP().toString().c_str());
  } else printHome();
}

// Одно значение NVS для всей записи. Ввод через Serial не допускает переносов внутри полей.
void saveHome() {
  if (!homeMode || WiFi.status()!=WL_CONNECTED || statusText()!="ALL OFF") {
    Serial.println("Connect HOME and STOP first");
    return;
  }
  Preferences settings;
  String record = networkName + "\n" + networkPassword + "\n" + homeKey;
  bool ok = record.length() == networkName.length()+networkPassword.length()+34 &&
            settings.begin("x16home", false) &&
            settings.putString("profile", record) == record.length();
  settings.end();
  Serial.println(ok ? "SAVED. Auto HOME enabled." : "SAVE failed");
}

void restoreHome() {
  Preferences settings;
  if (!settings.begin("x16home", true)) return;
  String record = settings.getString("profile", "");
  settings.end();
  int a = record.indexOf('\n');
  if (a<1 || a>32) return;
  int b = record.indexOf('\n',a+1);
  if (b-a<9 || b-a>64 || record.length()!=b+33) return;
  networkName = record.substring(0,a);
  homeKey = record.substring(b+1);
  autoJoining = true;
  Serial.println("Auto HOME connecting...");
  joinHome(record.substring(a+1,b));
  autoJoining = false;
  if (!homeMode) homeKey = "";
}

void forgetHome() {
  command("STOP");
  challenge = "";
  Preferences settings;
  bool ok = settings.begin("x16home", false) && settings.clear();
  settings.end();
  if (!ok) {
    Serial.println("FORGET failed");
    return;
  }
  Serial.println("Profile removed. Restarting.");
  Serial.flush();
  ESP.restart();
}

void serialCommand(String &line) {
  if (!line.length()) return;
  if (promptStep == 1) {
    if (line.length()>32) {
      Serial.println("SSID too long. Retry HOME.");
      promptStep = 0;
      return;
    }
    networkName = line;
    promptStep = 2;
    Serial.println("Wi-Fi password:");
    return;
  }
  if (promptStep == 2) {
    promptStep = 0;
    joinHome(line);
    return;
  }
  line.trim();
  line.toUpperCase();
  if (line=="FORGET") forgetHome();
  else if (line=="SAVE") saveHome();
  else if (line=="HOME") {
    if (homeMode) printHome();
    else if (wifiStarted) Serial.println("Reset before changing mode");
    else if (statusText()!="ALL OFF") Serial.println("STOP first");
    else {
      promptStep=1;
      Serial.println("Wi-Fi SSID (2.4 GHz):");
    }
  } else if (line=="HELP") Serial.println("HOME | SAVE | FORGET | WIFI | STATUS | STOP | local: ON <1..16> [seconds] | OFF <1..16>");
  else if (homeMode && line!="STATUS" && line!="STOP" && line!="OFF" && line!="ALL OFF")
    Serial.println("HOME: STATUS or STOP");
  else if (line=="WIFI") startWifi();
  else {
    if (homeMode && line!="STATUS") challenge="";
    Serial.println(command(line));
  }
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
  Serial.println("Energy X16 v3 | ALL OFF | HOME or WIFI");
  restoreHome();
}

void loop() {
  static String line;
  static bool invalid = false;
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r' || c == '\n') {
      if (invalid) {
        promptStep=0;
        Serial.println("ERR: invalid line");
      } else serialCommand(line);
      line = "";
      invalid = false;
    } else if (uint8_t(c) < 32 || line.length() >= 96) invalid = true;
    else if (!invalid) line += c;
  }
  if (homeMode && WiFi.status()!=WL_CONNECTED) {
    challenge = "";
    xSemaphoreTake(relayLock, portMAX_DELAY);
    if (active) stopLocked();
    xSemaphoreGive(relayLock);
  } else if (wifiStarted) server.handleClient();
  delay(2);
}



