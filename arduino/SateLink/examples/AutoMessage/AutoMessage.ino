#include <SateLink.h>
#ifndef BINARY_MODE
#define BINARY_MODE 0
#endif

void setup() {
  Serial.begin(115200);
  Telemetry.begin(Serial, BINARY_MODE);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  float temperature = 26.31f, pressure = 1013.2f, humidity = 65.42f;
  Telemetry.print("$Science,");
  Telemetry.print(temperature, 2);
  Telemetry.print(",");
  Telemetry.print(pressure, 1);
  Telemetry.print(",");
  Telemetry.println(humidity, 2);
  digitalWrite(LED_BUILTIN, Telemetry.errors() ? HIGH : LOW);
  delay(100);
}
