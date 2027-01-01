#include <Fountain.h>
SateLink::Fountain code;
SateLink::SlidingFountain sliding;
#ifdef PROGRESSIVE_BENCH
SateLink::ProgressiveFountain layered;
#else
SateLink::LayeredFountain layered;
#endif
volatile uint16_t selected=0;
uint8_t input[119];
void setup(){
  Serial.begin(115200);
  uint8_t sizes[]={48,119};
  for(uint8_t n : sizes){
    for(uint8_t i=0;i<n;i++)input[i]=i*13+7;
    code.limit=12;
    uint32_t start=micros();
    for(code.row=0;code.row<12;code.row+=4){
      code.beginRows();
      for(uint8_t i=0;i<16;i++)code.mix(input,n);
    }
    uint32_t elapsed=micros()-start;
    Serial.print("RESULT ");Serial.print(n);Serial.print(" ");
    Serial.print(elapsed);Serial.print(" ");Serial.print(sizeof code);
    Serial.print(" ");Serial.print(code.sum[3][n-1]);Serial.println(" END");
    Serial.flush();
    for(uint8_t i=0;i<192;i++)sliding.remember(100+i*2);
    start=micros();
    sliding.prepare(false);
    uint16_t reads=0;
    do {
      while(sliding.column<sliding.count){
        selected=sliding.slot();
        input[0]=uint8_t(selected);
        sliding.mix(input,n);
        ++reads;
      }
    } while(sliding.slide());
    elapsed=micros()-start;
    Serial.print("SLIDE ");Serial.print(n);Serial.print(" ");
    Serial.print(elapsed);Serial.print(" ");Serial.print(sizeof sliding);
    Serial.print(" ");Serial.print(reads);Serial.println(" END");
    Serial.flush();
    sliding.clear();
    reads=0;
    uint16_t repairs=0;
    start=micros();
    for(uint8_t i=0;i<192;i++){
#ifdef PROGRESSIVE_BENCH
      layered.phase=i<40?0:2;
#endif
      layered.append(100+i*2,uint32_t(i)*107);
      if(layered.used-layered.next!=8)continue;
      layered.prepareLayer(false);
      do{
        while(layered.column<layered.count){
          selected=layered.sourceSlot();
          input[0]=uint8_t(selected);
          layered.mix(input,n);
          ++reads;
        }
        repairs+=min(4,layered.limit-layered.row);
        if(layered.row+4<layered.limit){
          layered.row+=4;layered.beginRows();
        }else {
#ifdef PROGRESSIVE_BENCH
          if(layered.advanceProgress())break;
#else
          if(layered.advanceLayer())break;
#endif
        }
      }while(layered.limit);
    }
    elapsed=micros()-start;
    Serial.print("LAYER ");Serial.print(n);Serial.print(" ");
    Serial.print(elapsed);Serial.print(" ");Serial.print(sizeof layered);
    Serial.print(" ");Serial.print(reads);Serial.print(" ");Serial.print(repairs);
    Serial.println(" END"); Serial.flush();
    layered.discard();
#ifdef PROGRESSIVE_BENCH
    layered.restart();
#endif
  }
}
void loop(){}
