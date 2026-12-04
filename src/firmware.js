// The Fire Guard main sketch for the team's build: ESP32 + 5 RGB LEDs on the PCA9685 servo shield + HC-SR04.
// It follows the Team Workshop 2.30 criteria (see the Criteria page): sprinkler with a specific water volume per
// fire class, fume sensor (normal / gas / fire), refill pump with tank and refill colours, LCD with pump states,
// water volume and temperature, LED indicators, and temperature before / during / after a fire.
// buildSketch() still takes the old options object so saved projects keep working; the build is fixed.
export function buildSketch() {
  return String.raw`// Fire Guard: ESP32 fire detection, auto-sprinkler and tank refill (MAIN sketch, the tank has water)
// Board: ESP32 Dev Module. Libraries: DHT sensor library, LiquidCrystal I2C, Adafruit PWM Servo Driver.
// LED indicators: 5 RGB LEDs on the PCA9685 servo shield (I2C 0x40, SDA 18 / SCL 23).
// Tank level: HC-SR04 ultrasonic sensor above the tank.
//
// Team Workshop 2.30 criteria, and where each one is in this sketch:
//   Sprinkler pump: ON when fire is detected and sprays a SPECIFIC water volume for the fire class
//     (SPRAY_ML: LOW 30 mL ... EXTREME 150 mL); while the fire is still there the next volume follows straight
//     away, so the pump runs continuously until the fire is out.
//   Fire classes: LOW green, MODERATE blue, HIGH yellow, VERY HIGH orange, EXTREME red (fireClass()).
//   Fume sensor (MQ-2 + flame sensor): normal green, gas orange, fire red.
//   Refill pump: starts at 30 % and fills to 95 %. Tank LED: empty red, almost empty orange, half blue,
//     full green. Refill LED while refilling: up to 1/3 red, up to 2/3 blue, nearly full green.
//   LCD: sprinkler and refill pump states, water level (% and mL), temperature, fire class,
//     and the temperature before > during (peak) > after the last fire.
//   Temperature: real-time DHT22 reading; the before / peak / after values of each fire are printed.
//
// What counts as a FIRE (made so a hot room or a twitchy sensor can't fake one):
//   - FLAME: read all the time, also while a pump runs. Pumps off: DO LOW (even briefly: a lighter makes it
//     blink) in at least 2 of the last four 0.25 s windows. A pump running: pump noise gives short LOW spikes,
//     a flame keeps DO LOW, so a window then needs DO LOW at least 30 % of the time.
//     GPIO27 uses the ESP32's pull-up, so a loose DO wire reads "no flame".
//   - HEAT: the temperature is 8 C above the room's own temperature (learned slowly while there is no
//     fire), and at least 36 C. A hot room (33-35 C) is not a fire.
// The LCD shows why: "FIRE" = flame seen, "HOT" = heat only. Top right "F..%" = how much of the last second
// the flame sensor said "flame" (0% with no fire; if it is not 0%, turn its blue knob down or shade it).
//
// Works without a Serial Monitor. The MQ-2 warms up for 30 s after power-on (LCD shows WARMUP) and then
// takes that air as clean, unless a "clean" value was saved. Switch it on in clean air.
// Serial Monitor (115200 baud, line ending "Newline"): clean, temp 29.5, empty, full, dist, cal, reset.
#include <Wire.h>
#include <DHT.h>
#include <LiquidCrystal_I2C.h>
#include <Preferences.h>         // ESP32 flash storage for the calibration
#include <Adafruit_PWMServoDriver.h>

// ---- pins (match the wiring guide) ----
#define DHT_PIN       4
#define MQ2_PIN       34   // MQ-2 AO through the 10k/20k divider
#define FLAME_PIN     27   // flame sensor DO: LOW = flame seen
#define TRIG_PIN      25   // HC-SR04 TRIG
#define ECHO_PIN      35   // HC-SR04 ECHO through the 1k/2k divider (5 V -> 3.3 V)
#define RELAY_SPR     16   // IN1 -> sprinkler pump
#define RELAY_REF     17   // IN2 -> refill pump
#define BUZZER_PIN    19

// Most flame sensor modules pull DO LOW for a flame (their DO LED lights at the same time). A few do the opposite.
// Check yours with no flame: if the LCD shows "F99%" (or the multimeter reads about 0 V on DO) and a lighter
// makes it drop to F0% (DO about 3.3 V), set this to false.
const bool FLAME_ACTIVE_LOW = true;
bool flameSignal() { return digitalRead(FLAME_PIN) == (FLAME_ACTIVE_LOW ? LOW : HIGH); }

// ---- RGB LEDs: LED n uses PCA9685 channels 3n (red), 3n+1 (green), 3n+2 (blue) ----
#define RGB_SPR   0   // sprinkler pump: blue standby, green spraying
#define RGB_REF   1   // refill pump: off, or red / blue / green as the tank fills
#define RGB_TANK  2   // tank level: red empty, orange almost empty, blue half, green full
#define RGB_FIRE  3   // fire class: off, green, blue, yellow, orange, red
#define RGB_FUME  4   // fume sensor: green normal, orange gas, red fire
// colours as {red, green, blue}, 0..255
const int OFF[3]    = {0, 0, 0};
const int GREEN[3]  = {0, 255, 0};
const int BLUE[3]   = {0, 0, 255};
const int YELLOW[3] = {255, 50, 0};   // red + a little green (tested on the team's LEDs)
const int ORANGE[3] = {255, 15, 0};   // red + a touch of green
const int RED[3]    = {255, 0, 0};

// ---- water ----
// The tank is a Nature Spring 1 L bottle cut at 13.3 cm, about 7.8 cm wide inside. 0 % = the water just covers the pump
// (the pump can't use water below that), 100 % = 6.5 cm more water: about 310 mL usable
// (check it once: from the 0 % level, pour to the full mark from a measuring cup).
const int TANK_FULL_ML     = 310;   // usable water between 0 % (pump covered) and 100 % (6.5 cm higher)
const float PUMP_ML_PER_S  = 25.0;  // sprinkler pump flow: run it 10 s into a measuring cup, divide the mL by 10
// specific water volume sprayed for each fire class: none, LOW, MODERATE, HIGH, VERY HIGH, EXTREME
const int SPRAY_ML[6] = {0, 30, 60, 90, 120, 150};  // a 310 mL tank: EXTREME uses about half of it

// ---- fire detection ----
const float FIRE_RISE_C   = 8;      // heat alone is a fire when it is this far above the room ...
const float FIRE_MIN_C    = 36;     // ... and at least this hot
const float LOUD_TEMP_C   = 45;     // fire class MODERATE from here: the buzzer beeps even without a flame
const int FLAME_MIN_READS = 3;      // a 0.25 s window counts as "flame" when DO was LOW in at least 3 readings (a few ms)
const unsigned long FLAME_HOLD_MS  = 1500;    // a real flame flickers: hold it this long
const int FLAME_PUMP_PCT  = 30;     // while a pump runs (or just switched): a window needs DO LOW this much of the time
const unsigned long QUIET_MS       = 500;     // after a relay click the pump/relay noise needs this long to die down
// ---- gas ----
const float GAS_RISE_V    = 0.5;    // GAS when the MQ-2 is this far above clean air (about 130 ppm) ...
const float GAS_CLEAR_V   = 0.3;    // ... and clear again below this
const unsigned long MQ2_WARMUP_MS  = 30000;   // a cold MQ-2 reads high: no gas alarm for the first 30 s
// ---- tank / pumps ----
const int REFILL_START = 30;        // % tank: refill at or below this
const int REFILL_STOP  = 95;        // % tank: refill ends here
const unsigned long SETTLE_MS      = 5000;    // after spraying, wet sensors get 5 s to settle
const unsigned long AFTER_MS       = 30000;   // "after the fire" temperature: 30 s after the spraying ends
const unsigned long REFILL_MAX_MS  = 90000;   // the level hasn't risen 5 % in this long: no water to pump, stop
const int SPRAY_STOP_PCT  = 10;     // % tank: the sprinkler stops here, so its pump always stays under water ...
const int SPRAY_START_PCT = 15;     // ... and may start again above this (the gap stops relay chatter)
const unsigned long SPRAY_MIN_MS = 3000;      // every spray runs at least this long
const unsigned long FIRE_GONE_MS = 3000;      // spraying stops only when the fire has been gone this long
const unsigned long REFILL_WAIT_MS = 60000;   // ... and wait this long before trying again
// Tank measured with a ruler: sensor tip (mesh face) 14.3 cm above the inside floor, tank 13.3 cm tall.
// 0 % is the water just covering the pump (the pump stays out of the sensor's way), 100 % is 6.5 cm higher.
const float TANK_EMPTY_CM = 10.7; // sensor to the water when it just covers the pump (0 %)
const float TANK_FULL_CM  = 4.2;  // sensor to the water when full: 10.7 - 6.5. Already calibrated, no need to type empty / full
const float AIR_TEMP_C    = 28.0; // room temperature, for the speed of sound (348 m/s at 28 C)

DHT dht(DHT_PIN, DHT22);
LiquidCrystal_I2C lcd(0x27, 20, 4);
Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40, Wire1);  // servo shield on its own I2C bus (Wire1), the LCD keeps 21/22

// ---- temperature ----
float temperature = 28;
float humidity = 60;
float rawTemp = 28;
bool haveTemp = false;           // a DHT22 reading has arrived
float roomTemp = 28;             // the room's own temperature, learned while there is no fire
bool hot = false;                // fire by heat alone (with hysteresis)

// ---- flame ----
bool flame = false;
unsigned long lastFlameSeen = 0;
int flameLow = 0;                // LOW readings in this 0.25 s window
int flameReads = 0;              // all readings in this window
bool noisyWin = false;           // a pump ran (or a relay clicked) during this window: use the strict rule
int flameHist = 0;               // the last four 0.25 s windows: bit set = the sensor said "flame" in it
int flamePct = 0;                // % of the last second the flame sensor said "flame" (shown on the LCD)
int pctLow[4] = {0, 0, 0, 0};    // the last four windows, for flamePct
int pctAll[4] = {0, 0, 0, 0};
int pctAt = 0;
int bootPct = 0;                 // flame-sensor check during start-up: % of the time it said "flame"
unsigned long bootWarnUntil = 0; // show the start-up warning on the LCD until then (the code keeps working)

// ---- gas ----
float gasV = 0;                  // MQ-2 output voltage (before the divider)
bool mq2Ready = false;           // warmed up (or a saved clean-air value)
bool mq2Saved = false;           // clean-air value saved with: clean
bool gas = false;
int gasHits = 0;
int gasPpm = 0;

// ---- tank ----
int tankPct = 0;
float lastDistCm = -1;

// ---- pumps ----
bool sprinkler = false;
bool refill = false;
bool relayOn[2] = {false, false};
unsigned long lastRelaySwitch = 0;
unsigned long sprayEnd = 0;      // when the sprinkler last stopped
int burstMl = 0;                 // volume of the spray running now
float burstDone = 0;             // mL of it sprayed so far
unsigned long refillStart = 0;   // start of the refill, or the last time the level rose 5 %
unsigned long refillBlockedUntil = 0;
int refillBestPct = 0;           // highest level reached in this refill
int fullHits = 0;                // "full" readings in a row
unsigned long sprayStart = 0;    // when the sprinkler last switched on
unsigned long lastFireAt = 0;    // the last time a flame or heat fire was seen
int lowHits = 0;                 // "tank low" readings in a row
int heldClass = 0;               // fire class shown while spraying / settling

// ---- fire record: temperature before / during (peak) / after, water used ----
bool inFire = false;
float tBefore = 28;
float tPeak = 28;
float tAfter = 0;
int fireMaxClass = 0;
float fireMl = 0;                // water sprayed for this fire
unsigned long fireOutAt = 0;     // when the spraying for the last fire ended (0 = none pending)
bool haveReport = false;

// ---- calibration (saved in flash) ----
Preferences prefs;
float tempOffset = 0;
float mq2CleanV = 0.3;           // MQ-2 output in clean air
float tankEmptyCm = TANK_EMPTY_CM;
float tankFullCm = TANK_FULL_CM;

// ---- timing / display ----
unsigned long lastDht = 0;
unsigned long lastFast = 0;
unsigned long lastLog = 0;
unsigned long lastResync = 0;
String lcdShown[4];
int ledNow[15];                  // what each PCA9685 channel shows (0..255), so only changes are sent

// ================= outputs =================

// Relays are active-LOW. ON drives the pin LOW; OFF releases it (INPUT) so the relay board's own pull-up
// takes IN to its 5 V (a 3.3 V HIGH often leaves a 5 V relay board ON).
void relayWrite(int pin, bool on) {
  if (on) { pinMode(pin, OUTPUT); digitalWrite(pin, LOW); }
  else pinMode(pin, INPUT);
}

void setRelay(int idx, bool on) {
  if (relayOn[idx] == on) return;
  relayOn[idx] = on;
  relayWrite(idx == 0 ? RELAY_SPR : RELAY_REF, on);
  lastRelaySwitch = millis();
}

// One PCA9685 channel: 0 = fully off, 255 = fully on, in between = PWM.
void setChannel(int ch, int v) {
  if (v <= 0) pwm.setPWM(ch, 0, 4096);
  else if (v >= 255) pwm.setPWM(ch, 4096, 0);
  else pwm.setPWM(ch, 0, v * 16);
}

void setRGB(int led, const int c[]) {
  for (int k = 0; k < 3; k++) {
    if (ledNow[led * 3 + k] == c[k]) continue;   // unchanged: don't resend
    ledNow[led * 3 + k] = c[k];
    setChannel(led * 3 + k, c[k]);
  }
}

// Resend every colour: pump and relay noise can scramble the LED board (all LEDs white).
// No pwm.begin() here: restarting the board would blink every LED off.
void pcaResync() {
  for (int ch = 0; ch < 15; ch++) setChannel(ch, ledNow[ch]);
}

void lcdLine(int row, String text) {
  if (text.length() > 20) text = text.substring(0, 20);  // longer text would spill onto another row
  while (text.length() < 20) text += " ";
  if (text == lcdShown[row]) return;  // unchanged: don't resend
  lcd.setCursor(0, row);
  lcd.print(text);
  lcdShown[row] = text;
}

void lcdResync() {
  lcd.init();
  lcd.backlight();
  for (int i = 0; i < 4; i++) lcdShown[i] = "";
}

// ================= sensors =================

float readGasVolts() {
  long adcSum = 0;
  for (int i = 0; i < 16; i++) adcSum += analogRead(MQ2_PIN);
  return adcSum / 16.0 * 3.3 / 4095.0 * 1.5;   // x1.5 undoes the 10k/20k divider
}

float measureCleanAir() {
  float vSum = 0;
  for (int i = 0; i < 10; i++) { vSum += readGasVolts(); delay(50); }
  return vSum / 10;
}

void updateGas(unsigned long now) {
  gasV = readGasVolts();
  if (!mq2Ready) {
    if (now < MQ2_WARMUP_MS) return;
    mq2CleanV = measureCleanAir();
    mq2Ready = true;
    Serial.printf("MQ-2 warmed up, clean air = %.2f V\n", mq2CleanV);
    return;
  }
  // spray and steam make the MQ-2 read wrong: hold the gas state while spraying and for 2 s after
  if (sprinkler || (sprayEnd > 0 && now - sprayEnd < 2000)) return;
  float rise = gasV - mq2CleanV;
  if (!mq2Saved && rise < 0) mq2CleanV += rise * 0.1;  // clean air follows the sensor down (it keeps warming)
  if (rise >= GAS_RISE_V) gasHits++; else gasHits = 0;
  if (gasHits >= 3) gas = true;                       // 3 readings in a row = 0.75 s
  if (gas && rise < GAS_CLEAR_V) gas = false;
  float ppm = (gasV - mq2CleanV) / 3.9 * 1000.0;     // rough ppm: 3.9 V above clean air = about 1000 ppm
  gasPpm = ppm > 0 ? (int)ppm : 0;
}

// Distance from the HC-SR04 down to the water, in cm (-1 if no echo came back).
float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);         // a 10 us pulse starts one measurement
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  long echoUs = pulseIn(ECHO_PIN, HIGH, 30000);   // round trip time, 30 ms timeout
  if (echoUs == 0) return -1;
  float cmPerUs = (331.3 + 0.606 * AIR_TEMP_C) / 10000.0;  // speed of sound at room temperature, in cm/us
  return echoUs * cmPerUs / 2;          // there and back
}

// The middle value of n readings (sorts a copy). In a narrow tank some echoes bounce off the bottle wall, the pump's
// tube or its wire and come back too early (= "fuller" than it is); the middle value ignores them as long as most
// readings see the water.
float medianOf(float v[], int n) {
  float s[11];
  for (int i = 0; i < n; i++) s[i] = v[i];
  for (int i = 1; i < n; i++) {
    float x = s[i];
    int j = i - 1;
    while (j >= 0 && s[j] > x) { s[j + 1] = s[j]; j--; }
    s[j + 1] = x;
  }
  int mid = n / 2;
  return s[mid];
}

// Water is high = distance is small. 5 quick readings (about 50 ms), the level is their middle value.
int readTankPercent() {
  float v[5];
  int n = 0;
  for (int i = 0; i < 5; i++) {
    float d = readDistanceCm();
    // no echo, or farther than the floor (an echo that bounced around): skip it
    if (d > 0 && d < tankEmptyCm + 3) { v[n] = d; n++; }
    delay(10);
  }
  if (n == 0) return tankPct;           // no good echo: keep the last reading
  float d = medianOf(v, n);
  lastDistCm = d;
  float span = tankEmptyCm - tankFullCm;
  if (span < 1) return tankPct;         // empty/full not calibrated sensibly
  float pct = (tankEmptyCm - d) * 100.0 / span;
  return constrain((int)pct, 0, 100);
}

// The middle of 9 readings so a stray echo can't spoil the calibration. show = print every reading (for "dist").
float measureCm(bool show) {
  float v[9];
  int n = 0;
  for (int i = 0; i < 9; i++) {
    float d = readDistanceCm();
    if (show) Serial.printf(" %.1f", d);
    if (d > 0) { v[n] = d; n++; }
    delay(30);
  }
  if (show) Serial.println();
  return n > 0 ? medianOf(v, n) : -1;
}

// Heat alone is a fire 8 C above the room (and at least 36 C); it ends 2 C below that again.
float heatLimit() {
  float lim = roomTemp + FIRE_RISE_C;
  return lim < FIRE_MIN_C ? FIRE_MIN_C : lim;
}

// 0 none, 1 low, 2 moderate, 3 high, 4 very high, 5 extreme (classes by temperature once there is a fire)
int fireClass() {
  if (!flame && !hot) return 0;
  if (temperature >= 75) return 5;
  if (temperature >= 65) return 4;
  if (temperature >= 55) return 3;
  if (temperature >= LOUD_TEMP_C) return 2;
  return 1;
}

// ================= Serial Monitor =================
//   clean         MQ-2 in clean air, after a few minutes of warm-up: that reading becomes 0 ppm
//   temp 29.5     what a reference thermometer next to the DHT22 reads: corrects the DHT22
//   empty         with the tank empty: the HC-SR04 measures the distance to the bottom
//   full          with the tank filled to your full mark: measures the distance to the water
//   dist          prints the distance to the water right now
//   cal           shows the saved values         reset   back to the defaults in this code
void printCalibration() {
  Serial.printf("Calibration: DHT22 offset %.1f C, MQ-2 clean air %.2f V", tempOffset, mq2CleanV);
  Serial.printf(", tank empty %.1f cm, full %.1f cm", tankEmptyCm, tankFullCm);
  Serial.println();
}

void handleSerial() {
  if (Serial.available() == 0) return;
  String cmd = Serial.readStringUntil('\n');
  if (cmd.indexOf("temp") >= 0) {
    int sp = cmd.indexOf(' ');
    float ref = cmd.substring(sp + 1).toFloat();
    if (sp < 0 || ref < -20 || ref > 80) { Serial.println("Type: temp 29.5  (what your reference thermometer reads)"); return; }
    tempOffset = ref - rawTemp;
    temperature = rawTemp + tempOffset;
    roomTemp = temperature;
    prefs.putFloat("tempOffset", tempOffset);
    Serial.printf("Saved: DHT22 read %.1f C, thermometer %.1f C -> offset %.1f C\n", rawTemp, ref, tempOffset);
  } else if (cmd.indexOf("clean") >= 0) {
    mq2CleanV = measureCleanAir();
    mq2Ready = true;
    mq2Saved = true;
    gas = false;
    gasHits = 0;
    prefs.putFloat("mq2Clean", mq2CleanV);
    Serial.printf("Saved: MQ-2 clean air = %.2f V (now reads 0 ppm)\n", mq2CleanV);
    if (mq2CleanV > 1.5) Serial.println("That is high for clean air: let it warm up longer, air the room, then type clean again.");
  } else if (cmd.indexOf("empty") >= 0 || cmd.indexOf("full") >= 0) {
    bool empty = cmd.indexOf("empty") >= 0;
    float d = measureCm(false);
    if (d < 0) { Serial.println("No echo: check the HC-SR04 wiring and that it points straight down at the water."); return; }
    if (empty) { tankEmptyCm = d; prefs.putFloat("tankEmpty", d); }
    else { tankFullCm = d; prefs.putFloat("tankFull", d); }
    Serial.printf("Saved: tank %s = %.1f cm from the sensor", empty ? "empty" : "full", d);
    Serial.println();
    if (!empty && d < 3) Serial.println("Warning: closer than 3 cm. The HC-SR04 can't measure under 2 cm; set your full mark lower.");
    if (tankEmptyCm - tankFullCm < 2) Serial.println("Warning: empty and full are less than 2 cm apart. Do empty with the tank empty and full with it full.");
  } else if (cmd.indexOf("dist") >= 0) {
    // 11 raw readings: all about the same = good; a few much shorter = the tube, wire or wall is in the beam
    Serial.print("Readings (cm):");
    float d = measureCm(true);
    Serial.printf("Distance to the water: %.1f cm (middle value)", d);
    Serial.println();
  } else if (cmd.indexOf("reset") >= 0) {
    prefs.clear();
    tempOffset = 0;
    mq2CleanV = 0.3;
    mq2Saved = false;
    tankEmptyCm = TANK_EMPTY_CM;
    tankFullCm = TANK_FULL_CM;
    Serial.println("Calibration reset to the defaults in the code.");
    printCalibration();
  } else if (cmd.indexOf("cal") >= 0) {
    printCalibration();
  } else {
    Serial.println("Commands: clean, temp 29.5, empty, full, dist, cal, reset");
  }
}

// ================= setup =================

void setup() {
  Serial.begin(115200);
  // built-in pull resistor towards "no flame": a loose DO wire reads "no flame" instead of random on/off
  pinMode(FLAME_PIN, FLAME_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);
  pinMode(TRIG_PIN, OUTPUT);
  digitalWrite(TRIG_PIN, LOW);
  pinMode(ECHO_PIN, INPUT);
  relayWrite(RELAY_SPR, false);   // released = OFF
  relayWrite(RELAY_REF, false);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  analogReadResolution(12);

  prefs.begin("fireguard", false);
  tempOffset = prefs.getFloat("tempOffset", 0);
  mq2CleanV = prefs.getFloat("mq2Clean", 0.3);
  mq2Saved = prefs.isKey("mq2Clean");
  mq2Ready = mq2Saved;            // a saved clean-air value needs no automatic one
  tankEmptyCm = prefs.getFloat("tankEmpty", TANK_EMPTY_CM);
  tankFullCm = prefs.getFloat("tankFull", TANK_FULL_CM);

  dht.begin();
  Wire.begin(21, 22);             // LCD on the ESP32's own I2C pins: SDA 21, SCL 22
  Wire.setClock(50000);           // 50 kHz: slower but much less upset by pump noise
  lcd.init();
  lcd.backlight();
  Wire1.begin(18, 23);            // second I2C bus for the servo shield: SDA 18, SCL 23
  Wire1.setClock(50000);
  for (int ch = 0; ch < 15; ch++) ledNow[ch] = 0;
  pwm.begin();                    // set the LED board up once
  pwm.setPWMFreq(1000);           // 1 kHz: no visible flicker
  pcaResync();                    // all LEDs off

  lcd.setCursor(0, 0);
  lcd.print("Fire Guard v3.0");
  lcd.setCursor(0, 1);
  lcd.print("Checking sensors...");
  Serial.println("Fire Guard ready");
  printCalibration();

  // Start-up check of the flame sensor (1 s, pumps off). With no fire it should NOT say "flame". If it does, the
  // LCD says so for 8 s while the sketch already runs normally (a real fire is still handled straight away).
  int bootLow = 0;
  int bootReads = 0;
  unsigned long t0 = millis();
  while (millis() - t0 < 1000) { bootReads++; if (flameSignal()) bootLow++; delay(2); }
  bootPct = bootReads > 0 ? bootLow * 100 / bootReads : 0;
  if (bootPct >= 10) {
    bootWarnUntil = millis() + 8000;
    Serial.printf("CHECK: at start-up the flame sensor says FLAME %d%% of the time. If there is no fire, turn its blue knob down until its LED is off, and keep sunlight, lamps and the red LEDs away from it.\n", bootPct);
  } else {
    Serial.println("CHECK: flame sensor quiet at start-up (good)");
  }
  lcd.clear();
  lastResync = millis();
}

// ================= loop =================

void loop() {
  unsigned long now = millis();
  handleSerial();

  // Flame: read on every pass, also while a pump runs. A running pump (and every relay click) puts short noise
  // spikes on the wires that pull DO LOW for a moment; a real flame keeps it LOW, so noisy windows use a stricter rule.
  bool quiet = !relayOn[0] && !relayOn[1] && now - lastRelaySwitch > QUIET_MS;
  if (!quiet) noisyWin = true;
  flameReads++;
  if (flameSignal()) flameLow++;

  if (now - lastDht >= 2000) {          // the DHT22 needs 2 s between reads
    lastDht = now;
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t)) {                    // pump noise spoils the odd read: keep the last good value
      rawTemp = t;
      if (!haveTemp) { haveTemp = true; roomTemp = t + tempOffset; }
      // learn the room temperature slowly, only while nothing is going on (a fire must not raise it)
      else if (!inFire && !hot && !flame && !sprinkler) roomTemp += (t + tempOffset - roomTemp) * 0.02;
    }
    if (!isnan(h)) humidity = h;
  }
  temperature = rawTemp + tempOffset;

  if (now - lastFast < 250) return;
  unsigned long dt = now - lastFast;
  lastFast = now;

  // ---- flame: the sensor said "flame" in 2 of the last 4 windows (1 s) = a flame ----
  pctLow[pctAt] = flameLow; pctAll[pctAt] = flameReads; pctAt = (pctAt + 1) % 4;
  int sumLow = 0;
  int sumAll = 0;
  for (int i = 0; i < 4; i++) { sumLow += pctLow[i]; sumAll += pctAll[i]; }
  if (sumAll > 0) flamePct = sumLow * 100 / sumAll;
  // pumps off: a few ms of LOW is enough (a lighter blinks the sensor); a pump running: LOW at least 30 % of the time
  bool window = noisyWin ? (flameReads >= 10 && flameLow * 100 >= flameReads * FLAME_PUMP_PCT) : flameLow >= FLAME_MIN_READS;
  flameHist = ((flameHist << 1) | (window ? 1 : 0)) & 15;   // the last 4 windows = the last second
  int hits = (flameHist & 1) + ((flameHist >> 1) & 1) + ((flameHist >> 2) & 1) + ((flameHist >> 3) & 1);
  if (hits >= 2) lastFlameSeen = now;   // a real flame shows again and again: 2 of 4 windows
  flame = lastFlameSeen > 0 && now - lastFlameSeen < FLAME_HOLD_MS;
  flameLow = 0;
  flameReads = 0;
  noisyWin = false;

  // ---- heat: 8 C above the room (at least 36 C), 2 C hysteresis ----
  if (haveTemp) {
    if (!hot && temperature >= heatLimit()) hot = true;
    else if (hot && temperature < heatLimit() - 2) hot = false;
  }

  updateGas(now);
  tankPct = readTankPercent();

  // ---- sprinkler: a specific volume for the fire class; the next volume follows straight away while the fire lasts ----
  int cls = fireClass();
  bool fire = flame || hot;
  if (fire) lastFireAt = now;
  // the spray mist can hide the flame from the sensor for a moment: the fire counts as gone only after FIRE_GONE_MS
  bool fireRecent = lastFireAt > 0 && now - lastFireAt < FIRE_GONE_MS;
  if (tankPct <= SPRAY_STOP_PCT) lowHits++; else lowHits = 0;
  bool tankLow = lowHits >= 4;          // 1 s of low readings, not one stray echo
  if (sprinkler) {
    float ml = PUMP_ML_PER_S * dt / 1000.0;
    burstDone += ml;
    fireMl += ml;
    if (tankLow) { sprinkler = false; Serial.printf("SPRINKLER: OFF, %d mL sprayed for this fire (tank low %d%%: pump kept under water)\n", (int)fireMl, tankPct); }
    else if (burstDone >= burstMl && now - sprayStart >= SPRAY_MIN_MS) {
      if (fireRecent) { burstMl = SPRAY_ML[cls > 0 ? cls : 1]; burstDone = 0; Serial.printf("SPRINKLER: fire still there, %d mL more (%d mL so far)\n", burstMl, (int)fireMl); }
      else { sprinkler = false; Serial.printf("SPRINKLER: OFF, %d mL sprayed for this fire (fire gone for %d s)\n", (int)fireMl, (int)(FIRE_GONE_MS / 1000)); }
    }
    if (!sprinkler) sprayEnd = now;
  } else if (fire && cls > 0 && tankPct > SPRAY_START_PCT) {
    sprinkler = true;
    sprayStart = now;
    burstMl = SPRAY_ML[cls];
    burstDone = 0;
    Serial.printf("SPRINKLER: ON, fire class %d -> spraying %d mL (%s)\n", cls, burstMl, flame ? "flame seen" : "heat only");
  }

  // ---- fire record: before / during / after ----
  if (fire && !inFire) {
    inFire = true; tBefore = roomTemp; tPeak = temperature; fireMaxClass = cls; fireMl = 0; fireOutAt = 0; haveReport = false;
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
  bool settling = sprinkler || (sprayEnd > 0 && now - sprayEnd < SETTLE_MS);

  // ---- refill pump: 30 % -> 95 %, with a safety time-out (the flame is still watched while it runs) ----
  if (!refill && tankPct <= REFILL_START && now >= refillBlockedUntil) {
    refill = true; refillStart = now; refillBestPct = tankPct; fullHits = 0;
    Serial.printf("REFILL: ON at %d%%\n", tankPct);
  }
  if (refill) {
    // the time-out only counts while the level is NOT rising: a slow pump can take as long as it needs
    if (tankPct >= refillBestPct + 5) { refillBestPct = tankPct; refillStart = now; }
    if (tankPct >= REFILL_STOP) fullHits++; else fullHits = 0;
    if (fullHits >= 4) {                // 1 s of "full" readings, so one splash or tube echo can't stop it
      refill = false;
      Serial.printf("REFILL: OFF, tank full (%d%%)\n", tankPct);
    } else if (now - refillStart >= REFILL_MAX_MS) {
      refill = false; refillBlockedUntil = now + REFILL_WAIT_MS;
      Serial.printf("REFILL: level stuck at %d%% for 90 s, stopped (no water, or the sensor sees the tube). Trying again in 60 s.\n", tankPct);
    }
  }

  setRelay(0, sprinkler);
  setRelay(1, refill);

  // the fire class shown doesn't drop while the sensors are wet
  if (settling) { if (cls > heldClass) heldClass = cls; cls = heldClass; }
  else heldClass = cls;

  // ---- after a relay click, or every 10 s: set the LCD up again and resend the LED colours ----
  if ((lastRelaySwitch > lastResync && now - lastRelaySwitch >= 50) || now - lastResync >= 10000) {
    lastResync = now;
    lcdResync();
    pcaResync();
  }

  // ---- fume state: fire = flame, or smoke (gas) with fire heat; gas = MQ-2 alarm ----
  bool fumeFire = flame || (gas && hot);

  // ---- LEDs ----
  setRGB(RGB_SPR, sprinkler ? GREEN : BLUE);
  if (!refill) setRGB(RGB_REF, OFF);
  else setRGB(RGB_REF, tankPct < 33 ? RED : tankPct < 66 ? BLUE : GREEN);
  setRGB(RGB_TANK, tankPct <= 5 ? RED : tankPct < 35 ? ORANGE : tankPct < 80 ? BLUE : GREEN);
  if (cls == 0) setRGB(RGB_FIRE, OFF);
  else if (cls == 1) setRGB(RGB_FIRE, GREEN);
  else if (cls == 2) setRGB(RGB_FIRE, BLUE);
  else if (cls == 3) setRGB(RGB_FIRE, YELLOW);
  else if (cls == 4) setRGB(RGB_FIRE, ORANGE);
  else setRGB(RGB_FIRE, RED);
  setRGB(RGB_FUME, fumeFire ? RED : gas ? ORANGE : GREEN);

  // ---- buzzer: fast for a flame or a hot fire, slow for gas, quiet for "just warm" ----
  int period = flame || cls >= 2 ? 250 : gas ? 750 : 0;
  digitalWrite(BUZZER_PIN, period > 0 && now % (2 * period) < period ? HIGH : LOW);

  // ---- LCD ----
  String classNames[] = {"NONE", "LOW", "MODERATE", "HIGH", "VERY HIGH", "EXTREME"};
  String tankName = tankPct <= 5 ? "EMPTY" : tankPct < 35 ? "NEAR EMPTY" : tankPct < 80 ? "HALF" : "FULL";
  int waterMl = tankPct * TANK_FULL_ML / 100;
  int fp = flamePct > 99 ? 99 : flamePct;
  lcdLine(0, String("SPR:") + (sprinkler ? "ON " : "OFF") + " REF:" + (refill ? "ON " : "OFF") + " F" + String(fp) + "%");
  lcdLine(1, "TANK:" + String(tankPct) + "% " + tankName);
  String state = fumeFire ? "FIRE" : hot ? "HOT" : !mq2Ready ? "WARMUP" : gas ? "GAS" : "OK";
  lcdLine(2, "T:" + String((int)round(temperature)) + "C H:" + String((int)round(humidity)) + "% " + state);
  if (now < bootWarnUntil && !sprinkler) {
    lcdLine(3, "FLAME SENSOR ON " + String(bootPct) + "%");   // start-up check: knob down / shade it
  } else if (cls > 0 || sprinkler) {
    lcdLine(3, "FIRE:" + classNames[cls] + (sprinkler ? " " + String(burstMl) + "mL" : ""));
  } else {
    // no fire: rotate every 4 s between the fire class, the water volume and the last fire's temperatures
    int pages = haveReport || fireOutAt > 0 ? 3 : 2;
    int page = (now / 4000) % pages;
    if (page == 0) lcdLine(3, "FIRE:NONE");
    else if (page == 1) lcdLine(3, "WATER:" + String(waterMl) + "/" + String(TANK_FULL_ML) + "mL");
    else lcdLine(3, "T:" + String((int)round(tBefore)) + ">" + String((int)round(tPeak)) + ">" + (haveReport ? String((int)round(tAfter)) : String("..")) + "C " + String((int)fireMl) + "mL");
  }

  if (now - lastLog >= 2000) {
    lastLog = now;
    Serial.printf("T=%.1fC H=%.0f%% gas=%dppm tank=%d%% water=%dmL dist=%.1fcm flame=%d spr=%d ref=%d room=%.1fC flame%%=%d\n",
                  temperature, humidity, gasPpm, tankPct, waterMl, lastDistCm, flame, sprinkler, refill, roomTemp, flamePct);
  }
}
`;
}

export const DEFAULT_SKETCH = buildSketch();

// Fingerprints of every earlier default sketch (all build options). A saved copy that matches one was never
// edited, so on load it is upgraded to the current default firmware.
const OLD_DEFAULTS = new Set(['57865066', '0e126950', '64ef85f5', '2b183941', '3fcba65d', '89ee4aeb', 'b56b166f', '82efd895', '5259a80c', '7669663a', '4318b447', '42ffbfc5', '2b267f86', '7910d3a0', '47e49521', 'b1f5211f', 'c4c80a1e', '068004bc', 'a11ec1a5', '2d754991', '92b2b3ce', '31c8b4a0', 'bdbdccab', '4f52e6d6', '9900cd5f', 'db73913c', '2b3bea5b', 'aa5a1419', '40538b0a']);
export const sketchHash = s => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; } return x.toString(16).padStart(8, '0'); };
export const isOldDefault = code => OLD_DEFAULTS.has(sketchHash(code));
