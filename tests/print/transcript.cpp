#include <SateLink.h>
#include <cassert>
#include <cstdio>
#include <string>
uint32_t tick=0xffffff90;
struct Device: Print {
  using Print::write;
  size_t write(uint8_t b) override {return putchar(b)!=EOF;}
} port;
int main(int argc,char **argv) {
  assert(Telemetry.begin(port,argc>1));
  if(argc>2) assert(Telemetry.groupLines());
  for(const char *sentence : {"$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47",
      "$GNRMC,091500.000,A,2259.700,N,12012.000,E,0.0,1.2,020126,,,A*2B",
      "$GPRMC,,V,,,,,,,,,,*00","$GNGGA,000001,,,,,0,00,99.99,,,,,,*00",
      "$ADC,001,0.00,,NA,-0.0,003", "PONG","", "空白  🛰"}) {
    assert(Telemetry.println(sentence)); tick+=80;
  }
  Telemetry.print("GPS,");Telemetry.print(22.99,6);Telemetry.print(',');
  Telemetry.println(120.21,6);
  Telemetry.print("Temperature: ");Telemetry.print(26.31,2);Telemetry.println(" C");
  Telemetry.print("0x");Telemetry.println(0xAB,16);
  Telemetry.print("$Hello,");Telemetry.println("world");
  Telemetry.print("$Mix,");Telemetry.print(-0.125,3);Telemetry.println(" °C");
  Telemetry.printf("Accel(g) X=%.3f Y=%.3f Z=%.3f\n",1.,-0.125,2.);
  Telemetry.printf("%0300d\n",1);
  Telemetry.println(std::string(550,'a')+"🌎");
  for(char c:std::string("x,1,2\r\n")) Telemetry.print(c);
  Telemetry.println("$CSV,-0.000,1,23.456");
  Telemetry.println("$CSV,10.000,2,23.457");
  Telemetry.println("$CSV,01,2,,NA");
  Telemetry.print("$NaN,");Telemetry.println(NAN,2);
  Telemetry.print("$Fine,");Telemetry.println(1.,10);
  Telemetry.print("$Wide,");for(int i=0;i<65;i++)Telemetry.print(1);Telemetry.println();
  Telemetry.print("$Wide,");Telemetry.print(std::string(90,'x').c_str());Telemetry.println(42);
  Telemetry.print("$Lab,"); Telemetry.print(-0.0,3);Telemetry.println(11);
  tick+=2000;assert(Telemetry.flush());
  uint8_t raw[]={0,0xff,0x01,'a','\r','\n'};
  assert(Telemetry.write(raw,sizeof raw)==sizeof raw);
  uint32_t seed=17;
  for(int n=1;n<=400;n++) {
    for(int i=0;i<n;i++){seed=1664525u*seed+1013904223u;assert(Telemetry.write(uint8_t(seed>>24)));}
    assert(Telemetry.flush());tick+=137;
  }
  assert(!Telemetry.errors());
}
