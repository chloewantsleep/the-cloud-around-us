#define MOTOR_PIN 23

void setup() {
  Serial.begin(115200);
  ledcAttach(MOTOR_PIN, 5000, 8);  // 引脚, 5kHz, 8位精度
  Serial.println("电机测试开始...");
}

void loop() {
  ledcWrite(MOTOR_PIN, 255);  // 全速
  Serial.println("全速");
  delay(2000);

  ledcWrite(MOTOR_PIN, 0);    // 停止
  Serial.println("停止");
  delay(2000);
}
