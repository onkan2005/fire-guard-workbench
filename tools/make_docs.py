#!/usr/bin/env python3
"""Builds the GDrive documentation package in docs/gdrive/ (Team Workshop 2.00 documentation requirements):
schematic.svg, Fire_Guard_Documentation.html (architecture, schematic, roles, testing, source code) and the two
sketches as .ino files. Run it again after changing the firmware:  python3 tools/make_docs.py
"""
import html
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'gdrive')
TEAM = [
    ('Adrian Labisores', 'Schematic design and simulation',
     'Designed the circuit and drew the schematic. Built the simulation (3D workbench) and used it to develop and test '
     'the ESP32 firmware and the interfacing of every sensor and actuator before the real build.'),
    ('Jay Fajardo', 'Hardware assembly and wiring',
     'Wired the real circuit: the ESP32 across two breadboards, the power rails, the voltage dividers, the relay and pumps, '
     'the LCD and the RGB LED panel in the control box. Mounted the sensors in the house and the pumps in the tank.'),
    ('Jon Niño Corpus Jr.', 'System architecture, testing and documentation',
     'Wrote the system architecture (problem, constraints, solution). Ran the hardware tests and the calibration '
     '(tank measurements, sensor checks), recorded the simulation and testing video, sourced the components and put '
     'this documentation together.'),
]


# ---------------------------------------------------------------- schematic ---------------------------------------------
class Svg:
    def __init__(self, fs=1.0):
        self.s = []
        self.fs = fs   # text scale: the schematic uses bigger text so it stays readable when printed

    def add(self, x):
        self.s.append(x)

    def wire(self, *pts, dash=False, w=2):
        p = ' '.join(f'{x},{y}' for x, y in pts)
        d = ' stroke-dasharray="6 4"' if dash else ''
        self.add(f'<polyline points="{p}" fill="none" stroke="#111" stroke-width="{w}"{d}/>')

    def dot(self, x, y):
        self.add(f'<circle cx="{x}" cy="{y}" r="4" fill="#111"/>')

    def text(self, x, y, t, size=13, anchor='start', bold=False, color='#111', italic=False, raw=False):
        if raw:   # this size is not scaled (subtitles inside the small boxes)
            size = size / self.fs
        b = ' font-weight="700"' if bold else ''
        i = ' font-style="italic"' if italic else ''
        self.add(f'<text x="{x}" y="{y}" font-size="{size * self.fs:g}" text-anchor="{anchor}" fill="{color}"{b}{i}>{html.escape(t)}</text>')

    def box(self, x, y, w, h, title, sub=''):
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="#f4f7fb" stroke="#111" stroke-width="2"/>')
        self.text(x + w / 2, y + 21, title, 14, 'middle', True)
        if sub:
            self.text(x + w / 2, y + 38, sub, 13, 'middle', color='#444', raw=True)

    def res_h(self, x1, x2, y, label, above=True):
        """Resistor between x1 and x2 on a horizontal wire."""
        self.wire((x1, y), (x1 + 12, y))
        self.wire((x2 - 12, y), (x2, y))
        n, a = 6, 7
        step = (x2 - x1 - 24) / n
        pts = [(x1 + 12, y)] + [(x1 + 12 + step * (k + 0.5), y + (-a if k % 2 == 0 else a)) for k in range(n)] + [(x2 - 12, y)]
        self.wire(*pts)
        self.text((x1 + x2) / 2, y - 12 if above else y + 22, label, 12, 'middle', True)

    def res_v(self, x, y1, y2, label):
        self.wire((x, y1), (x, y1 + 10))
        self.wire((x, y2 - 10), (x, y2))
        n, a = 6, 7
        step = (y2 - y1 - 20) / n
        pts = [(x, y1 + 10)] + [(x + (-a if k % 2 == 0 else a), y1 + 10 + step * (k + 0.5)) for k in range(n)] + [(x, y2 - 10)]
        self.wire(*pts)
        self.text(x + 12, (y1 + y2) / 2 + 4, label, 12, 'start', True)

    def gnd(self, x, y):
        """Ground symbol hanging below (x, y)."""
        self.wire((x, y), (x, y + 12))
        for k, half in enumerate((11, 7, 3)):
            self.wire((x - half, y + 12 + k * 4), (x + half, y + 12 + k * 4))

    def pwr(self, x, y, name, down=False):
        """Supply flag: a bar with the rail name, above (x, y) or below it."""
        d = 1 if down else -1
        self.wire((x, y), (x, y + d * 14))
        self.wire((x - 12, y + d * 14), (x + 12, y + d * 14))
        self.text(x, y + d * 14 + (15 if down else -5), name, 12, 'middle', True)

    def stub(self, x, y, x2, kind):
        """Supply pin on a box edge: a short wire to x2, then a 3V3 / 5V flag or a ground symbol."""
        self.wire((x, y), (x2, y))
        if kind == 'GND':
            self.gnd(x2, y)
        else:
            self.pwr(x2, y, kind)

    def pin(self, x, y, name, side):
        """Pin name written inside a box next to its edge."""
        if side == 'l':
            self.text(x + 8, y + 4, name, 12, 'start')
        else:
            self.text(x - 8, y + 4, name, 12, 'end')

    def motor(self, cx, cy, label):
        self.add(f'<circle cx="{cx}" cy="{cy}" r="22" fill="#fff" stroke="#111" stroke-width="2"/>')
        self.text(cx, cy + 6, 'M', 17, 'middle', True)
        self.text(cx + 30, cy - 2, label, 13, 'start', True)
        self.text(cx + 30, cy + 14, '(+ red, − black)', 11, 'start', color='#444')

    def svg(self, w, h):
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" '
                f'font-family="Arial, Helvetica, sans-serif">\n<rect width="{w}" height="{h}" fill="#fff"/>\n'
                + '\n'.join(self.s) + '\n</svg>\n')


