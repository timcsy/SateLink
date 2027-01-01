#include <Arduino.h>
#include <cassert>
#include <cstdlib>
#include <chrono>
uint32_t tick;
struct Output: Print {
  bool bench=false,shortWrite=false;
  uint32_t total=0;
  bool trace=false;
  size_t write(const uint8_t *p,size_t n) override {
    if(trace && n>=21 && p[0]=='S' && p[1]=='L') fprintf(stderr,"%u\n",tick);
    return Print::write(p,n);
  }
  size_t write(uint8_t b) override {
    if (shortWrite) return 0;
    total=total*33+b;
    if (!bench) putchar(b);
    return 1;
  }
  void begin(int) {}
} Serial;
enum {LED_BUILTIN,OUTPUT,HIGH,LOW};
void pinMode(int,int){}
void digitalWrite(int,int){}
void delay(int n){tick+=n;}
#include "../../arduino/SateLink/examples/AutoMessage/AutoMessage.ino"
void emit(int profile,int i) {
  switch(profile) {
    case 0:loop();return;
    case 1:
      Telemetry.print("$Lab,T=");
      Telemetry.print(-0.001,2);
      Telemetry.print(",P=");
      Telemetry.print(1013.05,3);
      Telemetry.print(';');
      Telemetry.print(i-40);
      Telemetry.println(" Pa");break;
    case 2:
      Telemetry.print("$Lab,T=");
      Telemetry.println(i/8.0,3);break;
    case 3:
      Telemetry.print("$Motion,");
      for(int j=0;j<9;++j){
        Telemetry.print((i+j-80)/8.,3);
        Telemetry.print(',');
      }
      Telemetry.println(4294967295UL);break;
    case 7:
      Telemetry.print("$Jump,");
      Telemetry.print(i%2 ? -31:17);
      Telemetry.print(",");
      Telemetry.println(i%2 ? 63:-53);break;
    case 8:
      Telemetry.print("$Drift,");
      Telemetry.print(26.+(i%17)/100.,2);
      Telemetry.print(",");
      Telemetry.print(1013.2-i/10.,1);
      Telemetry.print(",");
      Telemetry.println(65.42+i/100.,2);break;
    case 22: case 23: case 24: {
      uint32_t seed=1664525U*(0x9e3779b9U*(i+1))+1013904223U;
      Telemetry.print("$Single,");
      Telemetry.println(2000+int(profile==22 ? (seed>>27) : profile==23 ? ((i%2)*255) : (seed>>29)));
      break;
    }
    case 16: case 17: case 18: case 19: case 20: {
      // 12 bounded channels, deterministic noise, rare spikes and sign changes.
      Telemetry.print("$ADCx,");
      uint32_t seed=0x9e3779b9U*(i+1);
      for (int j=0;j<12;++j) {
        seed=1664525U*seed+1013904223U;
        int x=2000+j*7;
        switch(profile) {
          case 22: case 23: case 24: {
      uint32_t seed=1664525U*(0x9e3779b9U*(i+1))+1013904223U;
      Telemetry.print("$Single,");
      Telemetry.println(2000+int(profile==22 ? (seed>>27) : profile==23 ? ((i%2)*255) : (seed>>29)));
      break;
    }
    case 16: x+=(i+j)%2?255:0; break;
          case 17: x+=seed>>27; break;
          case 18: x=seed>>20; break;
          case 19: x+=seed>>29; if ((i+j)%113==0) x=4095; break;
          case 20: x=int(seed>>24)-128; break;
        }
        if (j) Telemetry.print(",");
        Telemetry.print(x);
      }
      Telemetry.println();break;
    }
    case 21:
      Telemetry.print("$Edge,");
      Telemetry.print(i%2 ? -0.001:0.001,2);
      Telemetry.print(",");
      Telemetry.print(i%2 ? -1000255L:-1000000L);
      Telemetry.print(",");
      Telemetry.println(i%2 ? 255:0);break;
    case 14:
      Telemetry.print("$Science,Temperature,Pressure,Humidity,Acceleration,Velocity,");
      Telemetry.println(i);break;
    case 15:
      Telemetry.print("$12345678901234567890123456789012345678901234567890123456789012345678901234567");
      Telemetry.println(i);break;
    case 9:
      Telemetry.print("$Wide,");
      for(int j=0;j<14;j++) Telemetry.print(100000000UL+i+j);
      Telemetry.println();break;
    case 10:
      Telemetry.print("$Extreme,");
      Telemetry.print(i%2 ? 9223372036854775807UL:0UL);
      Telemetry.print(",");
      Telemetry.println(i%2 ? -0.001:0.001,2);break;
    case 11:
      Telemetry.print("$Step,");
      Telemetry.print(1000000L+i*60);
      Telemetry.print(",");
      Telemetry.println(43700000L-i*55);
      tick+=i%7;
      break;
    case 12:
      Telemetry.print("$Mix,");
      for(int j=0;j<8;j++) {
        int val=(int)((uint32_t(i*37+j)*2654435761u)>>20)-2048;
        Telemetry.print(val); Telemetry.print(',');
      }
      Telemetry.println(i%2 ? -0.001:0.001,2);
      tick+=i%5; break;
    case 4:
      Telemetry.print("SENSOR,");Telemetry.print(i+1);
      Telemetry.print(",TEMP,");Telemetry.println(26.31,2);break;
    case 5:
      Telemetry.print("$Slow,");Telemetry.println(-12);tick+=4900;break;
  }
  tick+=100;
}
#ifndef SL_STEP
int main(int argc,char**argv){
  setup();
  int profile=atoi(argv[1]);
  Serial.bench=argc>3;
  assert(Telemetry.begin(Serial,atoi(argv[2])));
  if (profile==11) tick=UINT32_MAX-220;
  Serial.trace=getenv("TRACE_SL")!=nullptr;
  const auto t=std::chrono::steady_clock::now();
  int count=Serial.bench ? 200000 : (getenv("SL_LONG") ? 1800 : 160);
  for(int i=0;i<count;++i) emit(profile==6 ? i%3 : profile==13 ? (i<71 ? 8:0) : profile,i);
  assert(Telemetry.flush());
  assert(!Telemetry.errors());
  if(Serial.bench) fprintf(stderr,"%d %s %.1f ns/line %u\n",profile,argv[2],
    std::chrono::duration<double,std::nano>(std::chrono::steady_clock::now()-t).count()/count, Serial.total);
  Serial.trace=false;
  Serial.bench=true;
  assert(Telemetry.begin(Serial,true));
  Telemetry.print("$A,");assert(!Telemetry.println(NAN,2));
  Telemetry.print("$A,");assert(!Telemetry.println(1.,10));
  Telemetry.print("$A,");Telemetry.print(std::string(80,'x').c_str());assert(!Telemetry.println(1));
  Telemetry.print("$A,");for (int i=0;i<65;++i) Telemetry.print(1);
  assert(!Telemetry.println());
  Serial.shortWrite=true;
  Telemetry.print("$A,");assert(!Telemetry.println(1));
  Serial.shortWrite=false;
  Telemetry.print("$A,");assert(Telemetry.println(2));
  assert(Telemetry.errors()==5);
#if SATELINK_SCHEMA_BATCH
  assert(Telemetry.begin(Serial,true));
  emit(0,0); emit(0,1);
  assert(Telemetry.status()==SateLinkText::Buffered);
  tick+=199;
  assert(Telemetry.poll() && Telemetry.status()==SateLinkText::Buffered);
  ++tick;
  Serial.shortWrite=true;
  assert(!Telemetry.poll());
  Serial.shortWrite=false;
  assert(Telemetry.flush() && Telemetry.status()==SateLinkText::Sent);
  assert(Telemetry.errors()==1);
  emit(0,0);emit(0,1);emit(2,2);
  assert(Telemetry.status()==SateLinkText::Sent);
#endif
}
#endif
