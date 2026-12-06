# Fire Guard Workbench

**Live demo: https://fire-guard-workbench.vercel.app**

A 3D build-and-code simulator for the ESP32 Fire Guard project (fire detection, auto-sprinkler and tank refill).
You wire the real parts together on a 3D bench, write the real Arduino C++ sketch, press **Upload & run**,
and watch the house, tank and pumps react.

No build step and no internet needed: plain ES modules, with Three.js r160 vendored in `vendor/`.

## Run it

```bash
cd ~/LaravelProjects/arduino-workshop
./serve.sh            # no-cache server, so a normal reload always gets the latest code
```

Open <http://localhost:5173>. Any static server works, including `php -S localhost:5173`.
To use it in a Laravel app, copy this folder into `public/workbench` and open `/workbench/`.

## What you can do

- **Assemble.** All parts start on the bench: ESP32 DevKit, power rails, DHT22, MQ-2 with its 10k/20k divider,
  IR flame sensor, an HC-SR04 ultrasonic tank-level sensor above the tank (ECHO through a divider of three 1 kΩ resistors: 1k on top, 1k + 1k in series below), 2-channel relay, 20×4 I2C LCD (SDA → GPIO21, SCL → GPIO22, straight to the ESP32), 5 RGB LEDs
  (one per indicator) driven by a PCA9685 servo shield on its own I2C bus (SDA → GPIO18, SCL → GPIO23), buzzer, a 4×AAA battery holder (6 V) for the pumps,
  and the two pumps' own red/black leads. Drag a board to move it, and press **R** (or *Rotate 90°*) to turn it.
- **Wire.** Click a pin, then another pin, to add a jumper. Click a wire to recolor or delete it (**Del**).
  Hover any pin to see what it is, what it connects to, and its live voltage.
  The **Build guide** checks each step electrically, so any hole on the right rail counts. *Wire this step* and
  *Wire everything* do it for you.
- **Check.** The **Checks** tab is a live electrical rules check: shorts, 5 V into a GPIO, MQ-2 without the divider,
  outputs on input-only pins (34–39), ADC2 and boot-strapping pins, missing grounds, pumps powered from the ESP32,
  swapped SDA/SCL, and more.
- **Code.** The editor holds a real Arduino sketch (`fire_guard.ino`). It is translated to JavaScript and runs
  against the simulated pins, so wiring mistakes show up exactly as on real hardware: a DHT that returns `NaN`,
  an LCD that never lights, a relay that won't click. Use **Download .ino** to flash the same sketch to your board.
- **Simulate.** Ignite a fire, set its strength, leak gas, or drain the tank. The sensors see it, the sketch decides,
  the relay switches the pumps, water flows, the sprinkler puts the fire out and the tank refills.
  Turn on **Sound** for the buzzer and relay clicks.

Your wires, board positions and code are saved in the browser (localStorage).

## Control box (the team's real box)

**Control box** (top bar, next to Bench layout / Assembled) shows the real control box in 3D with the same pins and wires:
two 830-point breadboards with the ESP32 straddling the gap (a 38-pin DevKit is too wide for one breadboard), BB-A top rails
3V3/GND, BB-B bottom rails 5V/GND, the dividers as bare resistors in BB-A, relay and battery on the left, the servo shield in
front, and the LCD and 5 RGB LEDs mounted in the (see-through) lid. DHT22, MQ-2, flame sensor and buzzer sit in the house.
The **Box wiring** page is the matching rewire checklist: every wire end names its real hole, and **3D** shows that wire.

## The build

The workbench shows the team's one build. There are no options to switch any more:

| Part | What the build uses |
|---|---|
| LED indicators | 5 common-cathode **RGB LEDs** (sprinkler, refill, tank, fire class, fume) on a **PCA9685 servo shield** (Uno size, same chip and code as the breakout), real orange/yellow by mixing |
| I2C | **LCD** straight to the ESP32's own I2C pins: SDA → **GPIO21**, SCL → **GPIO22** (`Wire`). **Servo shield** on the ESP32's second I2C bus: SDA → **GPIO18**, SCL → **GPIO23** (`Wire1`). No breadboard rows in between |
| Tank level | **HC-SR04** ultrasonic above the tank (TRIG 25, ECHO 35 through a 1k / 1k+1k divider) |

