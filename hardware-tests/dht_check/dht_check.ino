// DHT22 check with the same library as the main sketch (dhtESP32-rmt).
// Upload, open the Serial Monitor at 115200 baud, and read (or paste) what it prints.
#include <dhtESP32-rmt.h>

const int DHT_PIN = 4;
const char *ERRORS[] = {"OK", "too soon", "RMT driver", "no answer (wires / power)", "no answer to start (wires)",
                        "bad data (noise)", "bad checksum (noise)", "too few bits (noise)", "too many bits (noise)"};

void setup() {
  Serial.begin(115200);
  delay(1500);
  // this library uses no internal pull-up, so the data line needs the module's own pull-up resistor
  pinMode(DHT_PIN, INPUT);
  delay(10);
  Serial.printf("\nData pin %d idles %s\n", DHT_PIN,
                digitalRead(DHT_PIN) ? "HIGH: good, the pull-up is there" :
                "LOW: no pull-up or a loose DATA wire. Add a 10k resistor from DATA to 3.3V, or check the wire");
}

void loop() {
  float t = 0, h = 0;
  uint8_t err = read_dht(t, h, DHT_PIN, DHT22);
  if (err == DHT_OK) Serial.printf("OK   T=%.1f C  H=%.0f %%\n", t, h);
  else Serial.printf("FAIL error %d: %s\n", err, err <= 8 ? ERRORS[err] : "?");
  delay(2500);
}
