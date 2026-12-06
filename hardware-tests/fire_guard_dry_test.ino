// Fire Guard: DRY TEST version, for testing everything before the water container is ready.
// Works on its own: no Serial Monitor needed. The Serial Monitor (115200 baud, line ending "Newline")
// only adds extra test commands, listed at the bottom of this comment.
//
// What it does:
//   - Same Team Workshop 2.30 criteria as the main sketch (see the Criteria page), with a pretend tank.
//   - FIRE (a steady flame, or the DHT22 8 C above the room and at least 36 C) runs ONE pump sequence:
//       sprinkler sprays the fire class's water volume (LOW 30 mL ... EXTREME 150 mL, at 25 mL/s; with no
//       water the pump runs at most 3 s) -> pretend tank drops to 30 % -> refill 3 s -> pretend tank 96 %.
//   - LCD: pump states, tank % and mL (310 mL tank), temperature, fire class + volume, and after a fire
//     the temperature before > during (peak) > after. The Serial Monitor prints the same FIRE REPORT.
//     The sequence runs once per fire. It only runs again after the fire has been gone for 5 s,
//     so a DHT22 that is still warm from the flame can't start the pumps over and over.
//   - The tank level is pretended (no container yet). Type "real" to use the HC-SR04.
//   - Buzzer: fast beeps for a flame or a hot fire (45 C or more), slow beeps for gas.
//     Fire class LOW (heat only, under 45 C, green fire LED) is only "warm": no beeping.
//   - Why it thinks there is a fire, on the LCD: "FIRE" = flame seen, "HOT" = heat only. Top right "F..%" =
//     how much of the last second the flame sensor said "flame": 0% with no fire. If it is not 0%, turn the
//     flame sensor's blue knob down until its LED is off, and keep sunlight, lamps and the red LEDs away.
//     At power-on the LCD warns if the flame sensor already says "flame".
//   - MQ-2: warms up for 30 s after power-on (LCD shows WARMUP, no gas alarm). Then the air at that
//     moment becomes "clean" by itself. GAS = the MQ-2 voltage rises 0.5 V above clean air for 0.75 s;
//     it clears again below +0.3 V. The LCD shows the MQ-2 voltage. So switch it on in clean air.
//
// Made to survive pump and relay noise:
//   - Flame: the sensor is read thousands of times a second; a flame counts when its DO goes LOW (even
//     briefly: a lighter makes it blink) in 2 of the last four 0.25 s windows, so a single spike is ignored. While a pump runs
//     (and 0.5 s after every relay click) it is still read, but a window then needs DO LOW 30 % of the time:
//     pump noise is short spikes, a flame keeps DO LOW. So a flame is seen during a refill too.
//     A real flame flickers, so it is held for 1.5 s. GPIO27 has the pull-up on: a loose wire = no flame.
//   - Heat: the room's own temperature is learned slowly, so a hot room (33-35 C) is not a fire.
//   - Gas: 16 readings averaged; the gas reading is held while a pump runs and for 2 s after.
//   - The LED board (PCA9685) is set up again every 10 s and after every relay click: noise can scramble
//     its settings and turn every LED white. The LCD is re-synced the same way.
//   - At start-up the LCD says why the ESP32 (re)started. BROWNOUT = the pumps pulled the 5 V down.
//   - A relay OFF releases the pin instead of driving it to 3.3 V, so 5 V relay boards really switch off.
//
// Serial Monitor commands (optional):
//   tank 60   pretend the tank is 60 % (20 starts a refill, 0 = empty: the sprinkler won't run)
//   real      use the HC-SR04 for the tank level        heat 30   add 30 C to the temperature (heat 0 = off)
//   pump1     sprinkler pump 2 s                        pump2     refill pump 2 s
//   status    print every reading now                   clean     use the air now as clean air for the MQ-2
//   temp 29.5 correct the DHT22 to a thermometer        empty / full / dist   HC-SR04 calibration
//   cal       show the saved values                     reset     back to the defaults in this code
// When the container is ready, go back to the normal sketch.

