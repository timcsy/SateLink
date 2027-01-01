#include <TemperatureBatch.h>
#include <Downlink.h>
#include <cassert>
#include <cstdio>
using namespace SateLinkText;
struct Port {
  FILE* f;
  size_t write(const uint8_t* p,size_t n){return fwrite(p,1,n,f);}
};
struct Broken {size_t write(const uint8_t*,size_t n){return n-1;}};
int main(){
  Broken file;
  SateLink::RawLog<Broken> log(file,1);
  assert(!log.record(33,10,SateLink::Altitude{100})&&!log.good()&&log.count()==0);
  Port p{fopen("edges.bin","wb")};assert(p.f);
  uint32_t id=0,seq=0;
  for(int n=2;n<=32;n++)for(int mode=0;mode<4;mode++)for(int variant=0;variant<24;variant++){
    TemperatureBatch<32> batch(18,++id,seq,65535);
    assert(batch.setPacking(Packing(mode)));
    for(int j=0;j<n;j++){
      uint32_t t=UINT32_MAX-50+j*(variant+1)*10+j%3;
      int16_t v=variant%3==0?(j%2?INT16_MIN:INT16_MAX):j*j-200*variant;
      assert(batch.add(p,t,v));
    }
    assert(batch.flush(p));
  }
  fclose(p.f);
}
