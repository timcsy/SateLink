// Run the shipped sketch without calling Telemetry.begin from the harness.
#include <Arduino.h>
#include <cassert>
uint32_t tick;
struct Port : Print {
  void begin(int baud) { assert(baud == 115200); }
  using Print::write;
  size_t write(uint8_t b) override { return putchar(b) != EOF; }
  int available() { return tick >= 100 && !feof(stdin); }
  int read() { return getchar(); }
} Serial;
enum { LED_BUILTIN, OUTPUT, HIGH, LOW };
void pinMode(int,int) {}
void digitalWrite(int,int value) { assert(value == LOW); }
void delay(int ms) { tick += ms; }
#include "../../arduino/SateLink/examples/AutoMessage/AutoMessage.ino"
int main() {
  setup();
  for (int i=0; i<1800; ++i) loop();
  assert(Telemetry.flush());
  assert(!Telemetry.errors());
}
