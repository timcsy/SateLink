#include <Arduino.h>
#include <SateLinkSignal.h>
// Channel 128 = raw ADC counts. Source 7 = A0. Session 42. Sample at 10 Hz.
// This USB example has no SD card. Archive samples before radio scheduling in flight.
uint32_t sequence = 0;
SateLink::Signal<128> probe(7, 42, sequence, 10);
void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
}
void loop() {
  uint32_t t = millis();
  if (probe.due(t) && !probe.add(Serial, t, {analogRead(A0)}))
    digitalWrite(LED_BUILTIN, HIGH);
  if (!probe.poll(Serial, t)) digitalWrite(LED_BUILTIN, HIGH);
}
