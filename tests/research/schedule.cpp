#define SATELINK_POLICY_HEADER "policy.h"
#include <RecoveryLink.h>
#include <cstdio>
#include <cassert>
#include <vector>
using namespace SateLink;
struct Radio {
  unsigned loss,seed=12345;
  FILE* file;
  size_t write(const uint8_t* b,size_t n){
    seed=1664525u*seed+1013904223u;
    if((seed>>8)%100>=loss)assert(fwrite(b,1,n,file)==n);
    return n;
  }
};
int main(){
  using Bytes=std::vector<uint8_t>;
  std::vector<Bytes> source;
  FILE* input=fopen("sensors4.bin","rb");assert(input);
  uint8_t buf[128];
  while(fread(buf,1,19,input)==19){
    int n=21+recovery::get(buf+17,2);
    assert(n<=128&&fread(buf+19,1,n-19,input)==size_t(n-19)&&recovery::valid(buf,n));
    source.emplace_back(buf,buf+n);
  }
  fclose(input);
  for(int rate:{192,384,768,1536,0})for(int loss:{0,10,30})for(int adaptive:{0,1}){
    char name[64];snprintf(name,sizeof name,"schedule-%d-%d-%d.bin",rate,loss,adaptive);
    Radio rx;rx.file=fopen(name,"wb");assert(rx.file);rx.loss=loss;
    FlightState state;
    Downlink<16,128> link(rate,2500,adaptive);
    size_t i=0;
    for(unsigned t=0;t<1803000;t+=10){
      if(t==30410||t==610000||t==1480000)state.trigger(FirstEvent,t);
      if(!rate)link.bytesPerSecond=t>=600000&&t<620000?0:(t/60000%2?256:1024);
      link.tick(t,state);
      while(i<source.size()&&recovery::get(source[i].data()+13)<=t){
        const Bytes& frame=source[i++];
        assert(link.write(frame.data(),frame.size())==frame.size());
      }
      while(link.send(rx)){}
    }
    assert(i==source.size()&&!link.oversized&&!link.errors);
    fclose(rx.file);
  }
}
