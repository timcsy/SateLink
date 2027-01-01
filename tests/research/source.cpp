#include <TemperatureBatch.h>
#include <Downlink.h>
#include <algorithm>
#include <cassert>
#include <cstdio>
#include <vector>
using namespace SateLink;
using namespace SateLinkText;
using Bytes=std::vector<uint8_t>;
struct Sink {
  std::vector<Bytes> frames;
  size_t write(const uint8_t *p,size_t n){
    frames.emplace_back(p,p+n);return n;
  }
  static uint32_t time(const Bytes& b){
    uint32_t t=0;
    for(int i=3;i>=0;i--) t=t*256+b[13+i];
    return t;
  }
  void save(const char *name){
    std::stable_sort(frames.begin(),frames.end(),[](const Bytes&a,const Bytes&b){return time(a)<time(b);});
    FILE *f=fopen(name,"wb");assert(f);
    uint32_t seq=0;
    for(auto &b:frames){
      detail::put(b.data()+9,seq++,4);
      detail::seal(b.data(),b.size()-2);
      assert(fwrite(b.data(),1,b.size(),f)==b.size());
    }
    fclose(f);frames.clear();
  }
} sink;
struct Storage {
  FILE *f=nullptr;
  size_t write(const uint8_t *p,size_t n){return fwrite(p,1,n,f);}
} storage;
RawLog<Storage> raw(storage,1);
uint32_t seq=0,seed;
int noise(int n){seed=1664525u*seed+1013904223u;return (seed>>8)%n;}
template<int N>void thermal(Packing strategy){
  seed=12345;
  for(int s=0;s<3;s++){
    TemperatureBatch<N> batch(18+s,1,seq,30000);
    assert(batch.setPacking(strategy));
    for(int i=0;i<=1800;i++){
      int v=s==0?2000+i:s==1?3000-abs(i-900):2500+noise(13);
      assert(batch.add(sink,i*1000,v));
    }
    assert(batch.flush(sink));
  }
}
template<class T,uint8_t N=8> void sample(SensorStream<T,N>& stream,uint32_t t,T v,int mode,int flags){
  const uint8_t ids[]={0,32,33,17,48,48};
  if(storage.f)assert(raw.record(ids[T::code],t,v,flags));
  assert(stream.add(sink,t,v,flags));
  if(mode<0)assert(stream.flush(sink));
}
void sensors(int seconds,int mode){
  seed=12345;
  Compression c=mode<0?OFF:Compression(mode);
  SensorStream<GPS,4> gps(32,1,seq,1,c,4000);
  SensorStream<Altitude> alt(33,1,seq,5,c);
  SensorStream<Pressure> bar(17,1,seq,4,c);
  SensorStream<Acceleration> a(48,1,seq,50,c);
  SensorStream<Gyroscope> g(48,1,seq,25,c);
  for(int t=0;t<seconds*1000;t+=10){
    int i=t/1000;
    if(t%1000==0) sample(gps,t,{uint32_t(1700000000+i),10000000+i*11,20000000-i*7,10000+i,uint8_t(i%79?1:0),8,90},mode,1);
    if(t%200==0)sample(alt,t+(t/10*7)%3,{10000+t/100+noise(5)},mode,t%300000==0?4:1);
    if(t%250==0)sample(bar,t+(t/10*7)%3,{uint32_t(100000-i+noise(7))},mode,t%300000==0?4:1);
    int amplitude=t>=30410&&t<33410?300:23;
    auto axis=[&](){return int16_t(noise(amplitude*2+1)-amplitude);};
    if(t%20==0)sample(a,t+(t/10*7)%3,{axis(),axis(),int16_t(16000+axis())},mode,t%300000==0?4:1);
    if(t%40==0)sample(g,t+(t/10*7)%3,{axis(),axis(),axis()},mode,t%300000==0?4:1);
  }
  assert(gps.flush(sink)&&alt.flush(sink)&&bar.flush(sink)&&a.flush(sink)&&g.flush(sink));
}
int main(){
  for(int n:{5,16})for(int p=0;p<4;p++){
    if(n==5)thermal<5>(Packing(p));else thermal<16>(Packing(p));
    char name[64];snprintf(name,sizeof name,"temp%d-%d.bin",n,p);sink.save(name);
  }
  for(int m=-1;m<=AUTO;m++){
    if(m==AUTO){storage.f=fopen("raw.bin","wb");assert(storage.f);}
    sensors(1800,m);
    if(storage.f){assert(raw.count()==153000 && raw.good());fclose(storage.f);storage.f=nullptr;}
    char name[64];snprintf(name,sizeof name,"sensors%d.bin",m);sink.save(name);
  }
  sensors(236,AUTO);sink.save("source.bin");
}
