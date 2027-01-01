// Include the identical workload for both the baseline and the current build.
#define SL_STEP
#include "fixture.cpp"
struct Link:Output {
  bool reply=false;
  uint8_t ack[29]={};
  int cursor=29;
  using Output::write;
  int available() {return 29-cursor;}
  int read() {return cursor<29 ? ack[cursor++] : -1;}
  size_t write(const uint8_t *b,size_t n) override {
    if(reply && n>=29 && b[3]==244) {
      memcpy(ack,b,27);ack[3]=245;ack[17]=8;cursor=0;
      SateLinkText::detail::seal(ack,27);
    }
    return Output::write(b,n);
  }
};
int main(int argc,char **argv){
  Link port;
  port.bench=true;
  port.reply=argc>1;
  assert(Telemetry.begin(port,true));
  int profile=argc>2 ? atoi(argv[2]):8;
  const auto start=std::chrono::steady_clock::now();
  for(int i=0;i<200000;i++) emit(profile,i%160);
  assert(Telemetry.flush());
  assert(!Telemetry.errors());
  printf("%.1f %u\n",std::chrono::duration<double,std::nano>(std::chrono::steady_clock::now()-start).count()/200000,port.total);
}