// Board: ESP32 Dev Module. Libraries: LiquidCrystal I2C, Adafruit PWM Servo Driver (the DHT22 is read without a library).
// LED indicators: 5 RGB LEDs on the PCA9685 servo shield (I2C 0x40, SDA 18 / SCL 23).
// Tank level: HC-SR04 ultrasonic sensor above the tank.
#include <Wire.h>
// DHT22: read by this sketch itself (readDHT22 below), no DHT library, like the main sketch.
#include <LiquidCrystal_I2C.h>
#include <Preferences.h>         // ESP32 flash storage for the calibration
#include <Adafruit_PWMServoDriver.h>
#include <esp_system.h>           // esp_reset_reason(): why the ESP32 (re)started

// ---- pins (match the wiring guide) ----
#define DHT_PIN       4
#define MQ2_PIN       34   // MQ-2 AO through the 10k/20k divider
#define FLAME_PIN     27   // LOW = flame seen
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

// ---- tuning ----
const float FIRE_RISE_C   = 8;      // heat alone is a fire when it is this far above the room ...
const float FIRE_MIN_C    = 36;     // ... and at least this hot
const int FLAME_MIN_READS = 3;      // a 0.25 s window counts as "flame" when DO was LOW in at least 3 readings (a few ms)
const int FLAME_PUMP_PCT  = 30;     // while a pump runs (or just switched): a window needs DO LOW this much of the time
const float LOUD_TEMP_C   = 45;     // fire class MODERATE from here: the buzzer beeps even without a flame
const float GAS_RISE_V    = 0.5;    // GAS when the MQ-2 is this far above clean air ...
const float GAS_CLEAR_V   = 0.3;    // ... and clear again below this
const unsigned long MQ2_WARMUP_MS = 30000;   // a cold MQ-2 reads high: no gas alarm for the first 30 s
const unsigned long SPRAY_MAX_MS  = 3000;    // DRY pumps: the sprinkler runs at most 3 s, whatever the volume
const int TANK_FULL_ML     = 310;            // usable water: from just covering the pump (0 %) to 6.5 cm higher (100 %)
const float PUMP_ML_PER_S  = 25.0;           // sprinkler pump flow
const int SPRAY_ML[6] = {0, 30, 60, 90, 120, 150};  // water volume for each fire class: none, LOW .. EXTREME
const unsigned long AFTER_MS      = 30000;   // "after the fire" temperature: 30 s after the fire is out
const unsigned long REFILL_MS     = 3000;    // longest refill run
const unsigned long REARM_MS      = 5000;    // the fire must be gone this long before the next sequence
const unsigned long FLAME_HOLD_MS = 1500;    // a real flame flickers: hold it this long
const unsigned long QUIET_MS      = 500;     // after a relay click the pump/relay noise needs this long to die down
const int REFILL_START = 30;   // % tank: refill at or below this
const int REFILL_STOP  = 95;   // % tank: refill ends here
// Tank measured with a ruler: sensor tip (mesh face) 14.3 cm above the inside floor, tank 13.3 cm tall.
// 0 % is the water just covering the pump (the pump stays out of the sensor's way), 100 % is 6.5 cm higher.
const float TANK_EMPTY_CM = 10.7; // sensor to the water when it just covers the pump (0 %)
const float TANK_FULL_CM  = 4.2;  // sensor to the water when full: 10.7 - 6.5. Already calibrated, no need to type empty / full
const float AIR_TEMP_C    = 28.0; // room temperature, for the speed of sound (348 m/s at 28 C)

// ---- pump sequence ----
const int SEQ_IDLE = 0;     // waiting for a fire
const int SEQ_SPRAY = 1;    // sprinkler running
const int SEQ_REFILL = 2;   // refill running
const int SEQ_DONE = 3;     // finished: waits until the fire has been gone 5 s
int seq = SEQ_IDLE;
unsigned long seqStart = 0;      // when the current step started
unsigned long fireGoneSince = 0; // when the fire was last seen gone (0 = fire still there)
bool sprinkler = false;
bool refill = false;
bool relayOn[2] = {false, false};
unsigned long lastRelaySwitch = 0;
unsigned long lastPumpOff = 0;

