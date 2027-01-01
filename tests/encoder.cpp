#include <cstdio>
#include <SateLinkSignal.h>
struct Output {
  size_t write(const uint8_t *b,size_t n) {return fwrite(b,1,n,stdout);}
} out;
int main(int argc,char** argv){
  uint32_t seq=0;
  if(argc>1 && argv[1][0]=='m'){
    using namespace SateLinkText::detail;
    // Six seconds of generic, simulated calibration and navigation data.
    for(uint32_t t=0;t<6;t++){
      auto emit=[&](uint8_t kind,const uint8_t* payload,uint8_t n){
        uint8_t b[64]={'S','L',1,kind,1};
        put(b+5,42,4);put(b+9,seq++,4);put(b+13,t*1000,4);put(b+17,n,2);
        for(uint8_t j=0;j<n;j++)b[19+j]=payload[j];
        seal(b,19+n);out.write(b,21+n);
      };
      uint8_t temp[3]={18};put(temp+1,2631-t,2);emit(35,temp,3);
      uint8_t power[36]={7};
      for(int i=0;i<7;i++){power[1+5*i]=i;put(power+4+5*i,1000+100*i,2);}
      emit(64,power,36);
      uint8_t gps[20]={};
      put(gps,36000+t,4);put(gps+4,240000000+t*1000,4);
      put(gps+8,1210000000,4);put(gps+12,12000+t*120,4);
      gps[16]=1;gps[17]=9;put(gps+18,90,2);emit(32,gps,20);
    }
    return 0;
  }
  if(argc>1){
    using namespace SateLinkText::detail;
    int hz=argv[1][1]?10:1;
    SateLink::SensorStream<SateLink::Acceleration> acc(48,42,seq,hz);
    SateLink::SensorStream<SateLink::Gyroscope> gyro(48,42,seq,hz);
    for(uint32_t t=0;t<20000;t+=1000/hz){
      if(t==5000){
        uint8_t b[26]={'S','L',1,239,1};
        put(b+5,42,4);put(b+9,seq++,4);put(b+13,t,4);
        put(b+17,5,2);b[19]=1;put(b+20,t,4);seal(b,24);out.write(b,26);
      }
      int16_t v=t>=5000&&t<6000?500:int16_t(t%17);
      if(!acc.add(out,t,{v,0,16384})||!gyro.add(out,t,{0,v,0}))return 1;
    }
    return !acc.flush(out)||!gyro.flush(out);
  }
  SateLink::Signal<128> probe(7,42,seq,10);
  for(uint32_t i=0;i<32;i++){
    int32_t v=i==0?INT32_MIN:i==1?INT32_MAX:int32_t(i*i)-50;
    if(!probe.add(out,UINT32_MAX-499+i*100,{v},i==17?4:1))return 1;
  }
  return !probe.flush(out);
}
