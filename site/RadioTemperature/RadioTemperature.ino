// Teensy 4.1 + DS18B20 on pin 2. Connect the radio only after approval.
// USB always logs text. BINARY_MODE changes Serial2 only.
#include <OneWire.h>
#include <DallasTemperature.h>
#include <SateLink.h>
#define BINARY_MODE 0

OneWire bus(2);
DallasTemperature probe(&bus);
uint32_t seq = 1;

void setup() {
  Serial.begin(115200);
  Serial2.begin(9600, SERIAL_8N1);
  Telemetry.begin(Serial2, BINARY_MODE);
  probe.begin();
  probe.setWaitForConversion(true);
}

void loop() {
  probe.requestTemperatures();
  float c = probe.getTempCByIndex(0);
  bool valid = c != DEVICE_DISCONNECTED_C && c >= -55 && c <= 125;

  Serial.print("SENSOR,");
  Serial.print(seq);
  Serial.print(",TEMP,");
  if (valid) Serial.println(c, 2);
  else Serial.println("NA");

  Telemetry.print("SENSOR,");
  Telemetry.print(seq);
  Telemetry.print(",TEMP,");
  if (valid) Telemetry.println(c, 2);
  else Telemetry.println("NA");

  ++seq;
  delay(1000);
}
