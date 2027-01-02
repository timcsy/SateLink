#include <SateLink.h>
#include <chrono>
#include <cstdio>
#include <cassert>
uint32_t tick;
struct Sink:Print {
  unsigned bytes=0, hash=0;
  using Print::write;
  size_t write(uint8_t c) override { ++bytes;hash=33*hash+c;return 1; }
} sink;
int main() {
  const unsigned count=100000;
  printf("Channel=%zu\n",sizeof(Telemetry));
  for(int mode=0; mode<4;mode++){
    bool binary=mode!=0;
    assert(Telemetry.begin(sink,binary));
    sink.hash=sink.bytes=0;
    const auto start=std::chrono::steady_clock::now();
    for(unsigned i=0;i<count;++i){
      tick+=1000;
      if(mode<2) {
        Telemetry.print(SATELINK_PREFIX);Telemetry.print(i);
        Telemetry.print(",TEMP,");Telemetry.println(26.31,2);
      } else if(mode==2){
        Telemetry.print("$Lab,");Telemetry.print(i);Telemetry.print(",");
        Telemetry.println(26.31,2);
      } else {
        Telemetry.println("$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47");
      }
    }
    assert(Telemetry.flush());
    const double ns=std::chrono::duration<double,std::nano>(std::chrono::steady_clock::now()-start).count()/count;
    printf("%d %.2f %u %u %u\n",mode,ns,sink.bytes,sink.hash,Telemetry.errors());
  }
}
