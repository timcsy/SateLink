#include <Arduino.h>
#include <cassert>
#include <chrono>
uint32_t tick;
struct Output: Print {
  bool bench=false,shortWrite=false;
  uint32_t total=0;
  using Print::write;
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
    case 4:
      Telemetry.print("SENSOR,");Telemetry.print(i+1);
      Telemetry.print(",TEMP,");Telemetry.println(26.31,2);break;
    case 5:
      Telemetry.print("$Slow,");Telemetry.println(-12);tick+=4900;break;
  }
  tick+=100;
}
int main(int argc,char**argv){
  setup();
  int profile=atoi(argv[1]);
  Serial.bench=argc>3;
  assert(Telemetry.begin(Serial,atoi(argv[2])));
  const auto t=std::chrono::steady_clock::now();
  int count=Serial.bench?200000:160;
  for(int i=0;i<count;++i) emit(profile==6?i%3:profile,i);
  assert(!Telemetry.errors());
  if(Serial.bench) fprintf(stderr,"%d %s %.1f ns/line %u\n",profile,argv[2],
    std::chrono::duration<double,std::nano>(std::chrono::steady_clock::now()-t).count()/count, Serial.total);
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
}