def schematic():
    g = Svg(1.25)
    W, H = 1800, 1180
    g.text(30, 42, 'Fire Guard: fire detection, auto-sprinkler and tank refill (circuit schematic)', 22, bold=True)
    g.text(30, 66, 'Supply flags (3V3, 5V) and ground symbols are the breadboard rails, fed by the ESP32\'s 3V3, 5V and GND pins.', 13, color='#444')

    # ---- ESP32 and its power ----
    g.box(730, 92, 180, 52, 'Powerbank 5 V', 'USB (laptop while uploading)')
    g.wire((820, 144), (820, 230))
    g.text(828, 192, 'USB 5 V', 12, color='#444')
    g.box(700, 230, 240, 650, 'ESP32 DevKit V1', '38-pin, 3.3 V logic')
    left = [(315, 'GPIO4'), (438, 'GPIO27'), (548, 'GPIO34 (ADC)'), (680, 'GPIO25'), (720, 'GPIO35'), (820, 'GPIO19')]
    right = [(300, 'GPIO21 SDA'), (330, 'GPIO22 SCL'), (455, 'GPIO18 SDA1'), (485, 'GPIO23 SCL1'), (650, 'GPIO16'), (690, 'GPIO17')]
    for y, n in left:
        g.pin(700, y, n, 'l')
    for y, n in right:
        g.pin(940, y, n, 'r')
    for x, n in ((760, '3V3'), (820, '5V'), (880, 'GND')):
        g.text(x, 868, n, 12, 'middle')
    g.wire((760, 880), (760, 906)); g.pwr(760, 906, '3V3 rail', down=True)
    g.wire((820, 880), (820, 906)); g.pwr(820, 906, '5V rail', down=True)
    g.wire((880, 880), (880, 898)); g.gnd(880, 898)
    g.text(820, 956, 'breadboard power rails', 12, 'middle', color='#444')

    # ---- left: sensors (title area on top, pins below it) ----
    g.box(350, 240, 160, 110, 'DHT22', 'temp / humidity')
    g.pin(350, 295, 'VCC', 'l'); g.pin(350, 335, 'GND', 'l'); g.pin(510, 315, 'DAT', 'r')
    g.stub(350, 295, 315, '3V3'); g.stub(350, 335, 315, 'GND')
    g.wire((510, 315), (700, 315)); g.text(605, 307, 'data', 11, 'middle', color='#444')

    g.box(350, 375, 160, 100, 'IR flame sensor')
    g.pin(350, 422, 'VCC', 'l'); g.pin(350, 458, 'GND', 'l'); g.pin(510, 438, 'DO (LOW = flame)', 'r')
    g.stub(350, 422, 315, '3V3'); g.stub(350, 458, 315, 'GND')
    g.wire((510, 438), (700, 438)); g.text(605, 430, 'internal pull-up', 11, 'middle', color='#444')

    g.box(110, 492, 160, 98, 'MQ-2', 'gas / smoke')
    g.pin(110, 538, 'VCC', 'l'); g.pin(110, 572, 'GND', 'l'); g.pin(270, 548, 'AO', 'r')
    g.stub(110, 538, 75, '5V'); g.stub(110, 572, 75, 'GND')
    g.res_h(280, 360, 548, 'R1 10 kΩ'); g.wire((270, 548), (280, 548))
    g.wire((360, 548), (700, 548)); g.dot(440, 548)
    g.res_v(440, 548, 612, 'R2 20 kΩ'); g.gnd(440, 612)
    g.text(570, 540, 'AO × 2/3 (≤ 3.3 V)', 11, 'middle', color='#444')

    g.box(110, 632, 160, 118, 'HC-SR04', 'tank level, 5 V')
    g.pin(110, 680, 'VCC', 'l'); g.pin(110, 732, 'GND', 'l'); g.pin(270, 680, 'TRIG', 'r'); g.pin(270, 720, 'ECHO', 'r')
    g.stub(110, 680, 75, '5V'); g.stub(110, 732, 75, 'GND')
    g.wire((270, 680), (700, 680))
    g.res_h(280, 360, 720, 'R3 1 kΩ', above=False); g.wire((270, 720), (280, 720))
    g.wire((360, 720), (700, 720)); g.dot(440, 720)
    g.res_v(440, 720, 778, 'R4 1 kΩ'); g.res_v(440, 778, 836, 'R5 1 kΩ'); g.gnd(440, 836)
    g.text(575, 712, 'ECHO × 2/3 (5 V → 3.3 V)', 11, 'middle', color='#444')

    g.wire((700, 820), (622, 820))
    g.add('<circle cx="600" cy="820" r="22" fill="#fff" stroke="#111" stroke-width="2"/>')
    g.text(600, 825, 'BZ', 13, 'middle', True); g.text(628, 812, '+', 13, 'middle', True)
    g.wire((578, 820), (540, 820)); g.gnd(540, 820)
    g.text(600, 862, 'Active buzzer', 13, 'middle', True)

    # ---- right: LCD ----
    g.box(1140, 240, 200, 130, '20×4 LCD', 'I2C backpack, addr 0x27')
    g.pin(1140, 300, 'SDA', 'l'); g.pin(1140, 330, 'SCL', 'l'); g.pin(1340, 300, 'VCC', 'r'); g.pin(1340, 345, 'GND', 'r')
    g.stub(1340, 300, 1375, '5V'); g.stub(1340, 345, 1375, 'GND')
    g.wire((940, 300), (1140, 300)); g.wire((940, 330), (1140, 330))
    g.text(1040, 288, 'I2C bus 0 (Wire)', 12, 'middle', True)

    # ---- right: PCA9685 + RGB LEDs ----
    g.box(1140, 400, 200, 130, 'PCA9685 shield', 'servo shield, 16-ch, 0x40')
    g.pin(1140, 455, 'SDA', 'l'); g.pin(1140, 485, 'SCL', 'l')
    g.text(1180, 522, 'VCC', 12, 'middle'); g.text(1240, 522, 'GND', 12, 'middle')
    g.wire((1180, 530), (1180, 544)); g.pwr(1180, 544, '5V', down=True)
    g.wire((1240, 530), (1240, 538)); g.gnd(1240, 538)
    g.wire((940, 455), (1140, 455)); g.wire((940, 485), (1140, 485))
    g.text(1040, 443, 'I2C bus 1 (Wire1)', 12, 'middle', True)
    g.pin(1340, 470, 'PWM 0–14', 'r')
    g.wire((1340, 470), (1400, 470), w=5)
    g.text(1370, 460, '15 ch', 11, 'middle', color='#444')
    g.box(1400, 372, 290, 196, '5 × RGB LED', 'common cathode, R/G/B on these channels')
    rows = [('LED 0', 'ch 0/1/2', 'sprinkler pump'), ('LED 1', 'ch 3/4/5', 'refill pump'), ('LED 2', 'ch 6/7/8', 'tank level'),
            ('LED 3', 'ch 9/10/11', 'fire class'), ('LED 4', 'ch 12/13/14', 'fume sensor')]
    for k, (a, b, c) in enumerate(rows):
        y = 432 + k * 25
        g.add(f'<circle cx="1422" cy="{y - 4}" r="7" fill="url(#rgb)" stroke="#111"/>')
        g.text(1436, y, f'{a}  {b}', 12)
        g.text(1680, y, c, 12, 'end', color='#444')
    g.pin(1690, 552, 'K', 'r'); g.wire((1690, 552), (1705, 552)); g.gnd(1705, 552)

    # ---- right: relay, battery, pumps ----
    g.box(1140, 590, 190, 160, '2-ch relay module', 'active LOW, JD-VCC jumper on')
    g.pin(1140, 650, 'IN1', 'l'); g.pin(1140, 690, 'IN2', 'l')
    g.text(1175, 742, 'VCC', 12, 'middle'); g.text(1235, 742, 'GND', 12, 'middle')
    g.wire((1175, 750), (1175, 764)); g.pwr(1175, 764, '5V', down=True)
    g.wire((1235, 750), (1235, 758)); g.gnd(1235, 758)
    g.wire((940, 650), (1140, 650)); g.wire((940, 690), (1140, 690))
    g.text(1040, 642, 'sprinkler', 11, 'middle', color='#444'); g.text(1040, 682, 'refill', 11, 'middle', color='#444')
    for y, n in ((648, 'COM1'), (672, 'NO1'), (700, 'COM2'), (724, 'NO2')):
        g.pin(1330, y, n, 'r')
    g.wire((1330, 648), (1370, 648)); g.wire((1330, 700), (1370, 700))
    g.wire((1370, 648), (1370, 810)); g.dot(1370, 700)
    g.text(1378, 640, '6V+', 12, 'start', True)
    # battery: long plate = +
    g.wire((1350, 810), (1390, 810), w=3); g.wire((1360, 822), (1380, 822), w=5)
    g.wire((1350, 834), (1390, 834), w=3); g.wire((1360, 846), (1380, 846), w=5)
    g.wire((1370, 846), (1370, 920))
    g.text(1338, 826, '4 × AAA', 13, 'end', True); g.text(1338, 844, '6 V (pumps)', 12, 'end', color='#444')
    g.text(1398, 816, '+', 14, 'start', True)
    g.wire((1330, 672), (1480, 672), (1480, 778))
    g.wire((1330, 724), (1660, 724), (1660, 798))
    g.motor(1480, 800, 'Sprinkler pump'); g.motor(1660, 820, 'Refill pump')
    g.wire((1480, 822), (1480, 920)); g.wire((1660, 842), (1660, 920))
    g.wire((1290, 920), (1660, 920)); g.dot(1370, 920); g.dot(1480, 920)
    g.gnd(1290, 920)
    g.text(1450, 940, '6V− (joined to GND: common ground)', 12, 'middle', True)

    # ---- notes and title block ----
    g.add('<rect x="30" y="1000" width="1050" height="150" rx="6" fill="#fff" stroke="#999"/>')
    notes = [
        'Notes',
        '• GPIO34 and GPIO35 are input-only pins: R1/R2 and R3/(R4+R5) bring the 5 V MQ-2 and HC-SR04 signals down to 3.3 V.',
        '• The LCD and the PCA9685 are on separate I2C buses (GPIO21/22 and GPIO18/23), so no ESP32 pin carries two wires.',
        '• The relay inputs are active LOW: the firmware drives IN LOW for ON and releases the pin (INPUT) for OFF.',
        '• Pump protection (on the parts list): a 1N4007 across each pump (stripe to +), 100 µF across the battery,',
        '   470 µF across the 5 V rail. The 6 V battery never touches the 3V3 or 5V rail.',
    ]
    for k, t in enumerate(notes):
        g.text(46, 1026 + k * 22, t, 14 if k == 0 else 13, bold=k == 0)
    g.add('<rect x="1110" y="1000" width="660" height="150" rx="6" fill="#f4f7fb" stroke="#111" stroke-width="2"/>')
    g.text(1130, 1030, 'Fire Guard: circuit schematic', 17, bold=True)
    g.text(1130, 1055, 'Team Workshop 2.30: embedded/IoT fire suppression system', 13)
    g.text(1130, 1080, 'Schematic: Adrian Labisores  ·  Wiring: Jay Fajardo', 13)
    g.text(1130, 1105, 'Team: Adrian Labisores, Jon Niño Corpus Jr., Jay Fajardo', 13)
    g.text(1130, 1130, 'Board: ESP32 DevKit V1  ·  Sheet 1 of 1', 13, color='#444')
    g.s.insert(0, '<defs><linearGradient id="rgb" x1="0" x2="1"><stop offset="0" stop-color="#e33"/>'
                  '<stop offset=".5" stop-color="#3b3"/><stop offset="1" stop-color="#36e"/></linearGradient></defs>')
    return g.svg(W, H)


