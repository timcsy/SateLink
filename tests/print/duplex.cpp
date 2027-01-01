// A deterministic simulated clock and UART. ACK bytes come from the WASM receiver.
#define SL_STEP
#include "fixture.cpp"
#include <iostream>
#include <deque>
#include <vector>
struct Duplex: Print {
  std::vector<uint8_t> tx;
  std::deque<uint8_t> rx;
  using Print::write;
  size_t write(uint8_t b) override {tx.push_back(b);return 1;}
  int available(){return rx.size();}
  int read(){int v=rx.front();rx.pop_front();return v;}
} radio;
int main(){
  assert(Telemetry.begin(radio,true));
  uint32_t now;
  int profile,index;
  std::string bytes;
  while (std::cin>>now>>profile>>index>>bytes) {
    tick=now;
    if(bytes!="-") for(size_t i=0;i<bytes.size();i+=2)
      radio.rx.push_back(std::stoul(bytes.substr(i,2),nullptr,16));
    if(profile>=0) emit(profile,index);
    else if(profile==-1) assert(Telemetry.poll());
    else if(profile==-2) assert(Telemetry.flush());
    else if(profile==-3) assert(Telemetry.begin(radio,true,SateLinkText::SequencedTemperature,18,index));
    assert(!Telemetry.errors());
    printf("%d ",int(Telemetry.schemaState()));
    for(auto v:radio.tx) printf("%02x",v);
    printf("\n");fflush(stdout);
    radio.tx.clear();
  }
  return 0;
}
