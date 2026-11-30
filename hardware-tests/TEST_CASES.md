# Fire Guard dry test (no water container yet)

Upload `fire_guard_dry_test.ino`. It runs without a Serial Monitor; the Serial Monitor (**115200 baud**, line
ending **Newline**) only adds test commands. The tank level is pretended (60 %), and a fire runs **one** pump
sequence: sprinkler **3 s** → refill **3 s**, so a pump never runs dry for long.
Switch it on in **clean air**: the MQ-2 warms up for 30 s (`WARMUP`) and then takes that air as clean.

## Safety first
- Lighter flame **20–30 cm** from the flame sensor. Never put a flame near the DHT22, the MQ-2, the wires or the breadboard.
- For the gas test use **unlit** lighter gas only. Work in a ventilated room; keep a damp cloth nearby.
- Pumps: a cup of water to dip them in is better than running them dry, even for 2 s.

| # | Do this | You should see |
|---|---|---|
| 1 | Battery's **red lead unplugged** from the 6V+ row (no switch), switch on in clean air | LCD `Fire Guard DRY TEST` and `Start: power on` (BROWNOUT = the pumps pulled the 5 V down), then `SPR:OFF REF:OFF TEST`, `TANK:60% HALF*`, `WARMUP` for 30 s, then `OK 0.5V` (the MQ-2 voltage). Relay LEDs off, buzzer quiet. RGB: sprinkler blue, tank blue, fume green |
| 1b | No fire, watch the LCD for a minute | Top right `F0%` and line 3 `OK`. `F` above 0% = the flame sensor itself says "flame": turn its blue knob down until its LED is off, shade it from sunlight / lamps / the red LEDs. Line 3 `HOT` = the temperature is 8 °C above the room. At power-on the LCD warns `FLAME SENSOR ON ..%` if the sensor already says flame |
| 2 | Plug the red lead into 6V+. Type `pump1` | Relay 1 clicks, sprinkler pump runs 2 s, then stops |
| 3 | Type `pump2` | Relay 2 clicks, refill pump runs 2 s, then stops |
| 4 | Lighter flame 20–30 cm in front of the flame sensor | Flame sensor's DO LED on, LCD `FIRE`, fume LED red, fast beeps, sprinkler sprays the fire class's volume (LCD `FIRE:LOW 30mL`; a dry pump runs at most 3 s) while the pretend tank drops 60 → 30 %, then the refill pump runs 3 s (tank back to 96 %) and stops. Once per fire: a longer flame doesn't restart the pumps |
| 5 | Take the flame away | Beeping stops within about 2 s. The fire LED may stay green (`FIRE:LOW`, quiet) until the DHT22 cools back towards the room temperature. 5 s after the fire is gone, a new flame starts a new pump sequence |
| 6 | After `WARMUP`, press the lighter's gas button **without** sparking, 2–3 cm from the MQ-2 for 2 s | The MQ-2 voltage rises; 0.5 V above clean air: LCD `GAS`, fume LED orange, slow beeps, **no** sprinkler. Back to `OK` when the gas clears |
| 7 | Type `heat 10`, `heat 20`, `heat 30`, `heat 40`, `heat 50` (wait 3 s between) | Fire class LED: green (LOW, no beeping), blue (MODERATE, fast beeps), yellow (HIGH), orange (VERY HIGH), red (EXTREME). LCD `FIRE:` follows. The pump sequence runs once, at `heat 10` |
| 8 | Type `heat 0`. Hold your hand on the DHT22 for a minute (or a hair dryer from 30 cm) | `T:` on the LCD goes up a few degrees |
| 9 | Type `tank 50`, then `tank 20`, then `tank 0` | Tank LED blue → orange → red; LCD HALF → NEAR EMPTY → EMPTY. At 20 % refill turns on (refill LED red), relay 2 runs 3 s while the pretend tank fills back to 96 %, then stops |
| 10 | Type `tank 0` and hold the flame at the flame sensor straight away | Alarm and beeps, but sprinkler stays **OFF** (never pumps from an empty tank): the refill runs instead |
| 11 | Type `tank 100` | Tank LED green, `FULL`, refill off |
| 12 | Type `dist`, holding your hand flat 10 cm under the HC-SR04 | `Distance to the water: 10.0 cm` (± 1 cm) |
| 13 | Type `real`, move your hand closer and farther | TANK % goes up as your hand gets closer. Type `tank 60` to go back |
| 14 | Type `status` | One line with every reading |
| 15 | 30 s after test 5 | Serial Monitor `FIRE REPORT: before … during (peak) … after …`; LCD row 4 shows `T:28>60>29C 30mL` in turn with `FIRE:NONE` and `WATER:312/520mL` |

## If the LEDs all turn white
Electrical noise from the pumps, relays or buzzer scrambled the LED board. The sketch sets it up again every 10 s
and after every relay click, so it fixes itself. If it keeps happening: power the ESP32 from a 5 V 2 A charger
or power bank (not a phone), and keep the pump wires away from the SDA/SCL wires.

## If a pump runs as soon as the battery is connected
- **ESP32 unplugged and a pump still runs:** that pump's red lead is on the relay's **NC** screw. Move it to **NO**.
- **Only with the normal sketch:** that was the refill pump. With no container the HC-SR04 sees the table far away,
  reads the tank as empty and starts refilling. The dry test sketch pretends the level, so this stops.
- **Both pumps run whenever the ESP32 is on:** check the relay board's trigger jumper is on **L** (low-level trigger), and that relay VCC is on 5V.