// ---- readings ----
float temperature = 28;
float humidity = 60;
float rawTemp = 28;
float testHeat = 0;              // added to the temperature for testing: heat 30
int dhtFails = 0;                // DHT22 reads in a row with no answer
bool haveTemp = false;           // a DHT22 reading has arrived
float roomTemp = 28;             // the room's own temperature, learned while there is no fire
bool hot = false;                // fire by heat alone (with hysteresis)
bool flame = false;
unsigned long lastFlameSeen = 0;
int flameLow = 0;                // LOW readings of the flame sensor in this 0.25 s window (pumps off)
int flameReads = 0;              // all readings in this window
bool noisyWin = false;           // a pump ran (or a relay clicked) during this window: use the strict rule
int flameHist = 0;               // the last four 0.25 s windows: bit set = the sensor said "flame" in it
int flamePct = 0;                // % of the last second the flame sensor said "flame" (LCD)
int pctLow[4] = {0, 0, 0, 0};
int pctAll[4] = {0, 0, 0, 0};
int pctAt = 0;
int bootPct = 0;                 // flame-sensor check during start-up: % of the time it said "flame"
unsigned long bootWarnUntil = 0; // show the start-up warning on the LCD until then (the code keeps working)
float gasV = 0;                  // MQ-2 output voltage (before the divider)
float gasCleanV = 0;             // MQ-2 voltage in clean air
bool mq2Ready = false;           // warm-up done
bool gas = false;
int gasHits = 0;                 // readings in a row above GAS_RISE_V
int tankPct = 60;
float lastDistCm = -1;
bool fakeTank = true;            // pretend the tank level (no container yet)
float fakeTankF = 60;            // pretended level with decimals
float seqFrom = 60;              // pretended level when the current pump step started
int heldClass = 0;               // highest fire class during a pump sequence
int sprayMl = 0;                 // water volume of the spray running now
unsigned long sprayRunMs = 3000; // how long this spray runs

// ---- fire record: temperature before / during (peak) / after, water used ----
bool inFire = false;
float tBefore = 28;
float tPeak = 28;
float tAfter = 0;
int fireMaxClass = 0;
unsigned long fireOutAt = 0;
bool haveReport = false;

// ---- calibration (saved in flash) ----
Preferences prefs;
float tempOffset = 0;
float tankEmptyCm = TANK_EMPTY_CM;
float tankFullCm = TANK_FULL_CM;

// ---- timing ----
unsigned long lastDht = 0;
unsigned long lastFast = 0;
unsigned long lastDist = 0;
unsigned long lastLog = 0;
unsigned long lastResync = 0;
String lcdShown[4];
int ledNow[15];                  // what each PCA9685 channel shows (0..255), so only changes are sent

LiquidCrystal_I2C lcd(0x27, 20, 4);
Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40, Wire1);  // servo shield on its own I2C bus (Wire1), the LCD keeps 21/22

// ================= outputs =================

// Relays are active-LOW. ON drives the pin LOW; OFF releases it (INPUT) so the relay board's own
// pull-up takes IN to its 5 V (a 3.3 V HIGH often leaves a 5 V relay board ON).
void relayWrite(int pin, bool on) {
  if (on) { pinMode(pin, OUTPUT); digitalWrite(pin, LOW); }
  else pinMode(pin, INPUT);
}

void setRelay(int idx, bool on) {
  if (relayOn[idx] == on) return;
  relayOn[idx] = on;
  relayWrite(idx == 0 ? RELAY_SPR : RELAY_REF, on);
  lastRelaySwitch = millis();
  if (!on) lastPumpOff = millis();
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

// Resend every colour (noise can scramble the LED board: all LEDs white).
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
  float sum = 0;
  for (int i = 0; i < 10; i++) { sum += readGasVolts(); delay(50); }
  return sum / 10;
}

