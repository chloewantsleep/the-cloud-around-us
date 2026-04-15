# Depth of the Clouds

**Final project for *Depths of the Cloud: Architecture and Data Ecologies in the AI Era***
Harvard Graduate School of Design, Spring 2026

---

## What is this?

*Depth of the Clouds* is an interactive desktop piece that makes the invisible cost of AI use physically felt — through your own screen and a companion physical object.

Every message you send to a language model consumes compute, energy, and memory. This project renders that accumulating "debt" as a sensory experience: the more tokens you spend in conversation with the AI, the darker and blurrier your screen becomes. The interface degrades in real time as you use it.

A physical sculpture responds in parallel. An LED strip and a motor reflect the same debt level: when usage is low, the lights glow warm and bright and the motor hums at full speed. As usage climbs, the light dims and the motor slows — until, at the highest debt, both go nearly silent.

The only way to restore clarity is to fight back — literally. Shout at your computer, or slam the desk. The microphone measures your voice; the accelerometer measures the physical shock. Either one pushes the screen back toward clear. But stop, and the blur slowly creeps back.

---

## How it works

```
index.html                  main interface — open via http://localhost:3001 in Chrome
server.js                   local bridge — IMU streaming, system sensors, serial relay
package.json                dependencies: node-hid, ws
esp32_led_ai_usage/         ESP32 sketch — controls LED strip + motor via serial
```

### Setup

```bash
npm install
node server.js
# open http://localhost:3001 in Chrome
```

**Optional system tools** (for brightness + temperature readings):
```bash
brew install brightness
brew install osx-cpu-temp
```

### ESP32 physical object

Hardware:
- ESP32 dev board
- WS2812B LED strip — data pin D14
- DC motor + IRF520 MOSFET driver — PWM pin D23

Upload `esp32_led_ai_usage/esp32_led_ai_usage.ino` via Arduino IDE, then connect the ESP32 via USB.

In the browser, open the **DEMO MODE** panel and click **ESP32** to connect directly via Web Serial (Chrome only). The browser talks to the ESP32 without any server in between.

### Sensors

| Sensor | What it does |
|---|---|
| Microphone | Listens continuously — loud sound reduces blur |
| IMU / accelerometer | Detects physical jolts — slamming the desk clears the screen |
| ESP32 LED strip | Brightness reflects current debt — bright = low usage, dim = high usage |
| ESP32 motor | Speed reflects current debt — fast = low usage, slow/stopped = high usage |
| System bridge (port 3001) | Reads volume, screen brightness, CPU temp |
| WebSocket (port 3002) | Streams real-time IMU data at ~30fps |

### The demo slider

The **DEMO MODE** panel contains a slider that sets the debt level directly — from low (lights bright, motor fast, screen clear) to high (lights dim, motor stopped, screen blurred). Useful for demonstration without needing to accumulate an actual token count.

Slider → ESP32 mapping:

| Slider | LED brightness | Motor speed |
|--------|---------------|-------------|
| LOW (0) | 255 — full bright | 255 — full speed |
| MID (50) | ~137 | ~127 |
| HIGH (100) | 20 — near off | 0 — stopped |

---

## Concept

The course *Depths of the Cloud* asks us to reckon with the material costs of computation that cloud infrastructure usually hides: energy, water, extraction, heat. AI tools in particular present a seamless, weightless interface over infrastructure that is anything but.

This project refuses that seamlessness. It ties the cost of AI use directly to the legibility of the tool itself. The screen — the primary interface between architect and design software — becomes the site of consequence. A physical object makes that cost tangible in a second register: light and motion that visibly decay as usage accumulates.

Clarity is not a given. It must be actively maintained, or won through noise and force.

The interaction is deliberately exhausting. Continuous shouting or slamming is not a sustainable way to work. That is the point.

---

## Course

[Depths of the Cloud: Architecture and Data Ecologies in the AI Era](https://www.gsd.harvard.edu/course/depths-of-the-cloud-architecture-and-data-ecologies-in-the-ai-era-spring-2026/)
Harvard GSD, Spring 2026