# ------------------------------------------------------------- architecture -------------------------------------------
def architecture():
    g = Svg()
    W, H = 1100, 560

    def blk(x, y, w, h, t, sub, fill='#f4f7fb'):
        g.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{fill}" stroke="#111" stroke-width="1.6"/>')
        g.text(x + w / 2, y + 22, t, 14, 'middle', True)
        for k, line in enumerate(sub):
            g.text(x + w / 2, y + 40 + k * 16, line, 12, 'middle', color='#333')

    def arrow(x1, y1, x2, y2, label=''):
        g.add(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#111" stroke-width="1.6" marker-end="url(#ah)"/>')
        if label:
            g.text((x1 + x2) / 2, (y1 + y2) / 2 - 6, label, 11, 'middle', color='#555')

    g.add('<defs><marker id="ah" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">'
          '<path d="M0,0 L10,4 L0,8 z" fill="#111"/></marker></defs>')
    g.text(150, 30, 'SENSORS (inputs)', 13, 'middle', True, '#555')
    g.text(550, 30, 'ESP32 FIRMWARE (every 0.25 s)', 13, 'middle', True, '#555')
    g.text(950, 30, 'ACTUATORS / OUTPUTS', 13, 'middle', True, '#555')
    ins = [('IR flame sensor', ['DO → GPIO27 (digital)', 'sees the flame']),
           ('DHT22', ['1-wire → GPIO4', 'temperature, humidity']),
           ('MQ-2', ['AO → divider → GPIO34 (ADC)', 'gas / smoke']),
           ('HC-SR04', ['TRIG 25, ECHO → divider → 35', 'tank water level'])]
    for k, (t, sub) in enumerate(ins):
        y = 50 + k * 112
        blk(40, y, 220, 76, t, sub)
        arrow(260, y + 38, 360, y + 38)
    logic = [('Fire detection', ['flame (2 of 4 windows)', 'OR DHT22 at 38 °C or more']),
             ('Fire classification', ['LOW / MODERATE / HIGH /', 'VERY HIGH / EXTREME by °C']),
             ('Gas / fume state', ['normal / gas / fire', '(MQ-2 0.5 V above clean air)']),
             ('Tank level + refill control', ['median of 5 echoes → % and mL', 'refill ≤ 30 % → 95 %, also during a fire'])]
    for k, (t, sub) in enumerate(logic):
        y = 50 + k * 112
        blk(360, y, 380, 76, t, sub, '#fff7e8')
    g.add('<rect x="350" y="42" width="400" height="430" rx="12" fill="none" stroke="#c58a1a" stroke-width="2" stroke-dasharray="7 5"/>')
    outs = [('Relay CH1 → sprinkler pump', ['sprays 30–150 mL by fire class', 'repeats while the fire lasts']),
            ('Relay CH2 → refill pump', ['refills the tank', 'stops if the level does not rise']),
            ('20×4 LCD (I2C bus 0)', ['pump states, tank % and mL,', 'temperature, fire class, before/peak/after']),
            ('5 RGB LEDs via PCA9685 (bus 1)', ['sprinkler, refill, tank,', 'fire class, fume']),
            ('Buzzer (GPIO19)', ['fast: fire   slow: gas'])]
    for k, (t, sub) in enumerate(outs):
        y = 50 + k * 90
        blk(840, y, 240, 72, t, sub)
        arrow(750, min(y + 36, 440), 840, y + 36)
    blk(40, 492, 300, 56, 'Powerbank 5 V (USB)', ['ESP32, sensors, LCD, LEDs, relay coils'], '#eef7ee')
    blk(380, 492, 300, 56, '4 × AAA battery, 6 V', ['pumps only, switched by the relay'], '#eef7ee')
    blk(720, 492, 360, 56, 'Common ground', ['6V− joined to GND; dividers keep inputs ≤ 3.3 V'], '#eef7ee')
    return g.svg(W, H)


# ------------------------------------------------------------------ source ---------------------------------------------
def main_sketch():
    src = open(os.path.join(ROOT, 'src', 'firmware.js'), encoding='utf-8').read()
    m = re.search(r'String\.raw`(.*?)\n`;', src, re.S)
    assert m and '${' not in m.group(1), 'could not extract the main sketch from src/firmware.js'
    return m.group(1) + '\n'


def tank_numbers(code):
    get = lambda name: re.search(rf'{name}\s*=\s*([\d.]+)', code).group(1)
    return {k: get(k) for k in ('TANK_FULL_ML', 'TANK_EMPTY_CM', 'TANK_FULL_CM', 'PUMP_ML_PER_S', 'REFILL_START', 'REFILL_STOP')}


# ------------------------------------------------------------------- page ----------------------------------------------
CSS = """
*{box-sizing:border-box}body{margin:0;font:15px/1.55 "Segoe UI",Arial,sans-serif;color:#1b1f24;background:#eef1f5}
main{max-width:1000px;margin:0 auto;background:#fff;padding:48px 56px}h1{font-size:30px;margin:0 0 4px}
h2{font-size:21px;margin:40px 0 10px;padding-bottom:6px;border-bottom:2px solid #1b1f24}h3{font-size:16px;margin:22px 0 6px}
.sub{color:#555;margin:0 0 20px}table{border-collapse:collapse;width:100%;margin:8px 0 14px;font-size:14px}
th,td{border:1px solid #c9d0d8;padding:6px 9px;text-align:left;vertical-align:top}th{background:#f1f4f8}
.fig{border:1px solid #c9d0d8;border-radius:6px;padding:8px;margin:10px 0}.fig svg{width:100%;height:auto;display:block}
.cap{font-size:13px;color:#555;margin:4px 2px 0}.sw{display:inline-block;width:12px;height:12px;border-radius:50%;
vertical-align:-1px;margin-right:5px;border:1px solid #0003}pre{background:#f6f8fa;border:1px solid #d8dee4;border-radius:6px;
padding:12px;font:11.5px/1.45 Consolas,monospace;white-space:pre-wrap;word-break:break-word}code{font-family:Consolas,monospace}
.toc{columns:2;font-size:14px}.toc ol{margin:0}.toc a{color:#1b4f9c;text-decoration:none}ul{margin:6px 0 12px;padding-left:22px}
.kp{break-inside:avoid}
@page{size:A4;margin:14mm}@page wide{size:A4 landscape;margin:8mm}
@media print{body{background:#fff}main{padding:0;max-width:none}h2,h3{break-after:avoid}.fig,table,li{break-inside:avoid}
.pb{break-before:page}.wide{page:wide}.wide h2{margin:0 0 6px}.wide .fig{padding:4px;margin:4px 0}
.wide .fig svg{width:auto;max-width:100%;height:168mm;margin:0 auto}.wide .cap{margin:2px}}
"""
COL = {'green': '#2fa84f', 'blue': '#2f6fe0', 'yellow': '#f2c40f', 'orange': '#f28a1a', 'red': '#e0352f', 'off': '#fff'}


def sw(c):
    return f'<span class="sw" style="background:{COL[c]}"></span>{c.capitalize()}'


def page(schem, arch, main_code, dry_code):
    t = tank_numbers(main_code)
    usable = float(t['TANK_EMPTY_CM']) - float(t['TANK_FULL_CM'])
    roles = ''.join(f'<tr><td><b>{html.escape(n)}</b></td><td>{html.escape(r)}</td><td>{html.escape(d)}</td></tr>' for n, r, d in TEAM)
    pins = [('GPIO4', 'DHT22 DAT', 'digital (1-wire)'), ('GPIO27', 'Flame sensor DO', 'digital in, internal pull-up'),
            ('GPIO34', 'MQ-2 AO via 10k/20k divider', 'analog in (ADC1)'), ('GPIO25', 'HC-SR04 TRIG', 'digital out'),
            ('GPIO35', 'HC-SR04 ECHO via 1k / 2k divider', 'digital in (pulse timing)'), ('GPIO19', 'Buzzer +', 'digital out'),
            ('GPIO21 / 22', 'LCD SDA / SCL', 'I2C bus 0 (Wire)'), ('GPIO18 / 23', 'PCA9685 SDA / SCL', 'I2C bus 1 (Wire1)'),
            ('GPIO16', 'Relay IN1 (sprinkler pump)', 'active LOW'), ('GPIO17', 'Relay IN2 (refill pump)', 'active LOW'),
            ('3V3 / 5V / GND', 'Breadboard rails', '3V3: DHT22, flame. 5V: MQ-2, HC-SR04, relay, LCD, PCA9685')]
    pin_rows = ''.join(f'<tr><td><b>{a}</b></td><td>{b}</td><td>{c}</td></tr>' for a, b, c in pins)
    classes = [('LOW', 'green', 'fire detected, below 45 °C', 30), ('MODERATE', 'blue', '45 °C', 60), ('HIGH', 'yellow', '55 °C', 90),
               ('VERY HIGH', 'orange', '65 °C', 120), ('EXTREME', 'red', '75 °C', 150)]
    cls_rows = ''.join(f'<tr><td><b>{n}</b></td><td>{sw(c)}</td><td>{f}</td><td>{v} mL</td></tr>' for n, c, f, v in classes)
    sec = lambda c: f'{float(c) / float(t["PUMP_ML_PER_S"]):.1f}'
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fire Guard: Team Workshop 2.30 documentation</title><style>{CSS}</style></head><body><main>
<h1>Fire Guard</h1>
<p class="sub">Fire detection, auto-sprinkler and tank refill system on an ESP32. Team Workshop 2.30 documentation
(2.00 Documentation Requirements).<br>Team: Adrian Labisores, Jon Niño Corpus Jr., Jay Fajardo</p>
<div class="toc"><ol>
<li><a href="#roles">Job roles</a></li><li><a href="#arch">System architecture</a></li>
<li><a href="#schem">Schematic diagram</a></li><li><a href="#behave">How the system behaves</a></li>
<li><a href="#sim">Simulation and testing</a></li><li><a href="#limits">Limitations</a></li>
<li><a href="#files">GDrive contents</a></li>
<li><a href="#code">Source code</a></li></ol></div>

<h2 id="roles">1. Job roles</h2>
<table><tr><th style="width:22%">Member</th><th style="width:24%">Role</th><th>Responsibilities</th></tr>{roles}</table>

<h2 id="arch">2. System architecture</h2>
<h3>Technical problem</h3>
<p>A small structure needs to detect a fire on its own, put it out with a measured amount of water, keep its water
tank topped up, and report everything locally: pump states, water level, temperature, fire class and gas. It should
avoid false alarms from a hot room or a noisy sensor, and avoid running a pump dry.</p>
<div class="kp"><h3>Constraints</h3>
<ul>
<li>Sprinkler pump: ON when a fire is detected, spraying a specific water volume; fire classes LOW (green),
MODERATE (blue), HIGH (yellow), VERY HIGH (orange), EXTREME (red).</li>
<li>Fume sensor: structure / environs normal (green), gas (orange), fire (red).</li>
<li>Refill pump: refills the tank; tank LED empty (red), almost empty (orange), half (blue), full (green); while
refilling one third (red), two thirds (blue), full (green).</li>
<li>LCD: sprinkler pump state, refill pump state, water level volume, environs temperature.</li>
<li>Temperature: real time, during a fire by intensity, the equivalent fire class, and before / during / after.</li>
<li>Hardware: the ESP32 has 3.3 V inputs (GPIO34/35 input only); the MQ-2 and HC-SR04 output 5 V; the pumps need more
current than any pin can give; the tank is a narrow 1 L bottle (about 7.8 cm wide), which makes ultrasonic echoes
noisy; the demo runs from a powerbank with no laptop.</li>
</ul></div>
<div class="kp"><h3>Technical solution</h3>
<div class="fig">{arch}</div>
<p class="cap">Figure 1. System architecture: four sensors feed the ESP32 firmware, which drives two pumps through a
relay and reports on an LCD, five RGB LEDs and a buzzer.</p></div>
<ul>
<li><b>Two sources of fire evidence.</b> A flame counts when the IR sensor sees it in 2 of the last four 0.25 s
windows (a stricter rule while a pump runs, because pump noise pulls the line low). Heat alone counts when the DHT22
reads 38 °C or more, above normal room temperature, and only while the DHT22 answers (after 3 failed reads
the LCD shows T:--C and heat stops counting).</li>
<li><b>Specific water volume.</b> Each class sprays its own volume at {t['PUMP_ML_PER_S']} mL/s; while the fire is
still there the next volume follows, so the pump runs until it is out (every spray lasts at least 3 s and stops 3 s
after the fire is gone). It also stops at 10 % tank so the pump stays under water, and may start again above 15 %.</li>
<li><b>Level shifting.</b> Resistor dividers (10k/20k, 1k/2k) bring the 5 V MQ-2 and HC-SR04 signals to 3.3 V.</li>
<li><b>Two I2C buses.</b> The LCD (0x27) and the PCA9685 LED driver (0x40) use separate buses, so pump noise on one
is less likely to affect the other, and the firmware re-initialises both after every relay click.</li>
<li><b>Isolated pump power.</b> A 6 V AAA pack powers the pumps only, switched by an active-LOW relay; grounds are
joined. Flyback diodes and capacitors help reduce motor spikes.</li>
<li><b>Tank level.</b> The HC-SR04 is {t['TANK_EMPTY_CM']} cm above the water at 0 % (water just covers the
pump, so the pump stays under water and out of the sensor's beam) and {t['TANK_FULL_CM']} cm at 100 %: {usable:.1f} cm,
about {t['TANK_FULL_ML']} mL usable. The level is the median of 5 quick echoes, which helps ignore stray echoes off the
bottle wall, tube and wire. Refill starts at {t['REFILL_START']} % and stops at {t['REFILL_STOP']} %, also while the
sprinkler sprays; it stops and retries later if the level does not rise within 90 s.</li>
<li><b>Standalone.</b> Calibration is in the code and in the ESP32's flash, so the system runs from the powerbank
without a Serial Monitor.</li>
</ul>

<div class="wide"><h2 id="schem">3. Schematic diagram</h2>
<div class="fig">{schem}</div>
<p class="cap">Figure 2. Circuit schematic (also included as <code>schematic.svg</code> and <code>schematic.png</code>,
which can be zoomed in).</p></div>
<div class="kp"><h3>Pin map</h3>
<table><tr><th>ESP32 pin</th><th>Connected to</th><th>Type</th></tr>{pin_rows}</table></div>

<h2 id="behave">4. How the system behaves</h2>
<div class="kp"><h3>Fire classes (fire-class LED, LCD row 4, sprinkler volume)</h3>
<table><tr><th>Class</th><th>LED</th><th>From</th><th>Water per spray</th></tr>
<tr><td><b>NONE</b></td><td>{sw('off')}</td><td>no flame, no fire heat</td><td>0</td></tr>{cls_rows}</table></div>
<div class="kp"><h3>Indicators</h3>
<table><tr><th>LED</th><th>States</th></tr>
<tr><td>Sprinkler pump</td><td>{sw('blue')} standby &nbsp; {sw('green')} spraying</td></tr>
<tr><td>Refill pump</td><td>off when not refilling; while refilling {sw('red')} up to 1/3 &nbsp; {sw('blue')} up to 2/3 &nbsp; {sw('green')} nearly full</td></tr>
<tr><td>Tank level</td><td>{sw('red')} empty (≤ 5 %) &nbsp; {sw('orange')} almost empty (&lt; 35 %) &nbsp; {sw('blue')} half (&lt; 65 %) &nbsp; {sw('green')} full</td></tr>
<tr><td>Fume sensor</td><td>{sw('green')} normal &nbsp; {sw('orange')} gas &nbsp; {sw('red')} fire</td></tr>
<tr><td>Buzzer</td><td>fast beeps for a flame or MODERATE and above, slow beeps for gas</td></tr></table></div>
<div class="kp"><h3>LCD (20×4)</h3>
<table><tr><th>Row</th><th>Shows</th><th>Example</th></tr>
<tr><td>1</td><td>sprinkler and refill pump states, flame-sensor activity</td><td><code>SPR:ON  REF:OFF F64%</code></td></tr>
<tr><td>2</td><td>tank level and its name</td><td><code>TANK:72% HALF</code></td></tr>
<tr><td>3</td><td>temperature, humidity, state (OK / GAS / HOT / FIRE / WARMUP)</td><td><code>T:58C H:41% FIRE</code></td></tr>
<tr><td>4</td><td>fire class and volume; with no fire it rotates the class, the water volume and the last fire's
temperatures before &gt; during (peak) &gt; after</td><td><code>FIRE:HIGH 90mL</code>, <code>WATER:223/{t['TANK_FULL_ML']}mL</code>,
<code>T:28&gt;60&gt;29C 90mL</code></td></tr></table></div>

<h2 id="sim">5. Simulation and testing</h2>
<p><b>Simulator.</b> The circuit was designed and tested in our own browser simulator, the Fire Guard Workbench
(<a href="https://fire-guard-workbench.vercel.app">fire-guard-workbench.vercel.app</a>). The real ESP32 sketch is
translated and run against a simulated circuit with every part wired pin to pin: DHT22, MQ-2, flame sensor, HC-SR04,
relay, pumps, LCD, PCA9685 and RGB LEDs. A modelled fire, gas leak and water tank stand in for what a simulator
cannot have. A live electrical check flags shorts, 5 V on a GPIO, missing grounds and swapped I2C lines.</p>
<p><b>Automated tests.</b> The simulator's self-tests pass: the workshop scenarios (fire, gas, refill, LEDs,
LCD, buzzer), the HC-SR04, calibration, real-world faults (pump noise, missing relay jumper, siphoning) and the C++
translation. The Criteria page checks each criterion of this brief for the main sketch and the dry-test sketch.</p>
<p><b>Hardware tests.</b> Before the water tank was ready the real board ran <code>fire_guard_dry_test.ino</code>
through 15 test cases (lighter flame, unlit lighter gas, heat steps, tank levels, refill, the fire report). The main
sketch was then calibrated on the real tank.</p>
<p><b>Video.</b> <code>fire-guard-demo.webm</code> shows the simulation step by step; add the recording of the
real-build tests to the same GDrive folder.</p>

<div class="kp"><h2 id="limits">6. Limitations</h2>
<ul>
<li>The tank level and water volume (mL) are estimates, worked out from the measured distances and the bottle's
size. The bottle is not a perfect cylinder, so the numbers may be off by some millilitres.</li>
<li>The ultrasonic sensor (HC-SR04) may give changing readings while the tank is refilling or the water is moving,
and an echo off the bottle wall, the tube or the wire can still cause a wrong reading now and then.</li>
<li>The sprayed volume is estimated from how long the pump runs and a measured flow of {t['PUMP_ML_PER_S']} mL/s. The real
flow can change with the battery level and the tube. Every spray lasts at least 3 s, so the smallest classes may
spray more than their listed volume.</li>
<li>The fire class comes from the DHT22 temperature only. The DHT22 is slow to react, so the class may be lower than
the actual fire, mostly at the start.</li>
<li>The flame sensor only says flame or no flame, and strong sunlight or other heat sources may set it off.</li>
<li>The MQ-2 needs time to warm up, and its ppm value is a rough estimate.</li>
<li>Pump noise can sometimes disturb the DHT22, the LCD or the LEDs. The sketch retries and refreshes them, but a
wrong value may show for a moment.</li>
<li>The simulator is a simplified model, so the real build may behave a little differently.</li>
<li>This is a small school prototype, not a certified fire safety system.</li>
</ul></div>

<h2 id="files">7. GDrive contents</h2>
<table><tr><th>File</th><th>What it is</th></tr>
<tr><td><code>Fire_Guard_Documentation.html</code> (or the PDF printed from it)</td><td>This document</td></tr>
<tr><td><code>schematic.svg</code>, <code>schematic.png</code></td><td>Schematic diagram (zoom in to read the small labels)</td></tr>
<tr><td><code>source/fire_guard_main.ino</code></td><td>Main sketch (tank with water)</td></tr>
<tr><td><code>source/fire_guard_dry_test.ino</code></td><td>Dry-test sketch (hardware test without water)</td></tr>
<tr><td><code>fire-guard-demo.webm</code> (from the project's <code>media</code> folder)</td><td>Video of the simulation</td></tr>
<tr><td>(your recording)</td><td>Video of the real-build testing</td></tr></table>
<p>Board: ESP32 Dev Module. Libraries: LiquidCrystal I2C, Adafruit PWM Servo Driver. The DHT22 is read by the sketch
itself (readDHT22, no library).</p>

<h2 id="code" class="pb">8. Source code: main sketch</h2>
<pre>{html.escape(main_code)}</pre>
<h2 class="pb">Appendix: dry-test sketch</h2>
<pre>{html.escape(dry_code)}</pre>
</main></body></html>
"""


def main():
    os.makedirs(os.path.join(OUT, 'source'), exist_ok=True)
    schem, arch = schematic(), architecture()
    main_code = main_sketch()
    dry_code = open(os.path.join(ROOT, 'hardware-tests', 'fire_guard_dry_test.ino'), encoding='utf-8').read().replace('\r\n', '\n')
    with open(os.path.join(OUT, 'schematic.svg'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(schem)
    with open(os.path.join(OUT, 'source', 'fire_guard_main.ino'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(main_code)
    with open(os.path.join(OUT, 'source', 'fire_guard_dry_test.ino'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(dry_code)
    with open(os.path.join(OUT, 'Fire_Guard_Documentation.html'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(page(schem, arch, main_code, dry_code))
    print('wrote', OUT)


if __name__ == '__main__':
    main()
