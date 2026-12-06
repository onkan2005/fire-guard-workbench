// DHT22 check with the same code as the main sketch: the DHT22 is read directly, no library.
// Upload, open the Serial Monitor at 115200 baud, and read (or paste) what it prints.
const int DHT_PIN = 4;
const char *ERRORS[] = {"OK", "too soon", "RMT driver", "no answer (wires / power)", "no answer to start (wires)",
                        "bad data (noise)", "bad checksum (noise)", "too few bits (noise)", "too many bits (noise)"};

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
  delay(1500);
  pinMode(DHT_PIN, INPUT);       // first without the ESP32's pull-up, to see if the module has its own
  delay(10);
  Serial.printf("\nData pin %d idles %s\n", DHT_PIN,
                digitalRead(DHT_PIN) ? "HIGH: good, the module's pull-up is there" :
                "LOW: no pull-up on the module or a loose DATA wire (the sketch's INPUT_PULLUP may still be enough)");
  pinMode(DHT_PIN, INPUT_PULLUP);
}

void loop() {
  float t = 0, h = 0;
  uint8_t err = readDHT22(t, h);
  if (err == DHT_OK) Serial.printf("OK   T=%.1f C  H=%.0f %%\n", t, h);
  else Serial.printf("FAIL error %d: %s\n", err, err <= 8 ? ERRORS[err] : "?");
  delay(2500);
}
