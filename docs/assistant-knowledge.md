# What the Ask helper knows

This file teaches the **? Ask** helper about the project. For every question it reads the sections that match
(by title, `{part id}` and keywords), along with the parts list, the build guide and the app's pages.

To teach it more, edit this file. Keep this layout:

- one `## Title {partId}` heading per topic. The `{partId}` is optional and links the section to a 3D part
  (ids: esp rail dht mq2 div flame us div2 relay lcd pcas rgb buzz psu pumpS pumpR);
- an optional `Keywords:` line with other words people might use;
- plain sentences below it, short and factual (under ~1,500 characters per section).

Commit and push: the live site picks it up on the next deploy.

## The project in one paragraph
Keywords: overview project what is this about fire guard purpose goal how it works system workshop
Fire Guard is a school workshop project: a small model house with an automatic fire sprinkler. An ESP32 reads a DHT22
(temperature and humidity), an MQ-2 (gas and smoke), an IR flame sensor and an HC-SR04 (water level in the tank). When it
sees a fire it switches the sprinkler pump through a 2-channel relay and sprays a set amount of water for the fire class.
When the tank drops to 30 % the refill pump fills it back to 95 % from a water source. A 20x4 I2C LCD shows the pump
states, water level (% and mL), temperature and fire class. Five RGB LEDs, driven by a PCA9685 servo shield, show the
sprinkler, refill, tank, fire class and fume states. An active buzzer beeps on fire. The pumps run from a separate
4xAAA (6 V) battery pack.

## How the sketch decides there is a fire
Keywords: logic code sketch detect detection fire class threshold heat flame decide algorithm hot
A FIRE needs a flame or heat. FLAME: the flame sensor's DO goes LOW. With the pumps off, a short LOW blink counts (a
lighter makes it blink) in at least 2 of the last four 0.25 s windows. With a pump running, pump noise gives short
LOW spikes, so a window must be LOW at least 30 % of the time. HEAT: the DHT22 reads 38 °C or more, so a hot room
(33-35 °C) is not a fire. The refill pump also runs during a fire, so the tank is topped up while the sprinkler sprays. The LCD shows "FIRE" for a flame and "HOT" for heat only.
Fire classes by temperature: LOW below 45 °C (green), MODERATE from 45 °C (blue), HIGH from 55 °C (yellow), VERY HIGH
from 65 °C (orange), EXTREME from 75 °C (red). Water sprayed per class: 30, 60, 90, 120, 150 mL. While the fire is
still there the next volume follows straight away, so the pump keeps running until it is out. Wet sensors get 5 s
to settle after spraying, and the "after" temperature is taken 30 s after the spraying ends.

## ESP32 DevKit (38-pin) {esp}
Keywords: esp32 microcontroller brain board devkit gpio pins upload usb arduino ide power
The brain of the build. Logic is 3.3 V: no pin may get more than 3.3 V, which is why the MQ-2 and HC-SR04 signals go
through dividers. Pins used: GPIO4 DHT22, GPIO34 MQ-2 (through the divider), GPIO27 flame DO, GPIO25 HC-SR04 TRIG,
GPIO35 HC-SR04 ECHO (through the echo divider), GPIO16 relay IN1 (sprinkler), GPIO17 relay IN2 (refill), GPIO19
buzzer, GPIO21/22 LCD SDA/SCL, GPIO18/23 servo shield SDA/SCL (second I2C bus, Wire1). Its 3V3, 5V and GND pins
feed the breadboard rails. It is powered and programmed over USB (board "ESP32 Dev Module" in the Arduino IDE;
libraries: LiquidCrystal I2C, Adafruit PWM Servo Driver; the DHT22 is read without a library). A 38-pin DevKit is too wide for one
breadboard, so in the control box it straddles the gap between two breadboards.

## Breadboard and power rails {rail}
Keywords: breadboard rails rail 3v3 5v gnd ground common ground strip rows 6v power distribution
Rails: ESP32 3V3 to the 3V3 rail, ESP32 5V to the 5V rail, ESP32 GND to the GND rail. Every hole in a rail strip is
connected. The pump battery has its own 6V+ and 6V- rows, kept off the ESP32's 5V. One wire joins 6V- to GND so the
relay, pumps and ESP32 share a common ground. What goes on 3V3: DHT22, flame sensor. What goes on 5V: MQ-2, HC-SR04,
relay, LCD, servo shield. Never put the 6 V battery on the 3V3 or 5V rail.

