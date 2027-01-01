// Teensy 4.1 only. Keep UART waiting out of the measurement.
#include <SateLink.h>
struct Sink : Print {
  uint32_t bytes=0;
  volatile uint32_t check=0;
  bool reply=false;
  uint8_t ack[29]={};
  unsigned cursor=29;
  int available(){return 29-cursor;}
  int read(){return cursor<29 ? ack[cursor++] : -1;}
  using Print::write;
  size_t write(const uint8_t *data,size_t n) override {
    if (reply && n>=29 && data[3]==244) {
      memcpy(ack,data,27);
      ack[3]=245;
      ack[17]=8;
      SateLinkText::detail::seal(ack,27);
      cursor=0;
    }
    return Print::write(data,n);
  }
  size_t write(uint8_t b) override {
    ++bytes;
    check=check*33+b;
    return 1;
  }
} sink;
void measure(bool binary,bool reply=false,bool adc=false) {
  sink.reply=reply; sink.cursor=29;
  Telemetry.begin(sink,binary);
  sink.bytes=0;
  const uint32_t start=ARM_DWT_CYCCNT;
  for (int i=0;i<10000;++i) {
    if (adc) {
      Telemetry.print("$ADCx,");
      uint32_t seed=0x9e3779b9U*(i+1);
      for (int j=0;j<12;++j) {
        seed=1664525U*seed+1013904223U;
        if (j) Telemetry.print(",");
        Telemetry.print(2000+j*7+int(seed>>27));
      }
      Telemetry.println();
      continue;
    }
    Telemetry.print("$Science,");
    Telemetry.print(26.31f+(i%100)*0.01f,2);
    Telemetry.print(",");
    Telemetry.print(1013.2f,1);
    Telemetry.print(",");
    Telemetry.println(65.42f,2);
  }
  Telemetry.flush();
  uint32_t cycles=ARM_DWT_CYCCNT-start;
  Serial.printf("binary=%d ack=%d adc=%d cycles/line=%.2f bytes/line=%.2f errors=%lu\r\n",
    binary,reply,adc,cycles/10000.,sink.bytes/10000.,(unsigned long)Telemetry.errors());
}
void setup() {
  Serial.begin(115200);
  while (!Serial && millis()<5000) {}
  ARM_DEMCR |= ARM_DEMCR_TRCENA;
  ARM_DWT_CTRL |= ARM_DWT_CTRL_CYCCNTENA;
}
void loop() {
  measure(false);
  measure(true);
  measure(true,true);
  measure(true,true,true);
  delay(3000);
}
