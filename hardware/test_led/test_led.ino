// 最简单的测试：让所有灯亮红色
#include <FastLED.h>

#define DATA_PIN   14
#define CLOCK_PIN  13
#define NUM_LEDS   9

CRGB leds[NUM_LEDS];

void setup() {
  Serial.begin(115200);
  FastLED.addLeds<APA102, DATA_PIN, CLOCK_PIN, BGR>(leds, NUM_LEDS);
  FastLED.setBrightness(255);

  // 全部亮红色
  fill_solid(leds, NUM_LEDS, CRGB::Red);
  FastLED.show();
  Serial.println("已发送红色信号");
}

void loop() {}
