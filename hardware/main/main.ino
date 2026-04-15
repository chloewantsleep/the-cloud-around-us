/*
 * The Home of Clouds — ESP32 LED + Motor Controller
 *
 * 接收来自 HTML slider 的值 (0–100) via Serial:
 *   slider LOW  (0)  → 灯最亮 + 马达最快
 *   slider HIGH (100)→ 灯最暗 + 马达停止
 *
 * 通过 server.js 桥接：
 *   HTML slider → POST /esp32 → server.js → Serial → ESP32
 *
 * 硬件：ESP32 + WS2812B LED 灯带 + IRF520 模块 + DC 电机
 * 依赖库：FastLED（在 Arduino IDE 的库管理器中安装）
 */

#include <FastLED.h>

// ─── 硬件配置 ──────────────────────────────────────────────
#define DATA_PIN    14      // LED DIN 接 D14
#define NUM_LEDS    10
#define LED_TYPE    WS2812B
#define COLOR_ORDER GRB

#define MOTOR_PIN   23      // IRF520 SIG 接 D23

CRGB leds[NUM_LEDS];

// ─── LED 配置 ───────────────────────────────────────────────
const CRGB    BASE_COLOR  = CRGB(255, 160, 20);   // 暖黄色
const uint8_t LED_MAX     = 255;  // slider=0 时最亮
const uint8_t LED_MIN     = 20;   // slider=100 时最暗

// ─── 状态变量 ───────────────────────────────────────────────
uint8_t targetBrightness  = LED_MAX;
uint8_t targetMotorSpeed  = 255;
uint8_t currentBrightness = LED_MAX;
uint8_t currentMotorSpeed = 255;
String  inputBuffer       = "";

// ═══════════════════════════════════════════════════════════
//  从 Serial 读取 slider 值（0–100），更新目标亮度和马达速度
// ═══════════════════════════════════════════════════════════
void readSerialSlider() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (inputBuffer.length() > 0) {
        int val = constrain(inputBuffer.toInt(), 0, 100);
        // slider 0 → LED最亮(255) + 马达最快(255)
        // slider 100 → LED最暗(20) + 马达停止(0)
        targetBrightness = map(val, 0, 100, LED_MAX, LED_MIN);
        targetMotorSpeed = map(val, 0, 100, 255, 0);
        Serial.print("[OK] slider="); Serial.print(val);
        Serial.print("  LED→"); Serial.print(targetBrightness);
        Serial.print("  motor→"); Serial.println(targetMotorSpeed);
        inputBuffer = "";
      }
    } else {
      inputBuffer += c;
      if (inputBuffer.length() > 8) inputBuffer = "";
    }
  }
}

// ═══════════════════════════════════════════════════════════
//  LED 渐变
// ═══════════════════════════════════════════════════════════
void fadeLedTo(uint8_t target, uint8_t step = 4) {
  if (currentBrightness == target) return;
  if (currentBrightness < target)
    currentBrightness = min((int)currentBrightness + step, (int)target);
  else
    currentBrightness = max((int)currentBrightness - step, (int)target);

  CRGB color = BASE_COLOR;
  color.nscale8(currentBrightness);
  fill_solid(leds, NUM_LEDS, color);
  FastLED.show();
}

// ═══════════════════════════════════════════════════════════
//  马达渐变
// ═══════════════════════════════════════════════════════════
void fadeMotorTo(uint8_t target, uint8_t step = 4) {
  if (currentMotorSpeed == target) return;
  if (currentMotorSpeed < target)
    currentMotorSpeed = min((int)currentMotorSpeed + step, (int)target);
  else
    currentMotorSpeed = max((int)currentMotorSpeed - step, (int)target);

  ledcWrite(MOTOR_PIN, currentMotorSpeed);
}

// ═══════════════════════════════════════════════════════════
//  Setup & Loop
// ═══════════════════════════════════════════════════════════
void setup() {
  Serial.begin(115200);
  Serial.println("=== The Home of Clouds ===");
  Serial.println("Send slider value 0-100 (e.g. \"50\\n\")");
  Serial.println("  0   = LED max bright + motor max");
  Serial.println("  100 = LED dim        + motor stopped");

  // LED 初始化
  FastLED.addLeds<LED_TYPE, DATA_PIN, COLOR_ORDER>(leds, NUM_LEDS)
    .setCorrection(TypicalLEDStrip);
  FastLED.setBrightness(255);

  // 马达初始化
  ledcAttach(MOTOR_PIN, 5000, 8);
  ledcWrite(MOTOR_PIN, 0);

  // 开机动画：从暗到亮
  for (int b = 0; b <= 255; b += 5) {
    CRGB color = BASE_COLOR;
    color.nscale8(b);
    fill_solid(leds, NUM_LEDS, color);
    FastLED.show();
    delay(8);
  }

  Serial.println("[OK] 初始化完成，等待 slider 指令...\n");
}

void loop() {
  readSerialSlider();
  fadeLedTo(targetBrightness);
  fadeMotorTo(targetMotorSpeed);
  delay(10);
}
