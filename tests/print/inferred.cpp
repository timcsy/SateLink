#include <SateLink.h>
#include <cassert>
#include <cstdio>
uint32_t tick=0xfffff110;
struct Radio:Print {
  using Print::write;
  size_t write(uint8_t c) override {return putchar(c)!=EOF;}
} radio;
int main(int argc,char**) {
  assert(Telemetry.begin(radio,argc>1));
  for(int i=0;i<1200;i++,tick+=50) {
    int v=i<300 ? 1000000+i : i<600 ? 20000+(i%2)*255 : i<900 ? 1+i%2 : 500000+99*i;
    Telemetry.print("Raw sensor = ");
    Telemetry.print(v);
    Telemetry.print(" | volts = ");
    Telemetry.println(-0.0,3);
    assert(Telemetry.poll());
  }
  for(int i=0;i<80;i++,tick+=70) {
    assert(Telemetry.printf("AX:%03d\tAY:%.3f\tAZ:%.3f\n",i,-0.0,i*.001));
    assert(Telemetry.poll());
  }
  for(int i=0;i<8;i++,tick+=70) {
    Telemetry.println("Reading: -001.2300, +0.00  999999999999999999");
    Telemetry.println("No value NA");
    Telemetry.println("Non-ASCII 測試 12.34");
  }
  assert(Telemetry.flush() && !Telemetry.errors());
}
