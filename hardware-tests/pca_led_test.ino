// PCA9685 servo shield + RGB LED quick test.
// 1. Scans the shield's I2C bus (Wire1: SDA = GPIO18, SCL = GPIO23) and says whether the board answers at 0x40.
// 2. Lights every channel fully, one at a time (ch 0, 1, 2 ... 14), 1 s each, and prints which LED/colour should be on.
// Wiring: LED n red = ch 3n, green = ch 3n+1, blue = ch 3n+2 (the PWM/signal pin of each 3-pin header),
//         every LED's long leg -> GND. Shield 5V + GND from the rails, VCC jumper on 5V.
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>

Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40, Wire1);

void allOff() { for (int ch = 0; ch < 16; ch++) pwm.setPWM(ch, 0, 4096); }  // 4096 in "off" = fully off

void setup() {
  Serial.begin(115200);
  delay(500);
  Wire1.begin(18, 23);
  Wire1.setClock(50000);

  Serial.println("\nScanning I2C on SDA 18 / SCL 23 ...");
  int found = 0;
  for (byte a = 1; a < 127; a++) {
    Wire1.beginTransmission(a);
    if (Wire1.endTransmission() == 0) { Serial.printf("  found device at 0x%02X\n", a); found++; }
  }
  if (found == 0) {
    Serial.println("  NOTHING found. Check: shield SDA -> GPIO18, SCL -> GPIO23, shield GND -> ESP32 GND, shield 5V powered.");
    Serial.println("  (Swapped SDA/SCL is the most common mistake.)");
  }

  pwm.begin();
  pwm.setPWMFreq(1000);
  allOff();
}

void loop() {
  const char *col[] = { "RED", "GREEN", "BLUE" };
  for (int ch = 0; ch < 15; ch++) {
    allOff();
    pwm.setPWM(ch, 4096, 0);  // 4096 in "on" = fully on
    Serial.printf("ch %2d ON -> LED %d %s\n", ch, ch / 3, col[ch % 3]);
    delay(1000);
  }
}