## DHT22 temperature and humidity sensor {dht}
Keywords: dht22 dht temperature humidity temp sensor thermometer room heat calibrate offset
Measures air temperature and humidity; the sketch uses it for heat detection, fire classes and the before/peak/after
fire temperatures on the LCD. Wiring: VCC to 3V3, GND to GND, DAT to GPIO4. Power it from 3V3 so DATA stays at a safe
3.3 V; the module already has its pull-up resistor. Check the labels printed on your module: some use the order
+ OUT -. It is factory calibrated (about ±0.5 °C). Only calibrate if a trusted thermometer disagrees by more than
about 1 °C: put both side by side for 10 minutes, then type "temp 29.5" (the thermometer's reading) in the Serial
Monitor at 115200 baud, line ending Newline; "reset" removes the offset. Mount it under a drip shield so the
sprinkler cannot wet it. The sketches read it themselves with readDHT22() (no library: the DHT libraries kept
crashing or got no answer on the real build): a 2 ms LOW start pulse, then the 40 bits are timed with micros(); the
pin uses INPUT_PULLUP. "DHT22: read failed, error 4" means no answer at all (loose DAT wire, wrong pin order, no
power); error 6 (bad checksum) or 7 now and then is pump noise and the next read 2.5 s later is fine. After 3 failed
reads in a row the LCD shows T:--C and heat stops counting as a fire until the DHT22 answers again. Cutting power for 10 s un-sticks a DHT22 that locked up after a
power dip. hardware-tests/dht_check shows the exact error.

## MQ-2 gas and smoke sensor {mq2}
Keywords: mq2 mq-2 gas smoke fumes fume sensor lpg analog ao heater warm up ppm
Its analog output (AO) rises with gas or smoke. Wiring: VCC to 5V (its heater needs 5 V), GND to GND, AO to the
10k/20k divider IN, divider OUT to GPIO34, divider GND to GND. The divider is required: AO can go near 5 V, more
than the ESP32's 3.6 V limit. It needs to warm up: the sketch ignores gas for the first 30 s (LCD shows WARMUP) and
then takes the air as clean. Better: let it warm up a few minutes in clean air and type "clean" in the Serial
Monitor to save that as 0 ppm. GAS = 0.5 V above clean air (about 130 ppm), clear again below 0.3 V. The fume LED
shows green normal, orange gas, red fire. It gets warm in use; that is normal. Never cover its mesh.

## 10k + 20k voltage divider for the MQ-2 {div}
Keywords: divider voltage divider 10k 20k resistor mq2 analog scale 3.3v protect
OUT = IN x 20k / (10k + 20k) = 2/3 of IN, so the MQ-2's up to 5 V becomes at most about 3.3 V for GPIO34.
IN comes from the MQ-2 AO, OUT goes to GPIO34, the bottom of the 20k goes to GND. Without it the ESP32's ADC pin can
be damaged. If 20k is not available, two 10k in series make 20k.

## IR flame sensor {flame}
Keywords: flame ir infrared fire sensor do digital knob potentiometer sensitivity lighter
A comparator module: DO goes LOW when it sees a flame (its DO LED lights at the same time). Wiring: VCC to 3V3 (so DO
never exceeds 3.3 V), GND to GND, DO to GPIO27. GPIO27 uses the ESP32's pull-up, so a loose DO wire reads "no flame".
The blue knob sets sensitivity. The LCD's top right "F..%" shows how much of the last second it said "flame": it
should be 0 % with no fire. If not, turn the knob down or shade it from sunlight and lamps. A few modules work the
other way round (HIGH = flame): then set FLAME_ACTIVE_LOW = false in the sketch. In the house it looks in through a
window from outside so the sprinkler cannot wet it.

## HC-SR04 ultrasonic tank level sensor {us}
Keywords: hc-sr04 hcsr04 ultrasonic sonar distance level tank water level echo trig sensor calibrate empty full
Sits above the tank looking down at the water. Wiring: VCC to 5V (it needs 5 V), GND to GND, TRIG to GPIO25, ECHO to
the echo divider IN, divider OUT to GPIO35. ECHO is a 5 V pulse, so it must go through the divider. Distance = echo
time in µs x 0.0343 / 2 cm. In this build: 10.7 cm to the water = 0 % (water just covers the pump), 4.2 cm = 100 %
(6.5 cm higher), about 310 mL usable. Leave at least 2 cm between the sensor and the full line (it cannot measure
closer). Calibrate in the Serial Monitor: "empty" with the tank empty, "full" at your full mark, "dist" to print the
distance now. Odd readings: check the echo divider, keep the sensor level, away from the tank walls and spray.

## Echo divider: three 1 kΩ resistors {div2}
Keywords: echo divider 1k resistors three 2k level shift 5v to 3.3v gpio35
ECHO -> 1k -> OUT, then OUT -> 1k -> 1k -> GND (the two in series act as 2 kΩ). OUT = 2/3 of IN, so the 5 V ECHO pulse
becomes 3.3 V for GPIO35. "In series" means end to end: one resistor's leg shares a breadboard row with the next
one's leg and nothing else goes in that row. Colour bands for 1 kΩ: brown-black-red-gold.

## 2-channel relay module {relay}
Keywords: relay relays module switch coil click jd-vcc jumper in1 in2 com no nc active low pumps
Switches the two pumps from the 6 V battery. Inputs are active-LOW: the ESP32 writes LOW to IN to switch it on. Wiring:
jumper cap on JD-VCC to VCC, VCC to 5V, GND to GND, IN1 to GPIO16 (sprinkler pump), IN2 to GPIO17 (refill pump).
Pump side: battery 6V+ to COM1 and COM2, NO1 to the sprinkler pump red lead, NO2 to the refill pump red lead.
Without the JD-VCC jumper (or 5 V on JD-VCC) the LEDs light but the relays never click. A pump that runs as soon as
the battery is connected usually means it is on NC instead of NO, or the IN pin is floating/LOW: the sketch releases
the pin (INPUT) for OFF so the board's own pull-up keeps it off. After a relay click the sketch waits 0.5 s for the
noise to die down before trusting the flame sensor.

## 20x4 I2C LCD {lcd}
Keywords: lcd display screen 20x4 i2c backpack contrast address 0x27 0x3f text blank boxes
Shows sprinkler and refill pump states, water level (% and mL), temperature, fire class, WARMUP, and the temperature
before > during (peak) > after the last fire. Wiring: VCC to 5V (needs 5 V for full contrast), GND to GND, SDA to
GPIO21, SCL to GPIO22. I2C address 0x27 on most backpacks (0x3F on some). A row of white boxes or a blank screen:
turn the blue contrast screw on the back; if still blank, check SDA/SCL are not swapped and try address 0x3F. In the
control box it is mounted under the lid, the screen showing through a cut-out.

## PCA9685 servo shield (drives the RGB LEDs) {pcas}
Keywords: pca9685 pca servo shield pwm driver i2c 0x40 wire1 channels led driver
A 16-channel PWM chip on an Arduino Uno-size shield. It does not plug onto the ESP32; it is wired: 5V and GND from the
rails, SDA to GPIO18, SCL to GPIO23 (its own I2C bus, Wire1, so the LCD keeps GPIO21/22). Address 0x40, library
Adafruit_PWMServoDriver. Channels 0-14 drive the R, G and B of the five RGB LEDs (0/1/2 = LED 0 R/G/B, and so on). Only
each channel's PWM signal pin is used; it already has a 220 Ω resistor. VCC-select jumper on 5V so green and blue are
bright. Leave the green V+ screw terminal (servo power) empty.

## RGB LED panel (5 status LEDs) {rgb}
Keywords: rgb led leds lights indicators colours colors status panel meaning green blue red orange yellow
Five common-cathode RGB LEDs; the longest leg (cathode) goes to GND, R/G/B come from the servo shield channels.
LED 0 sprinkler pump: blue standby, green spraying. LED 1 refill pump: off, or red / blue / green as the tank fills
(up to 1/3, up to 2/3, nearly full). LED 2 tank level: red empty, orange almost empty, blue half, green full.
LED 3 fire class: off, green LOW, blue MODERATE, yellow HIGH, orange VERY HIGH, red EXTREME. LED 4 fume: green
normal, orange gas, red fire. Yellow = red + some green, orange = red + a little green (values tuned on the team's
LEDs). In the control box they sit under the lid, the LED tips through holes.

## Active buzzer {buzz}
Keywords: buzzer beep beeper alarm sound noise active passive loud quiet
A 2-pin active buzzer: long leg (+) to GPIO19, short leg (-) to GND. HIGH = beep. It beeps on fire, and from
MODERATE (45 °C) even without a flame. About 20 mA at 3.3 V, fine straight from the pin, a bit quieter than at 5 V.
Louder: an S8050/2N2222 transistor with a 1 kΩ base resistor, running it from 5 V. A passive buzzer only clicks with
digitalWrite: use tone(BUZZER_PIN, 2400) / noTone(BUZZER_PIN) instead. It sits in the house.

## 4xAAA battery pack (6 V, pump power) {psu}
Keywords: battery batteries aaa cells holder 6v pump power supply pack charge
Four 1.5 V AAA cells in series = 6 V. It powers only the pumps, through the relay. Red (+) to the 6V+ row, black (-)
to the 6V- row; 6V+ to relay COM1 and COM2; 6V- joined to GND (common ground). Never power the pumps from ESP32
pins, and never put 6 V on the 3V3 or 5V rail. A 3xAAA holder (4.5 V) also works; the pumps just run slower. Weak
batteries: pumps slow or stop while the relay still clicks. Keep it reachable in the control box for changing cells.

## Sprinkler pump {pumpS}
Keywords: sprinkler pump spray water nozzle tube motor submersible flow
A small submersible pump at the bottom of the tank. Red (+) to relay NO1, black (-) to 6V-. It runs while relay IN1
(GPIO16) is LOW and sprays the volume for the fire class. Flow in the sketch: 25 mL/s (PUMP_ML_PER_S); measure yours by
running it 10 s into a measuring cup and dividing the mL by 10. Never run it dry: the water must cover it (that level
is 0 % on the tank sensor). If the tank drains with the pump off, the tube is siphoning: keep the nozzle end above
the tank's water line.

## Refill pump {pumpR}
Keywords: refill pump source water fill tank top up
A second submersible pump in the water source. Red (+) to relay NO2, black (-) to 6V-. Starts when the tank is at or
below 30 % and stops at 95 %. If a refill takes more than 90 s there is no water to pump: it stops and waits 60 s
before trying again. Same siphon rule: keep the outlet above the source's water line.

## The control box (component box, enclosure)
Keywords: box control box component box container tupperware lunchbox lunch food plastic enclosure case housing lid holes gland
A clear plastic food container (a Tupperware-style lunch box with a lid is exactly right), about 27 x 20 cm inside and
4-5 cm deep or more. Clear is best: you can see the LEDs and check wiring without opening it. It keeps the sprinkler
water away from the ESP32, relay and battery. Inside: two 830-point breadboards with the ESP32 across the gap, the
relay and battery holder on the left, the servo shield in front. Under the lid: the LCD and the RGB LED board, showing
through holes cut in the lid. The DHT22, MQ-2, flame sensor and buzzer are in the house; their wires leave through one
hole (cable gland) in the back wall. Cut holes with a hot knife or drill and smooth the edges. Budget about
PHP 40-120. The Control box layout in 3D and the Box wiring page show it to scale.

## Tank, house and water model
Keywords: tank container water bottle house model source reservoir tube siphon
The tank holds about 310 mL of usable water, with the sprinkler pump at the bottom and the HC-SR04 above it. Use a
clear container so you can see the level. The water source is a separate container with the refill pump in it. Keep
every tube outlet above the water line of the container it comes from, or it siphons with the pump off. The house
holds the DHT22 and MQ-2 under drip shields, and the flame sensor looks in through a window from outside.

## Serial Monitor commands (calibration)
Keywords: serial monitor commands calibrate calibration baud clean temp empty full dist cal reset
Open the Serial Monitor at 115200 baud, line ending Newline. clean = save the MQ-2 reading in clean air as 0 ppm (after
a few minutes of warm-up). temp 29.5 = correct the DHT22 to a reference thermometer. empty / full = measure the tank
distances. dist = print the distance now. cal = show the saved values. reset = back to the defaults in the code.
Values are saved in the ESP32's flash (Preferences), so they survive a power cycle.

## Troubleshooting checklist
Keywords: not working problem broken fix error troubleshoot help nothing happens wrong
Nothing works: check the ESP32 is powered (USB) and the GND rail is shared, including 6V- to GND. Pump never runs:
JD-VCC jumper, battery charge, NO (not NC) terminals, IN1/IN2 on GPIO16/17. Pump always runs: NC instead of NO, or IN
held LOW. LCD blank: contrast screw, SDA/SCL swap, address 0x27/0x3F, 5 V. Fake fires: flame sensor knob too
sensitive (LCD F..% not 0), sunlight on the sensor, or the MQ-2 still warming up. Wrong water level: echo divider,
sensor not level, recalibrate with empty / full. DHT22 no reading or stuck at 28 °C: loose data wire, wrong pin order or no pull-up. In the app, use
the Tests page for the dry test before adding water, and the Inspect view to see live voltages on every pin.
