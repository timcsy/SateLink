// Host-only timing, including normal print calls, batching and UART checksum.
#define main duplex_main
#include "duplex.cpp"
#undef main
int main() {
  for (int run=0;run<9;run++) {
    tick=0;
    assert(Telemetry.begin(radio,true));
    emit(8,0);
    uint8_t ack[29];
    memcpy(ack,radio.tx.data(),27);
    ack[3]=245;ack[17]=8;
    SateLinkText::detail::seal(ack,27);
    radio.rx.insert(radio.rx.end(),ack,ack+29);
    tick=90;
    assert(Telemetry.poll());
    assert(int(Telemetry.schemaState())==2);
    unsigned long bytes=0;
    auto start=std::chrono::steady_clock::now();
    for(int i=1;i<=200000;i++) {
      radio.tx.clear();
      tick=i*100;
      emit(8,i%1000);
      bytes+=radio.tx.size();
    }
    assert(Telemetry.flush());
    auto ns=std::chrono::duration_cast<std::chrono::nanoseconds>(
      std::chrono::steady_clock::now()-start).count();
    printf("%.1f %lu\n",ns/200000.,bytes);
    radio.tx.clear();
  }
}