void updateGas(unsigned long now) {
  gasV = readGasVolts();
  if (!mq2Ready) {
    if (now < MQ2_WARMUP_MS) return;
    gasCleanV = measureCleanAir();
    mq2Ready = true;
    Serial.printf("TEST: MQ-2 warmed up, clean air = %.2f V\n", gasCleanV);
    return;
  }
  // a pump pulls the 5 V down and the MQ-2 heater with it: hold the gas state while it runs and 2 s after
  if (relayOn[0] || relayOn[1] || now - lastPumpOff < 2000) return;
  float rise = gasV - gasCleanV;
  if (rise < 0) gasCleanV += rise * 0.1;                 // clean air follows the sensor down (it keeps warming)
  else if (!gas && rise < 0.15) gasCleanV += rise * 0.002;  // and creeps up very slowly with the room
  if (rise >= GAS_RISE_V) gasHits++; else gasHits = 0;
  if (gasHits >= 3) gas = true;                          // 3 readings in a row = 0.75 s
  if (gas && rise < GAS_CLEAR_V) gas = false;
}

int gasPpm() {   // rough ppm for the Serial Monitor: 3.9 V above clean air = about 1000 ppm
  float ppm = (gasV - gasCleanV) / 3.9 * 1000.0;
  return ppm > 0 ? (int)ppm : 0;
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

int realTankPercent() {
  float span = tankEmptyCm - tankFullCm;
  if (lastDistCm < 0 || span < 1) return tankPct;   // no echo / not calibrated: keep the last value
  int pct = (int)((tankEmptyCm - lastDistCm) * 100.0 / span);
  return constrain(pct, 0, 100);
}

float measureCm() {   // average 10 readings for calibration
  float sum = 0;
  int n = 0;
  for (int i = 0; i < 10; i++) {
    float d = readDistanceCm();
    if (d > 0) { sum += d; n++; }
    delay(60);
  }
  return n > 0 ? sum / n : -1;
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

void printCalibration() {
  Serial.printf("Calibration: DHT22 offset %.1f C, MQ-2 clean air %.2f V", tempOffset, gasCleanV);
  Serial.printf(", tank empty %.1f cm, full %.1f cm", tankEmptyCm, tankFullCm);
  Serial.println();
}

void printStatus() {
  Serial.printf("T=%.1fC (room %.1fC%s) H=%.0f%% gas=%.2fV (+%.2f, %dppm)%s tank=%d%%%s dist=%.1fcm flame=%d (%d%%) spr=%d ref=%d\n",
                temperature, roomTemp, hot ? " HOT" : "", humidity, gasV, gasV - gasCleanV, gasPpm(), gas ? " GAS" : "",
                tankPct, fakeTank ? " (pretend)" : "", lastDistCm, flame, flamePct, sprinkler, refill);
}

void handleSerial() {
  if (Serial.available() == 0) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd.startsWith("tank")) {
    fakeTank = true;
    fakeTankF = constrain(cmd.substring(cmd.indexOf(' ') + 1).toInt(), 0, 100);
    tankPct = (int)fakeTankF;
    Serial.printf("TEST: pretending the tank is %d%% full\n", tankPct);
  } else if (cmd.startsWith("real")) {
    fakeTank = false;
    Serial.println("TEST: tank level from the HC-SR04 again");
  } else if (cmd.startsWith("heat")) {
    testHeat = cmd.substring(cmd.indexOf(' ') + 1).toFloat();
    temperature = rawTemp + tempOffset + testHeat;
    Serial.printf("TEST: adding %.0f C, temperature now %.1f C\n", testHeat, temperature);
  } else if (cmd.startsWith("pump1") || cmd.startsWith("pump2")) {
    int idx = cmd.startsWith("pump1") ? 0 : 1;
    Serial.println(idx == 0 ? "TEST: sprinkler pump ON for 2 s" : "TEST: refill pump ON for 2 s");
    setRelay(idx, true);
    delay(2000);
    setRelay(idx, false);
    Serial.println("TEST: pump OFF");
  } else if (cmd.startsWith("status")) {
    printStatus();
  } else if (cmd.startsWith("temp")) {
    int sp = cmd.indexOf(' ');
    float ref = cmd.substring(sp + 1).toFloat();
    if (sp < 0 || ref < -20 || ref > 80) { Serial.println("Type: temp 29.5  (what your reference thermometer reads)"); return; }
    tempOffset = ref - rawTemp;
    temperature = rawTemp + tempOffset + testHeat;
    roomTemp = rawTemp + tempOffset;
    prefs.putFloat("tempOffset", tempOffset);
    Serial.printf("Saved: DHT22 read %.1f C, thermometer %.1f C -> offset %.1f C\n", rawTemp, ref, tempOffset);
  } else if (cmd.startsWith("clean")) {
    gasCleanV = measureCleanAir();
    mq2Ready = true;
    gas = false;
    gasHits = 0;
    Serial.printf("MQ-2 clean air = %.2f V (now 0 ppm)\n", gasCleanV);
  } else if (cmd.startsWith("empty") || cmd.startsWith("full")) {
    bool empty = cmd.startsWith("empty");
    float d = measureCm();
    if (d < 0) { Serial.println("No echo: check the HC-SR04 wiring and that it points straight down at the water."); return; }
    if (empty) { tankEmptyCm = d; prefs.putFloat("tankEmpty", d); }
    else { tankFullCm = d; prefs.putFloat("tankFull", d); }
    Serial.printf("Saved: tank %s = %.1f cm from the sensor\n", empty ? "empty" : "full", d);
  } else if (cmd.startsWith("dist")) {
    Serial.printf("Distance to the water: %.1f cm\n", readDistanceCm());
  } else if (cmd.startsWith("reset")) {
    prefs.clear();
    tempOffset = 0;
    tankEmptyCm = TANK_EMPTY_CM;
    tankFullCm = TANK_FULL_CM;
    Serial.println("Calibration reset to the defaults in the code.");
    printCalibration();
  } else if (cmd.startsWith("cal")) {
    printCalibration();
  } else if (cmd.length() > 0) {
    Serial.println("Commands: tank 60, real, heat 30, pump1, pump2, status, clean, temp 29.5, empty, full, dist, cal, reset");
  }
}

// ================= setup =================

// ---- DHT22, read directly (no library), the same code as the main sketch ----
// The ESP32 pulls the data line LOW for 2 ms ("start"), then lets go. The DHT22 answers LOW 80 us, HIGH 80 us,
// then sends 40 bits: each bit is LOW ~50 us, then HIGH ~27 us for a 0 or ~70 us for a 1. The last byte is a checksum.
// Returns 0 = OK, 3 = no answer, 4 = no answer to start, 6 = bad checksum, 7 = too few bits.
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
  // built-in pull resistor towards "no flame": a loose DO wire reads "no flame" instead of random on/off
  pinMode(FLAME_PIN, FLAME_ACTIVE_LOW ? INPUT_PULLUP : INPUT_PULLDOWN);
  pinMode(TRIG_PIN, OUTPUT);
  digitalWrite(TRIG_PIN, LOW);
  pinMode(ECHO_PIN, INPUT);
  relayWrite(RELAY_SPR, false);   // released = OFF
  relayWrite(RELAY_REF, false);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(DHT_PIN, INPUT_PULLUP); // DHT22 data line: idles HIGH (module pull-up + the ESP32's own)
  digitalWrite(BUZZER_PIN, LOW);
  analogReadResolution(12);

  prefs.begin("fireguard", false);
  tempOffset = prefs.getFloat("tempOffset", 0);
  tankEmptyCm = prefs.getFloat("tankEmpty", TANK_EMPTY_CM);
  tankFullCm = prefs.getFloat("tankFull", TANK_FULL_CM);

  Wire.begin(21, 22);            // LCD on the ESP32's own I2C pins: SDA 21, SCL 22
  Wire.setClock(50000);           // 50 kHz: slower but much less upset by pump noise
  lcd.init();
  lcd.backlight();
  Wire1.begin(18, 23);            // second I2C bus for the servo shield: SDA 18, SCL 23
  Wire1.setClock(50000);
  for (int ch = 0; ch < 15; ch++) ledNow[ch] = 0;
  pwm.begin();                    // set the LED board up once
  pwm.setPWMFreq(1000);           // 1 kHz: no visible flicker
  pcaResync();                    // all LEDs off

  // why did the ESP32 (re)start? A BROWNOUT right when a pump starts means the pumps pull the 5 V down.
  int rr = esp_reset_reason();
  String why = rr == ESP_RST_POWERON ? "power on" : rr == ESP_RST_EXT ? "EN button" : rr == ESP_RST_SW ? "upload/restart" :
               rr == ESP_RST_BROWNOUT ? "BROWNOUT" : rr == ESP_RST_PANIC ? "CRASH" :
               (rr == ESP_RST_INT_WDT || rr == ESP_RST_TASK_WDT || rr == ESP_RST_WDT) ? "WATCHDOG" : "other";
  lcd.setCursor(0, 0);
  lcd.print("Fire Guard DRY TEST");
  lcd.setCursor(0, 1);
  lcd.print("Warming up...");
  lcd.setCursor(0, 2);
  lcd.print("Start: " + why);
  Serial.println("Fire Guard DRY TEST ready");
  Serial.println("TEST: started because of: " + why);
  if (rr == ESP_RST_BROWNOUT) Serial.println("TEST: BROWNOUT = the 5 V dropped too low. Power the ESP32 from a 5 V 2 A charger or power bank, pumps from their own battery.");
  printCalibration();

  // Start-up check of the flame sensor, while the banner shows (1.5 s, pumps off). With no fire it should NOT
  // say "flame". If it does, the LCD says so for 8 s while the sketch already runs normally.
  int bootLow = 0;
  int bootReads = 0;
  unsigned long t0 = millis();
  while (millis() - t0 < 1500) { bootReads++; if (flameSignal()) bootLow++; delay(2); }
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

  // the DHT22 needs 2 s between reads; never read in the 0.5 s after a relay click (pump spike and voltage dip)
  if (now - lastDht >= 2000 && now - lastRelaySwitch >= 500) {
    lastDht = now;
    float dhtT = 0, dhtH = 0;
    if (readDHT22(dhtT, dhtH) == DHT_OK) {
      if (dhtFails >= 3) Serial.println("TEST: DHT22 reading again");
      rawTemp = dhtT; humidity = dhtH; dhtFails = 0;
      if (!haveTemp) { haveTemp = true; roomTemp = dhtT + tempOffset; }
      // learn the room temperature slowly, only while nothing is going on (a fire must not raise it)
      else if (seq == SEQ_IDLE && !inFire && !hot && !flame) roomTemp += (dhtT + tempOffset - roomTemp) * 0.02;
    }
    else {
      dhtFails++;                       // pump noise spoils the odd read: keep the last good value
    }
    if (dhtFails == 3) Serial.println("TEST: DHT22 gives no reading. Check: GND -> GND rail, VCC -> 3V3 rail, DAT -> GPIO4.");
    if (dhtFails > 0 && dhtFails % 15 == 0)
      Serial.println("TEST: DHT22 still no reading after 30 s. Unplug everything for 10 s to restart it. A diode on each pump and a 100 nF capacitor at the DHT22 stop this.");
  }
  temperature = rawTemp + tempOffset + testHeat;

  if (now - lastFast < 250) return;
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

  if (now - lastDist >= 1000) {         // HC-SR04 once a second
    lastDist = now;
    float d = readDistanceCm();
    if (d >= 0) lastDistCm = d;
  }
  tankPct = fakeTank ? (int)(fakeTankF + 0.5) : realTankPercent();

  // ---- pump sequence: one sprinkler + refill run per fire ----
  int cls = fireClass();
  bool fire = cls > 0;
  if (fire) fireGoneSince = 0;
  else if (fireGoneSince == 0) fireGoneSince = now;
  bool fireGone = !fire && now - fireGoneSince >= REARM_MS;

  if (seq == SEQ_IDLE) {
    if (fire && tankPct > 2) {
      seq = SEQ_SPRAY; seqStart = now; seqFrom = fakeTankF;
      sprayMl = SPRAY_ML[cls];
      sprayRunMs = (unsigned long)(sprayMl * 1000.0 / PUMP_ML_PER_S);
      if (sprayRunMs > SPRAY_MAX_MS) sprayRunMs = SPRAY_MAX_MS;   // dry pumps: never more than 3 s
      Serial.printf("SPRINKLER: ON, fire class %d -> spraying %d mL (dry test: pump runs %.1f s)\n", cls, sprayMl, sprayRunMs / 1000.0);
    }
    else if (tankPct <= REFILL_START) { seq = SEQ_REFILL; seqStart = now; seqFrom = fakeTankF; Serial.println("TEST: tank low -> refill ON"); }
  } else if (seq == SEQ_SPRAY) {
    float f = constrain((now - seqStart) / (float)sprayRunMs, 0, 1);
    if (fakeTank && seqFrom > REFILL_START) fakeTankF = seqFrom - (seqFrom - REFILL_START) * f;  // pretend water drains
    if (fakeTank) tankPct = (int)(fakeTankF + 0.5);
    if (now - seqStart >= sprayRunMs || tankPct <= 2) {
      Serial.printf("SPRINKLER: OFF, %d mL sprayed for this fire\n", sprayMl);
      if (tankPct <= REFILL_START) { seq = SEQ_REFILL; seqStart = now; seqFrom = fakeTankF; Serial.println("TEST: refill ON (3 s)"); }
      else seq = SEQ_DONE;
    }
  } else if (seq == SEQ_REFILL) {
    float f = constrain((now - seqStart) / (float)REFILL_MS, 0, 1);
    if (fakeTank) fakeTankF = seqFrom + (REFILL_STOP + 1 - seqFrom) * f;   // pretend water fills
    if (fakeTank) tankPct = (int)(fakeTankF + 0.5);
    if (now - seqStart >= REFILL_MS || tankPct >= REFILL_STOP) { seq = SEQ_DONE; Serial.println("TEST: refill OFF"); }
  } else if (seq == SEQ_DONE) {
    if (fireGone) seq = SEQ_IDLE;       // ready again once the fire has been gone 5 s
  }
  sprinkler = seq == SEQ_SPRAY;
  refill = seq == SEQ_REFILL;
  setRelay(0, sprinkler);
  setRelay(1, refill);
  tankPct = fakeTank ? (int)(fakeTankF + 0.5) : realTankPercent();

  // ---- fire record: before / during (peak) / after ----
  if (fire && !inFire) {
    inFire = true; tBefore = roomTemp; tPeak = temperature; fireMaxClass = cls; fireOutAt = 0; haveReport = false;
    Serial.printf("FIRE: detected (%s). Temperature before the fire: %.1f C\n", flame ? "flame" : "heat", tBefore);
  }
  if (inFire) {
    if (temperature > tPeak) tPeak = temperature;
    if (cls > fireMaxClass) fireMaxClass = cls;
    if (!fire && !sprinkler) {
      inFire = false; fireOutAt = now;
      Serial.printf("FIRE: out. Peak temperature during the fire: %.1f C, water sprayed: %d mL\n", tPeak, sprayMl);
    }
  }
  if (fireOutAt > 0 && now - fireOutAt >= AFTER_MS) {
    tAfter = temperature; fireOutAt = 0; haveReport = true;
    Serial.printf("FIRE REPORT: before %.1f C, during (peak) %.1f C, after %.1f C, class %d, water %d mL\n", tBefore, tPeak, tAfter, fireMaxClass, sprayMl);
  }

  // the fire class shown doesn't drop while the pumps run (wet sensors read low)
  if (seq == SEQ_SPRAY || seq == SEQ_REFILL) { if (cls > heldClass) heldClass = cls; cls = heldClass; }
  else heldClass = cls;

  // ---- after a relay click, or every 10 s: set the LCD up again and resend the LED colours ----
  if ((lastRelaySwitch > lastResync && now - lastRelaySwitch >= 50) || now - lastResync >= 10000) {
    lastResync = now;
    lcdResync();
    pcaResync();
  }

  // ---- LEDs ----
  setRGB(RGB_SPR, sprinkler ? GREEN : BLUE);
  if (!refill) setRGB(RGB_REF, OFF);
  else setRGB(RGB_REF, tankPct < 33 ? RED : tankPct < 66 ? BLUE : GREEN);
  setRGB(RGB_TANK, tankPct <= 5 ? RED : tankPct < 35 ? ORANGE : tankPct < 65 ? BLUE : GREEN);
  if (cls == 0) setRGB(RGB_FIRE, OFF);
  else if (cls == 1) setRGB(RGB_FIRE, GREEN);
  else if (cls == 2) setRGB(RGB_FIRE, BLUE);
  else if (cls == 3) setRGB(RGB_FIRE, YELLOW);
  else if (cls == 4) setRGB(RGB_FIRE, ORANGE);
  else setRGB(RGB_FIRE, RED);
  bool fumeFire = flame || (gas && hot);   // fire = flame, or smoke (gas) with fire heat
  setRGB(RGB_FUME, fumeFire ? RED : gas ? ORANGE : GREEN);

  // ---- buzzer: fast for a flame or a hot fire, slow for gas, quiet for "just warm" ----
  int period = flame || cls >= 2 ? 250 : gas ? 750 : 0;
  digitalWrite(BUZZER_PIN, period > 0 && now % (2 * period) < period ? HIGH : LOW);

  // ---- LCD ----
  String classNames[] = {"NONE", "LOW", "MODERATE", "HIGH", "VERY HIGH", "EXTREME"};
  String tankName = tankPct <= 5 ? "EMPTY" : tankPct < 35 ? "NEAR EMPTY" : tankPct < 65 ? "HALF" : "FULL";
  int fp = flamePct > 99 ? 99 : flamePct;
  lcdLine(0, String("SPR:") + (sprinkler ? "ON " : "OFF") + " REF:" + (refill ? "ON " : "OFF") + " F" + String(fp) + "%");
  lcdLine(1, "TANK:" + String(tankPct) + "% " + tankName + (fakeTank ? "*" : ""));
  String th = dhtFails >= 3 ? String("T:?? DHT22 ERR") : "T:" + String((int)round(temperature)) + "C H:" + String((int)round(humidity)) + "%";
  String state;
  if (fumeFire) state = "FIRE";
  else if (hot) state = "HOT";
  else if (!mq2Ready) state = "WARMUP";
  else state = String(gas ? "GAS " : "OK ") + String(gasV, 1) + "V";
  lcdLine(2, th + " " + state);
  int waterMl = tankPct * TANK_FULL_ML / 100;
  if (now < bootWarnUntil && !sprinkler) {
    lcdLine(3, "FLAME SENSOR ON " + String(bootPct) + "%");   // start-up check: knob down / shade it
  } else if (cls > 0 || sprinkler) {
    lcdLine(3, "FIRE:" + classNames[cls] + (sprinkler ? " " + String(sprayMl) + "mL" : ""));
  } else {
    // no fire: rotate every 4 s between the fire class, the water volume and the last fire's temperatures
    int pages = haveReport || fireOutAt > 0 ? 3 : 2;
    int page = (now / 4000) % pages;
    if (page == 0) lcdLine(3, "FIRE:NONE");
    else if (page == 1) lcdLine(3, "WATER:" + String(waterMl) + "/" + String(TANK_FULL_ML) + "mL");
    else lcdLine(3, "T:" + String((int)round(tBefore)) + ">" + String((int)round(tPeak)) + ">" + (haveReport ? String((int)round(tAfter)) : String("..")) + "C " + String(sprayMl) + "mL");
  }

  if (now - lastLog >= 2000) {
    lastLog = now;
    printStatus();
  }
}