**One jumper per pin.** The LCD and the servo shield each have their own pair of ESP32 pins, so no pin needs two jumpers.
Only the pump battery shares a signal: its red and black leads go to the breadboard's **6V+** and **6V−** rows, which feed both
relay COM terminals and take both pump black leads (one wire joins 6V− to the GND rail). The Checks tab warns about any pin with two jumpers.

## Shopping checklist & safety

The **Shopping & photos** page (top bar) has a tickable shopping checklist for the chosen build (modules, resistors,
capacitors, diodes, wires, consumables, tools) with PHP estimates, plus **Real build: safety & gotchas** and
**Which chips can I use?** notes. Each item takes a reference photo: drop a picture on its card, click to pick one,
or hover and paste (Ctrl+V). Click a photo to zoom. Photos stay in this browser (IndexedDB); **Save with photos**
exports one HTML file with every photo, tick and note.
Print and CSV export are there too.

The side panels hide with the **‹ ›** buttons on the edges of the 3D view (or the **[** and **]** keys).

## Calibration

The **Calibration** page (top bar) lists every component in your build that needs calibrating or adjusting.

- **Automatic** (the firmware calibrates itself from a Serial Monitor command, 115200 baud, line ending Newline, and saves it in the ESP32's flash with the Preferences library, so it survives power-off and new uploads):
  - **HC-SR04**: already calibrated from the real tank's measurements. The tank is 13.3 cm tall and the sensor tip (the mesh face of the silver cylinders, not the board) is 14.3 cm above the inside floor. 0 % is the water just covering the pump, 10.7 cm below the sensor; 100 % is 6.5 cm more water, 4.2 cm below the sensor. So the sketch has `TANK_EMPTY_CM = 10.7` and `TANK_FULL_CM = 4.2`, with the speed of sound at 28 °C (`AIR_TEMP_C`). The simulator's tank uses the same sizes. Levels: 0–5 % EMPTY (red), 6–34 % almost empty (orange, LCD `NEAR EMPTY`), 35–79 % HALF (blue), 80–100 % FULL (green). On the real build, mount the sensor tips 14.3 cm above the inside floor and check once with `dist` (it prints 9 raw readings and their middle value, which should be 14.3 minus the water depth). The tank is narrow, so the beam fills it: keep the pump against the wall away from under the sensor and tape its tube and wire flat to the wall, or their echoes read as "fuller" (an empty tank reading 25–30 % is the top of the pump). The sketch uses the middle value of 5 quick readings, so an odd stray echo no longer flips the level. Only if that is more than 1 cm off: `empty` with the tank empty, `full` with it filled to your full mark (unplug the battery’s red lead from the 6V+ row first).
  - **MQ-2**: `clean` in clean air after warm-up: that reading becomes 0 ppm.
  - **DHT22** (optional): `temp 29.5` with a trusted thermometer's reading saves an offset.
  - `cal` shows the saved values, `reset` goes back to the defaults in the code.
- **Manual**: flame sensor sensitivity (its potentiometer), LCD contrast (backpack potentiometer), DIY probe heights, RGB colour mix.

Each automatic card can also be tried on the simulated board, and the Serial tab has an input box for the same commands.

## Real-world faults & fixes

In the **Build guide** tab, open **Real-world faults & fixes** to switch on problems found on the real build and see what they do:
pump red on **NC** instead of NO, battery black or red lead unplugged, a **5 V relay board that stays on** with the ESP32's 3.3 V HIGH,
the relay trigger jumper on **H**, and **pump motor noise** that garbles the I2C LCD, plus the fix: **1N4007 diodes** across the pumps.
The wiring ones move the real jumpers. **Load the dry-test code** runs the sketch from the Tests page, which releases the relay pins
for OFF and re-syncs the LCD.

**Water (tubes)**: the **siphon**. The small pumps don't seal, so once a pump has filled its tube, water keeps flowing through
it with the pump OFF when the tube's end is lower than the water it comes from: switch on "Sprinkler tube end below the tank's
water line" and the tank drains by itself after a spray (a dribble at the nozzle), or "Refill water source higher than the tank"
and it keeps filling. The fix is a **1 mm air hole at the tube's highest point** (shown as a dark ring on the tube): when the pump
stops, air comes in, the water in the tube falls back and the siphon breaks within a second; while it pumps, a tiny squirt
falls back into the tank. Make it with a heated pin, right above the tank (or above the water source for the refill tube).

## Tests page

The **Tests** page (top bar) has the dry-test sketch (no water yet: pretend tank level, a dry pump never runs more than 3 s,
no Serial Monitor needed) with Copy / Download / Try in the simulator, and the step-by-step hardware test cases with tick boxes.

## Criteria page

The **Criteria** page lists every criterion of the Team Workshop 2.30 brief (Team Workshop and Personal Reading v2.0,
pages 5–12): sprinkler with a specific water volume per fire class, fire classes and colours, fume sensor (normal / gas /
fire), refill pump with tank and refill colours, LCD readings, LED indicators, real-time water level, and the temperature
before / during / after a fire. **Run the checks** runs both sketches in the simulator (the main sketch with water, the
dry test with a pretend tank) and ticks each one that passes; the site ships the last full run in
`media/criteria-results.json`. Each criterion also has a **Real** tick box for the team's own test on the real build.

The page has the edited **demo video** (`media/fire-guard-demo.webm`, 1:24): title, a tour of the build with close-ups,
standby, a fire, the fire report, a gas leak and a refill, with the LCD, LEDs, buzzer and Serial Monitor on screen. To
record it again, open the workbench with the Browser visible and run, in the console:
`(await import('/tools/demo-video.js')).record()` (about 1.5 minutes, real time; it downloads the WebM).

## What counts as a fire

- **Flame**: read all the time, also while a pump runs. Pumps off: the flame sensor's DO goes LOW (even briefly: a
  lighter makes it blink) in 2 of the last four 0.25 s windows. A pump running: pump noise gives only short LOW spikes
  while a flame keeps DO LOW, so a window then needs DO LOW at least 30 % of the time. So a flame is seen during a refill
  too, and the sprinkler sprays continuously (one volume after the other) until the fire is out. GPIO27 uses the
  ESP32's pull-up, so a loose DO wire reads "no flame".
