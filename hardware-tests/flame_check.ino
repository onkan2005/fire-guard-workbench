// Flame sensor check: does the flame sensor's DO signal reach the ESP32? No Serial Monitor needed.
// Upload, then hold a lighter about 10-20 cm in front of the flame sensor and watch the LCD:
//   Line 1  GPIO27: the level on GPIO27 right now (HIGH = no flame, LOW = flame for most modules)
//   Line 2  how much of the last second GPIO27 was LOW (should jump up with the lighter)
//   Line 3  "FLAME!" + a beep when GPIO27 sees the flame
//   Line 4  if DO is plugged into ANOTHER pin by mistake, that pin shows here when it changes
// Results:
//   Sensor LED on, GPIO27 stays HIGH / 0%   -> the DO wire does not reach GPIO27 (loose, wrong pin, or on AO)
//   Line 4 shows "DO on GPIOxx?"            -> the wire is on that pin: move it to GPIO27 (D27 / IO27)
//   GPIO27 LOW with NO flame, HIGH with it   -> your module works backwards: set FLAME_ACTIVE_LOW = false
//   GPIO27 goes LOW and it beeps            -> wiring is fine; upload the main sketch again
// Wiring (same as always): flame VCC -> 3V3 rail, GND -> GND rail, DO -> GPIO27. LCD SDA 21, SCL 22. Buzzer + -> GPIO19.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

#define FLAME_PIN  27
#define BUZZER_PIN 19
LiquidCrystal_I2C lcd(0x27, 20, 4);

// other free pins the DO wire might be on by mistake (pins used by the build's outputs are left alone)
const int OTHER[5] = {13, 14, 26, 32, 33};
int otherStart[5];               // their level at start-up (with no flame)

void setup() {
  Serial.begin(115200);
  pinMode(FLAME_PIN, INPUT_PULLUP);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  pinMode(16, INPUT);            // relays released = OFF (no pump runs during this check)
  pinMode(17, INPUT);
  for (int i = 0; i < 5; i++) { pinMode(OTHER[i], INPUT_PULLUP); }
  Wire.begin(21, 22);
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("FLAME CHECK");
  lcd.setCursor(0, 1);
  lcd.print("no flame for 2 s...");
  delay(2000);                   // start-up reference: no flame near the sensor now
  for (int i = 0; i < 5; i++) otherStart[i] = digitalRead(OTHER[i]);
  lcd.clear();
}

void line(int row, String text) {
  while (text.length() < 20) text += " ";
  lcd.setCursor(0, row);
  lcd.print(text.substring(0, 20));
}

void loop() {
  // measure for 1 s: how much of the time is GPIO27 LOW?
  int lowCount = 0;
  int reads = 0;
  int otherChanged = -1;
  unsigned long t0 = millis();
  while (millis() - t0 < 1000) {
    reads++;
    if (digitalRead(FLAME_PIN) == LOW) lowCount++;
    for (int i = 0; i < 5; i++) if (digitalRead(OTHER[i]) != otherStart[i]) otherChanged = OTHER[i];
    delay(1);
  }
  int pct = reads > 0 ? lowCount * 100 / reads : 0;
  bool now = digitalRead(FLAME_PIN) == LOW;
  bool seen = pct >= 2;

  line(0, String("GPIO27: ") + (now ? "LOW  (flame)" : "HIGH (none)"));
  line(1, "LOW " + String(pct) + "% of last 1 s");
  line(2, seen ? "FLAME! signal OK" : "no flame signal");
  line(3, otherChanged >= 0 ? "DO on GPIO" + String(otherChanged) + "? move" : "other pins: quiet");
  Serial.printf("GPIO27=%s low=%d%% %s\n", now ? "LOW" : "HIGH", pct, otherChanged >= 0 ? "(another pin changed)" : "");

  if (seen) { digitalWrite(BUZZER_PIN, HIGH); delay(120); digitalWrite(BUZZER_PIN, LOW); }
}
