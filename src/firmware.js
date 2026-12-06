// The Fire Guard main sketch for the team's build: ESP32 + 5 RGB LEDs on the PCA9685 servo shield + HC-SR04.
// It follows the Team Workshop 2.30 criteria (see the Criteria page): sprinkler with a specific water volume per
// fire class, fume sensor (normal / gas / fire), refill pump with tank and refill colours, LCD with pump states,
// water volume and temperature, LED indicators, and temperature before / during / after a fire.
// buildSketch() still takes the old options object so saved projects keep working; the build is fixed.
export function buildSketch() {
  return String.raw`// Fire Guard: ESP32 fire detection, auto-sprinkler and tank refill (MAIN sketch)
// Board: ESP32 Dev Module. Libraries: LiquidCrystal I2C, Adafruit PWM Servo Driver.
// LEDs: 5 RGB LEDs on the PCA9685 servo shield (I2C 0x40, SDA 18 / SCL 23). LCD: SDA 21 / SCL 22.
//
// FIRE = the flame sensor sees a flame, or the DHT22 reads 38 C or more.
// Sprinkler: sprays SPRAY_ML for the fire class, again and again while the fire lasts.
// Refill: starts at 30 %, stops at 95 %, also while the sprinkler sprays.
// Serial Monitor (115200, "Newline"): clean, temp 29.5, empty, full, dist, cal, reset.
#include <Wire.h>
// DHT22: read by this sketch itself (readDHT22 below), no DHT library. The dhtESP32-rmt library worked in a test
// sketch but got no answer from the sensor inside this one, on the same wiring.
#include <LiquidCrystal_I2C.h>
#include <Preferences.h>
#include <Adafruit_PWMServoDriver.h>

// ---- pins ----
#define DHT_PIN       4
#define MQ2_PIN       34   // MQ-2 AO through the 10k/20k divider
#define FLAME_PIN     27   // flame sensor DO: LOW = flame
#define TRIG_PIN      25   // HC-SR04 TRIG
#define ECHO_PIN      35   // HC-SR04 ECHO through the 1k/2k divider
#define RELAY_SPR     16   // IN1 -> sprinkler pump
#define RELAY_REF     17   // IN2 -> refill pump
#define BUZZER_PIN    19

// Most flame sensors pull DO LOW for a flame. If yours shows F99% with no fire, set this to false.
const bool FLAME_ACTIVE_LOW = true;

// ---- RGB LEDs: LED n uses PCA9685 channels 3n (red), 3n+1 (green), 3n+2 (blue) ----
#define RGB_SPR   0   // sprinkler: blue standby, green spraying
#define RGB_REF   1   // refill: off, or red / blue / green as the tank fills
#define RGB_TANK  2   // tank: red empty, orange almost empty, blue half, green full
#define RGB_FIRE  3   // fire class: off, green, blue, yellow, orange, red
#define RGB_FUME  4   // fume: green normal, orange gas, red fire
const int OFF[3]    = {0, 0, 0};
const int GREEN[3]  = {0, 255, 0};
const int BLUE[3]   = {0, 0, 255};
const int YELLOW[3] = {255, 50, 0};   // tested on the team's LEDs
const int ORANGE[3] = {255, 15, 0};
const int RED[3]    = {255, 0, 0};

// ---- settings ----
const int TANK_FULL_ML    = 310;    // water between 0 % (pump just covered) and 100 %
const float PUMP_ML_PER_S = 25.0;   // sprinkler flow (run 10 s into a cup, divide by 10)
const int SPRAY_ML[6] = {0, 30, 60, 90, 120, 150};  // none, LOW, MODERATE, HIGH, VERY HIGH, EXTREME
const float HOT_C         = 38;     // heat alone counts as a fire from here
const float TANK_EMPTY_CM = 10.7;   // sensor to the water at 0 %
const float TANK_FULL_CM  = 4.2;    // sensor to the water at 100 %
const int REFILL_START    = 30;     // %
const int REFILL_STOP     = 95;     // %
const int SPRAY_STOP_PCT  = 10;     // % tank: sprinkler stops so its pump stays under water
const int SPRAY_START_PCT = 15;     // % tank: and may start again above this
const unsigned long SPRAY_MIN_MS   = 3000;   // every spray runs at least this long
const unsigned long FIRE_GONE_MS   = 3000;   // spraying stops when the fire has been gone this long
const unsigned long SETTLE_MS      = 5000;   // fire class held this long after spraying (wet sensors)
const unsigned long AFTER_MS       = 30000;  // "after the fire" temperature, 30 s after spraying
const unsigned long REFILL_MAX_MS  = 90000;  // refill stops if the level hasn't risen 5 % in this long
const unsigned long REFILL_WAIT_MS = 60000;  // ... and tries again after this
const unsigned long MQ2_WARMUP_MS  = 30000;  // no gas alarm while the MQ-2 warms up
const float GAS_RISE_V    = 0.5;    // GAS when this far above clean air, clear below 0.3 V
// Flame: in each 0.25 s window DO must be LOW at least 3 times (a lighter blinks it). While a pump runs its
// noise also pulls DO LOW for a moment, so then a window needs DO LOW 30 % of the time.
const int FLAME_MIN_READS = 3;
const int FLAME_PUMP_PCT  = 30;

LiquidCrystal_I2C lcd(0x27, 20, 4);
Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40, Wire1);

float temperature = 28, humidity = 60, rawTemp = 28;
int dhtFails = 0;
bool dhtOk = false;                     // false until the first good DHT22 reading (LCD shows T:-- until then)
const unsigned long DHT_EVERY_MS = 2500;
const char *DHT_ERRORS[] = {"OK", "too soon", "RMT driver", "no answer (wires / power)", "no answer to start (wires)",
                            "bad data (noise)", "bad checksum (noise)", "too few bits (noise)", "too many bits (noise)"};
bool flame = false, hot = false, gas = false, mq2Ready = false;
unsigned long lastFlameSeen = 0;
int flameLow = 0, flameReads = 0, flameHist = 0, flamePct = 0;
bool noisyWin = false;
float gasV = 0;
int gasHits = 0, gasPpm = 0;
int tankPct = 0;
float lastDistCm = -1;

bool sprinkler = false, refill = false;
bool relayOn[2] = {false, false};
unsigned long lastRelaySwitch = 0, sprayStart = 0, sprayEnd = 0, lastFireAt = 0;
int burstMl = 0, lowHits = 0, heldClass = 0;
float burstDone = 0;
unsigned long refillStart = 0, refillBlockedUntil = 0;
int refillBestPct = 0, fullHits = 0;

// fire record: temperature before / during (peak) / after, water used
bool inFire = false, haveReport = false;
float calmTemp = 28, tBefore = 28, tPeak = 28, tAfter = 0, fireMl = 0;
int fireMaxClass = 0;
unsigned long fireOutAt = 0;

// calibration (saved in flash)
Preferences prefs;
float tempOffset = 0, mq2CleanV = 0.3;
float tankEmptyCm = TANK_EMPTY_CM, tankFullCm = TANK_FULL_CM;

unsigned long lastDht = 0, lastFast = 0, lastLog = 0, lastResync = 0;
String lcdShown[4];
int ledNow[15];

// ================= outputs =================

// Relays are active-LOW: ON pulls IN LOW, OFF lets it float up to the relay board's 5 V.
void setRelay(int idx, bool on) {
  if (relayOn[idx] == on) return;
  relayOn[idx] = on;
  int pin = idx == 0 ? RELAY_SPR : RELAY_REF;
  if (on) { pinMode(pin, OUTPUT); digitalWrite(pin, LOW); }
  else pinMode(pin, INPUT);
  lastRelaySwitch = millis();
}

void setChannel(int ch, int v) {
  if (v <= 0) pwm.setPWM(ch, 0, 4096);
  else if (v >= 255) pwm.setPWM(ch, 4096, 0);
  else pwm.setPWM(ch, 0, v * 16);
}

void setRGB(int led, const int c[]) {
  for (int k = 0; k < 3; k++) {
    if (ledNow[led * 3 + k] == c[k]) continue;
    ledNow[led * 3 + k] = c[k];
    setChannel(led * 3 + k, c[k]);
  }
}

void lcdLine(int row, String text) {
  if (text.length() > 20) text = text.substring(0, 20);
  while (text.length() < 20) text += " ";
  if (text == lcdShown[row]) return;
  lcd.setCursor(0, row);
  lcd.print(text);
  lcdShown[row] = text;
}

// ================= sensors =================

float readGasVolts() {
  long adcSum = 0;
  for (int i = 0; i < 16; i++) adcSum += analogRead(MQ2_PIN);
  return adcSum / 16.0 * 3.3 / 4095.0 * 1.5;   // x1.5 undoes the divider
}

float measureCleanAir() {
  float vSum = 0;
  for (int i = 0; i < 10; i++) { vSum += readGasVolts(); delay(50); }
  return vSum / 10;
}

float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long us = pulseIn(ECHO_PIN, HIGH, 30000);
  if (us == 0) return -1;
  return us * 0.0348 / 2;   // sound at 28 C: 0.0348 cm/us, there and back
}

// Middle value of n readings: echoes off the bottle wall or the pump tube are ignored.
float medianOf(float v[], int n) {
  for (int i = 1; i < n; i++) {
    float x = v[i];
    int j = i - 1;
    while (j >= 0 && v[j] > x) { v[j + 1] = v[j]; j--; }
    v[j + 1] = x;
  }
  int mid = n / 2;
  return v[mid];
}

// n readings, the middle one (-1 = no echo). show = print each reading.
float measureCm(int count, bool show) {
  float v[9];
  int n = 0;
  for (int i = 0; i < count; i++) {
    float d = readDistanceCm();
    if (show) Serial.printf(" %.1f", d);
    if (d > 0 && d < 20) { v[n] = d; n++; }   // no echo or past the floor: skip it
    delay(10);
  }
  if (show) Serial.println();
  return n > 0 ? medianOf(v, n) : -1;
}

int readTankPercent() {
  float d = measureCm(5, false);
  if (d < 0) return tankPct;            // no echo: keep the last value
  lastDistCm = d;
  float span = tankEmptyCm - tankFullCm;
  if (span < 1) return tankPct;         // empty/full calibrated wrong: keep the last value
  float pct = (tankEmptyCm - d) * 100.0 / span;
  return constrain((int)pct, 0, 100);
}

// 0 none, 1 LOW, 2 MODERATE, 3 HIGH, 4 VERY HIGH, 5 EXTREME
int fireClass() {
  if (!flame && !hot) return 0;
  if (temperature >= 75) return 5;
  if (temperature >= 65) return 4;
  if (temperature >= 55) return 3;
  if (temperature >= 45) return 2;
  return 1;
}

// ================= Serial Monitor =================

void printCalibration() {
  Serial.printf("Calibration: DHT22 offset %.1f C, MQ-2 clean air %.2f V, tank empty %.1f cm, full %.1f cm\n",
                tempOffset, mq2CleanV, tankEmptyCm, tankFullCm);
}

void handleSerial() {
  if (Serial.available() == 0) return;
  String cmd = Serial.readStringUntil('\n');
  if (cmd.indexOf("temp") >= 0) {
    float ref = cmd.substring(cmd.indexOf(' ') + 1).toFloat();
    if (cmd.indexOf(' ') < 0 || ref < -20 || ref > 80) { Serial.println("Type: temp 29.5"); return; }
    if (!dhtOk) { Serial.println("No DHT22 reading yet, so there is nothing to calibrate."); return; }
    tempOffset = ref - rawTemp;
    prefs.putFloat("tempOffset", tempOffset);
    Serial.printf("Saved: DHT22 offset %.1f C\n", tempOffset);
  } else if (cmd.indexOf("clean") >= 0) {
    mq2CleanV = measureCleanAir();
    mq2Ready = true; gas = false; gasHits = 0;
    prefs.putFloat("mq2Clean", mq2CleanV);
    Serial.printf("Saved: MQ-2 clean air = %.2f V\n", mq2CleanV);
  } else if (cmd.indexOf("empty") >= 0 || cmd.indexOf("full") >= 0) {
    bool empty = cmd.indexOf("empty") >= 0;
    float d = measureCm(9, false);
    if (d < 0) { Serial.println("No echo: check the HC-SR04 wiring."); return; }
    if (empty) { tankEmptyCm = d; prefs.putFloat("tankEmpty", d); }
    else { tankFullCm = d; prefs.putFloat("tankFull", d); }
    Serial.printf("Saved: tank %s = %.1f cm from the sensor\n", empty ? "empty" : "full", d);
  } else if (cmd.indexOf("dist") >= 0) {
    Serial.print("Readings (cm):");
    Serial.printf("Distance to the water: %.1f cm (middle value)\n", measureCm(9, true));
  } else if (cmd.indexOf("reset") >= 0) {
    prefs.clear();
    tempOffset = 0; mq2CleanV = 0.3;
    tankEmptyCm = TANK_EMPTY_CM; tankFullCm = TANK_FULL_CM;
    Serial.println("Calibration reset to the defaults in the code.");
    printCalibration();
  } else if (cmd.indexOf("cal") >= 0) {
    printCalibration();
  } else {
    Serial.println("Commands: clean, temp 29.5, empty, full, dist, cal, reset");
  }
}

// ================= setup =================

// ---- DHT22, read directly (no library) ----
// The ESP32 pulls the data line LOW for 2 ms ("start"), then lets go. The DHT22 answers LOW 80 us, HIGH 80 us,
// then sends 40 bits: each bit is LOW ~50 us, then HIGH ~27 us for a 0 or ~70 us for a 1. The last byte is a checksum.
// Returns 0 = OK, 3 = no answer, 4 = no answer to start, 6 = bad checksum, 7 = too few bits (same numbers as before).
// Takes about 5 ms. Interrupts stay on; a rare disturbed bit fails the checksum and the next read 2.5 s later is fine.
#define DHT_OK 0

bool waitFor(int level, unsigned long timeoutUs) {
  unsigned long t0 = micros();
  while (digitalRead(DHT_PIN) != level) {
    if (micros() - t0 > timeoutUs) return false;
  }
  return true;
}

uint8_t readDHT22(float &t, float &h) {
  uint8_t data[5] = {0, 0, 0, 0, 0};
  pinMode(DHT_PIN, OUTPUT);
  digitalWrite(DHT_PIN, LOW);
  delay(2);                                  // start signal
  pinMode(DHT_PIN, INPUT_PULLUP);            // let go: the pull-ups take the line HIGH
  if (!waitFor(LOW, 200))  return 4;         // the DHT22 answers by pulling LOW within ~40 us
  if (!waitFor(HIGH, 150)) return 3;
  if (!waitFor(LOW, 150))  return 3;
  for (int i = 0; i < 40; i++) {
    if (!waitFor(HIGH, 100)) return 7;
    unsigned long rise = micros();
    if (!waitFor(LOW, 150)) return 7;
    if (micros() - rise > 48) data[i / 8] |= 0x80 >> (i % 8);   // long HIGH = 1
  }
  if ((uint8_t)(data[0] + data[1] + data[2] + data[3]) != data[4]) return 6;
  h = ((data[0] << 8) | data[1]) / 10.0;
  float temp = (((data[2] & 0x7F) << 8) | data[3]) / 10.0;
  t = (data[2] & 0x80) ? -temp : temp;       // top bit = below 0 C
  return DHT_OK;
}

void setup() {
  Serial.begin(115200);
  pinMode(FLAME_PIN, FLAME_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);  // a loose DO wire reads "no flame"
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(RELAY_SPR, INPUT);      // both pumps OFF
  pinMode(RELAY_REF, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(DHT_PIN, INPUT_PULLUP); // DHT22 data line: idles HIGH (module pull-up + the ESP32's own)

  prefs.begin("fireguard", false);
  tempOffset = prefs.getFloat("tempOffset", 0);
  mq2CleanV = prefs.getFloat("mq2Clean", 0.3);
  mq2Ready = prefs.isKey("mq2Clean");
  tankEmptyCm = prefs.getFloat("tankEmpty", TANK_EMPTY_CM);
  tankFullCm = prefs.getFloat("tankFull", TANK_FULL_CM);

  Wire.begin(21, 22);
  Wire.setClock(50000);           // slow I2C is less upset by pump noise
  lcd.init();
  lcd.backlight();
  Wire1.begin(18, 23);
  Wire1.setClock(50000);
  pwm.begin();
  pwm.setPWMFreq(1000);
  for (int ch = 0; ch < 15; ch++) { ledNow[ch] = 0; setChannel(ch, 0); }

  // "Fire Guard ready" in the Serial Monitor while it was already running = the ESP32 restarted
  Serial.println("Fire Guard ready");
  printCalibration();
}

// ================= loop =================

void loop() {
  unsigned long now = millis();
  handleSerial();

  // flame sensor: read on every pass
  flameReads++;
  if (digitalRead(FLAME_PIN) == (FLAME_ACTIVE_LOW ? LOW : HIGH)) flameLow++;
  if (relayOn[0] || relayOn[1] || now - lastRelaySwitch < 500) noisyWin = true;

  // DHT22: one read every 2.5 s (the sensor needs at least 2 s between reads)
  if (now - lastDht >= DHT_EVERY_MS) {
    float dhtT = 0, dhtH = 0;
    uint8_t dhtErr = readDHT22(dhtT, dhtH);
    lastDht = millis();                 // count the gap from the end of this read, not the start of the loop
    if (dhtErr == DHT_OK) {
      if (!dhtOk) Serial.printf("DHT22: OK, T=%.1f C H=%.0f %%\n", dhtT, dhtH);
      rawTemp = dhtT;
      humidity = dhtH;
      dhtFails = 0;
      dhtOk = true;
    } else {
      dhtFails++;
      if (dhtFails >= 3) dhtOk = false; // 3 bad reads in a row: stop trusting the old value
      Serial.printf("DHT22: read failed, error %d (%s)\n", dhtErr, dhtErr <= 8 ? DHT_ERRORS[dhtErr] : "?");
    }
  }
  temperature = rawTemp + tempOffset;

  if (now - lastFast < 250) return;     // everything below runs every 0.25 s
  unsigned long dt = now - lastFast;
  lastFast = now;

  // ---- flame: 2 of the last 4 windows (1 s); held 1.5 s because a flame flickers ----
  flamePct = flameReads > 0 ? flameLow * 100 / flameReads : 0;
  bool window = noisyWin ? (flameReads >= 10 && flamePct >= FLAME_PUMP_PCT) : flameLow >= FLAME_MIN_READS;
  flameHist = ((flameHist << 1) | (window ? 1 : 0)) & 15;
  int hits = (flameHist & 1) + ((flameHist >> 1) & 1) + ((flameHist >> 2) & 1) + ((flameHist >> 3) & 1);
  if (hits >= 2) lastFlameSeen = now;
  flame = lastFlameSeen > 0 && now - lastFlameSeen < 1500;
  flameLow = 0; flameReads = 0; noisyWin = false;

  // ---- heat (2 C hysteresis), only while the DHT22 is answering ----
  if (!dhtOk) hot = false;
  else if (temperature >= HOT_C) hot = true;
  else if (temperature < HOT_C - 2) hot = false;

  // ---- gas (not while spraying: the mist upsets the MQ-2) ----
  gasV = readGasVolts();
  if (!mq2Ready && now >= MQ2_WARMUP_MS) {
    mq2CleanV = measureCleanAir();
    mq2Ready = true;
    Serial.printf("MQ-2 warmed up, clean air = %.2f V\n", mq2CleanV);
  } else if (mq2Ready && !sprinkler) {
    float rise = gasV - mq2CleanV;
    if (rise >= GAS_RISE_V) gasHits++; else gasHits = 0;
    if (gasHits >= 3) gas = true;
    if (rise < 0.3) gas = false;
    gasPpm = rise > 0 ? (int)(rise / 3.9 * 1000) : 0;   // rough: 3.9 V above clean air = 1000 ppm
  }

  tankPct = readTankPercent();

  // ---- sprinkler ----
  int cls = fireClass();
  bool fire = flame || hot;
  if (fire) lastFireAt = now;
  bool fireRecent = lastFireAt > 0 && now - lastFireAt < FIRE_GONE_MS;  // spray mist can hide the flame for a moment
  if (tankPct <= SPRAY_STOP_PCT) lowHits++; else lowHits = 0;
  if (sprinkler) {
    float ml = PUMP_ML_PER_S * dt / 1000.0;
    burstDone += ml;
    fireMl += ml;
    if (lowHits >= 4) {
      sprinkler = false;
      Serial.printf("SPRINKLER: OFF, %d mL sprayed for this fire (tank low %d%%)\n", (int)fireMl, tankPct);
    } else if (burstDone >= burstMl && now - sprayStart >= SPRAY_MIN_MS) {
      if (fireRecent) {
        burstMl = SPRAY_ML[cls > 0 ? cls : 1]; burstDone = 0;
        Serial.printf("SPRINKLER: fire still there, %d mL more (%d mL so far)\n", burstMl, (int)fireMl);
      } else {
        sprinkler = false;
        Serial.printf("SPRINKLER: OFF, %d mL sprayed for this fire (fire gone)\n", (int)fireMl);
      }
    }
    if (!sprinkler) sprayEnd = now;
  } else if (fire && tankPct > SPRAY_START_PCT) {
    sprinkler = true; sprayStart = now; burstMl = SPRAY_ML[cls]; burstDone = 0;
    Serial.printf("SPRINKLER: ON, fire class %d -> spraying %d mL (%s)\n", cls, burstMl, flame ? "flame seen" : "heat only");
  }

  // ---- fire record: before / during / after ----
  if (!fire && !inFire && !sprinkler) calmTemp = temperature;
  if (fire && !inFire) {
    inFire = true; tBefore = calmTemp; tPeak = temperature; fireMaxClass = cls; fireMl = 0; fireOutAt = 0; haveReport = false;
    Serial.printf("FIRE: detected (%s). Temperature before the fire: %.1f C\n", flame ? "flame" : "heat", tBefore);
  }
  if (inFire) {
    if (temperature > tPeak) tPeak = temperature;
    if (cls > fireMaxClass) fireMaxClass = cls;
    if (!fire && !sprinkler) {
      inFire = false; fireOutAt = now;
      Serial.printf("FIRE: out. Peak temperature during the fire: %.1f C, water sprayed: %d mL\n", tPeak, (int)fireMl);
    }
  }
  if (fireOutAt > 0 && now - fireOutAt >= AFTER_MS) {
    tAfter = temperature; fireOutAt = 0; haveReport = true;
    Serial.printf("FIRE REPORT: before %.1f C, during (peak) %.1f C, after %.1f C, class %d, water %d mL\n", tBefore, tPeak, tAfter, fireMaxClass, (int)fireMl);
  }

  // ---- refill: 30 % -> 95 %, also during a fire ----
  if (!refill && tankPct <= REFILL_START && now >= refillBlockedUntil) {
    refill = true; refillStart = now; refillBestPct = tankPct; fullHits = 0;
    Serial.printf("REFILL: ON at %d%%\n", tankPct);
  }
  if (refill) {
    if (sprinkler || tankPct >= refillBestPct + 5) { refillBestPct = tankPct; refillStart = now; }  // time-out counts only while stuck
    if (tankPct >= REFILL_STOP) fullHits++; else fullHits = 0;
    if (fullHits >= 4) {                // 1 s of "full", so one splash can't stop it
      refill = false;
      Serial.printf("REFILL: OFF, tank full (%d%%)\n", tankPct);
    } else if (now - refillStart >= REFILL_MAX_MS) {
      refill = false; refillBlockedUntil = now + REFILL_WAIT_MS;
      Serial.printf("REFILL: level stuck at %d%% for 90 s, stopped (no water?). Trying again in 60 s.\n", tankPct);
    }
  }

  // both pumps may run together: the refill keeps the tank up while the sprinkler sprays
  setRelay(0, sprinkler);
  setRelay(1, refill);

  // fire class shown doesn't drop while spraying and while the sensors are wet
  bool settling = sprinkler || (sprayEnd > 0 && now - sprayEnd < SETTLE_MS);
  if (settling) { if (cls > heldClass) heldClass = cls; cls = heldClass; }
  else heldClass = cls;

  // after a relay click (or every 10 s) set the LCD up again and resend the LED colours: pump noise can scramble them
  if ((lastRelaySwitch > lastResync && now - lastRelaySwitch >= 50) || now - lastResync >= 10000) {
    lastResync = now;
    lcd.init();
    lcd.backlight();
    for (int i = 0; i < 4; i++) lcdShown[i] = "";
    for (int ch = 0; ch < 15; ch++) setChannel(ch, ledNow[ch]);
  }

  bool fumeFire = flame || (gas && hot);

  // ---- LEDs ----
  const int* fireColour[6] = {OFF, GREEN, BLUE, YELLOW, ORANGE, RED};
  setRGB(RGB_SPR, sprinkler ? GREEN : BLUE);
  setRGB(RGB_REF, !refill ? OFF : tankPct < 33 ? RED : tankPct < 66 ? BLUE : GREEN);
  setRGB(RGB_TANK, tankPct <= 5 ? RED : tankPct < 35 ? ORANGE : tankPct < 65 ? BLUE : GREEN);
  setRGB(RGB_FIRE, fireColour[cls]);
  setRGB(RGB_FUME, fumeFire ? RED : gas ? ORANGE : GREEN);

  // ---- buzzer: fast for a fire, slow for gas ----
  int period = flame || cls >= 2 ? 250 : gas ? 750 : 0;
  digitalWrite(BUZZER_PIN, period > 0 && now % (2 * period) < period ? HIGH : LOW);

  // ---- LCD ----
  String classNames[] = {"NONE", "LOW", "MODERATE", "HIGH", "VERY HIGH", "EXTREME"};
  String tankName = tankPct <= 5 ? "EMPTY" : tankPct < 35 ? "NEAR EMPTY" : tankPct < 65 ? "HALF" : "FULL";
  int waterMl = tankPct * TANK_FULL_ML / 100;
  String state = fumeFire ? "FIRE" : hot ? "HOT" : !mq2Ready ? "WARMUP" : gas ? "GAS" : "OK";
  lcdLine(0, String("SPR:") + (sprinkler ? "ON " : "OFF") + " REF:" + (refill ? "ON " : "OFF") + " F" + String(flamePct > 99 ? 99 : flamePct) + "%");
  lcdLine(1, "TANK:" + String(tankPct) + "% " + tankName);
  if (dhtOk) lcdLine(2, "T:" + String((int)round(temperature)) + "C H:" + String((int)round(humidity)) + "% " + state);
  else lcdLine(2, "T:--C H:--% " + state);   // no DHT22 reading: don't show the made-up 28 C
  if (cls > 0 || sprinkler) {
    lcdLine(3, "FIRE:" + classNames[cls] + (sprinkler ? " " + String(burstMl) + "mL" : ""));
  } else {
    // no fire: every 4 s switch between fire class, water volume and the last fire's temperatures
    int page = (now / 4000) % (haveReport || fireOutAt > 0 ? 3 : 2);
    if (page == 0) lcdLine(3, "FIRE:NONE");
    else if (page == 1) lcdLine(3, "WATER:" + String(waterMl) + "/" + String(TANK_FULL_ML) + "mL");
    else lcdLine(3, "T:" + String((int)round(tBefore)) + ">" + String((int)round(tPeak)) + ">" + (haveReport ? String((int)round(tAfter)) : String("..")) + "C " + String((int)fireMl) + "mL");
  }

  if (now - lastLog >= 2000) {
    lastLog = now;
    if (!dhtOk) Serial.print("(no DHT22) ");
    Serial.printf("T=%.1fC H=%.0f%% gas=%dppm tank=%d%% water=%dmL dist=%.1fcm flame=%d spr=%d ref=%d\n",
                  temperature, humidity, gasPpm, tankPct, waterMl, lastDistCm, flame, sprinkler, relayOn[1]);
  }
}
`;
}

export const DEFAULT_SKETCH = buildSketch();

// Fingerprints of every earlier default sketch (all build options). A saved copy that matches one was never
// edited, so on load it is upgraded to the current default firmware.
const OLD_DEFAULTS = new Set(['9539831e', '57865066', '0e126950', '64ef85f5', '2b183941', '3fcba65d', '89ee4aeb', 'b56b166f', '82efd895', '5259a80c', '7669663a', '4318b447', '42ffbfc5', '2b267f86', '7910d3a0', '47e49521', 'b1f5211f', 'c4c80a1e', '068004bc', 'a11ec1a5', '2d754991', '92b2b3ce', '31c8b4a0', 'bdbdccab', '4f52e6d6', '9900cd5f', 'db73913c', '2b3bea5b', 'aa5a1419', '40538b0a', 'd704fd14', '600e944d', 'e9c2de35', 'b0f63703', '5377a51f', '399dddfd', 'b1564a9e', '95ae9ee7', 'abd3e805', '232741fc', 'bebf4fc0', 'a3a71654', '8c115c3e']);
export const sketchHash = s => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; } return x.toString(16).padStart(8, '0'); };
export const isOldDefault = code => OLD_DEFAULTS.has(sketchHash(code));