- **Heat**: the DHT22 reads 38 °C or more, so a hot room (33-35 °C) is not a fire. Only while the DHT22 answers: after
  3 failed reads in a row the LCD shows `T:--C` and heat no longer counts (the flame sensor still does).
- **DHT22** is read by the sketch itself (`readDHT22`, no library): the DHT22 library kept crashing on the real build.
- The LCD says why: `FIRE` = flame, `HOT` = heat only. Top right `F..%` = how much of the last 0.25 s the flame
  sensor said "flame" (0% with no fire); if not, turn its blue knob down until its LED is off and shade it from
  sunlight, lamps and the red LEDs.
- The refill pump also runs during a fire, so the tank is topped up while the sprinkler sprays.

## The tank and the water volume

The tank is a Nature Spring 1 L bottle cut at 13.3 cm. 0 % is the water just covering the pump and 100 % is 6.5 cm higher:
about **310 mL** of usable water (`TANK_FULL_ML`; check it once with a measuring cup). The sprinkler pump moves about 25 mL/s
(`PUMP_ML_PER_S`: run it 10 s into a measuring cup and divide by 10). Each fire class sprays its own volume
(`SPRAY_ML`): LOW 30, MODERATE 60, HIGH 90, VERY HIGH 120, EXTREME 150 mL, and another volume follows while the fire
is still there. The LCD shows the tank in % and mL.

## Keeping the sensors dry

In the Assembled layout the sprinkler sprays a narrow cone straight down over the fire. The DHT22 and MQ-2 sit high
on the back wall under drip shields (open at the bottom so air still reaches them), and the flame sensor sits on a
shelf outside the left wall, looking in through a clear window. The firmware sprays a whole volume once it starts,
holds the gas reading while spraying, and holds the fire class while spraying and for 5 s after.

## Workshop extras

- **LED indicators panel** (top right of the 3D view): what each row of LEDs shows right now, in the workshop's words.
- **Data log** tab: a row every simulated second and on every change, split into *before / during / after* the fire,
  with a temperature + tank chart and **Download CSV**.
- **Water sprayed**: the HUD shows litres sprayed per activation (310 mL usable, so 1% = 3.1 mL).
- **● Record** saves a WebM video of the 3D view; **Screenshot** saves a PNG. Use them for the documentation video.

## Simulated Arduino API

`pinMode`, `digitalWrite/Read`, `analogRead` (12-bit, 0–3.3 V), `analogReadResolution`, `millis`, `micros`,
`delay`, `map`, `constrain`, `min/max/abs`, `random`, `tone/noTone`, `ledc*`, `Serial.print/println/printf`,
`Wire.begin(sda, scl)`, `String(...)`, plus these libraries:

| Library | Class | Notes |
|---|---|---|
| (none: DHT22 read by hand) | `readDHT22(t, h)` in the sketches | the start pulse, the 40-bit answer and the checksum are simulated on the pin itself, so `digitalRead`/`micros` polling works; 4 = no answer when not wired, 6 = checksum (pump noise) |
| dhtESP32-rmt | `read_dht(t, h, pin, DHT22)` | fills `t` and `h`, returns `DHT_OK` (0) or an error code (3 = no answer when not wired, 6 = checksum) |
| DHT sensor library | `DHT dht(pin, DHT22)` | `readTemperature()`, `readHumidity()`; `NaN` when not wired |
| LiquidCrystal I2C | `LiquidCrystal_I2C lcd(0x27, 20, 4)` | `init`, `backlight`, `clear`, `setCursor`, `print`; the backpack answers at 0x27 |
| (core) | `shiftOut(data, clock, MSBFIRST, byte)` | clocks the 74HC595 chain bit by bit; pulse LATCH to show the result |
| Adafruit NeoPixel | `Adafruit_NeoPixel strip(8, pin, NEO_GRB + NEO_KHZ800)` | `begin`, `setBrightness`, `setPixelColor`, `Color`, `ColorHSV`, `fill`, `clear`, `show` |
| WiFi | `WiFi` | stub: pretends to connect |

How the pieces behave: the relay inputs are active-LOW, the flame sensor's DO goes LOW on a flame,
the MQ-2 AO goes up to about 4.2 V (2.8 V after the divider), and the HC-SR04 answers `pulseIn()` with the round-trip time to the water surface (distance = µs × 0.0343 / 2 cm).

### Limits of the C++ translation

It handles the usual sketch style (globals, functions, `#define`, arrays, `String`, casts, `for/while/switch`).
It does not handle classes or structs you write yourself, pointers, references, `char` arithmetic, or `sprintf` into buffers.
Integer division is only truncated when the result is stored in an integer variable (`int x = a / b;`).
A plain `(a / b) % 2` inside an expression uses real division, so write `a % (2 * b) < b` instead.
A missing `;` is reported like a compiler error. A loop that never calls `delay()` trips a watchdog error.

## Self-test

`tests/selftest.js` drives the real app and checks 225 things: wiring and checks, the default firmware, every
workshop scenario (fire, gas, refill, LEDs, LCD, buzzer), the HC-SR04, the 74HC595 chain, miswiring detection,
the C++ translation, timing, layouts, Inspect, Trace, the data log and saving. Open the workbench, then in the
browser console:

```js
const t = await import('/tests/selftest.js'); await t.run();        // or t.run(['scenarios', 'hcsr04'])
```

Your saved project is restored afterwards; reload the page when it finishes.

## Files

```
index.html, styles.css     page and layout
src/main.js                UI, mouse interaction, main loop
src/scene.js               renderer, camera, bench, diorama (house, tank, pumps, fire, water)
src/parts.js               every part: pins, 3D model, shopping info
src/wires.js               3D jumper wires
src/hardware.js            nets, voltages, part behaviour, wiring checks
src/world.js               physics: heat, fire, gas, water
src/transpile.js           Arduino C++ → async JavaScript
src/runtime.js             virtual-clock runner + Arduino API and libraries
src/firmware.js            the default Fire Guard sketch
src/guide.js               reference wiring / build steps
vendor/three               Three.js r160 (MIT)
```

In the browser console, `__fg.simulate(5000)` advances 5 s of simulated time. This is handy when the tab is in the background.

## Ask panel (free AI)

The **? Ask** button answers questions about the build ("how do I connect the battery?", "what is this?" with a part
selected, "how do I calibrate the DHT22?") and can play a 3D wiring demo. It costs nothing:

- `/api/ask` (`api/ask.js` on Vercel, `serve.py` locally) sends the question plus the matching project notes to
  Pollinations' free text API: no key, no account, no card. Free tier: one answer per 45 s; in between, and offline,
  the panel answers from the project data itself.
- Optional, faster: set a free `GROQ_API_KEY` (console.groq.com) or `GEMINI_API_KEY` (aistudio.google.com) in the
  Vercel project's Environment Variables. Neither needs a card; the key stays on the server.

What it knows comes from the parts list, the build guide, the app's pages and **`docs/assistant-knowledge.md`**, a
plain-text file with one section per component (wiring, gotchas, troubleshooting, the control box…). Edit that file to
teach it more; the layout is explained at its top.

Vercel Web Analytics is loaded on the deployed site only (turn it on under the project's Analytics tab; free on Hobby).
