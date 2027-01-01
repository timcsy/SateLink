#pragma once
#include "SateLinkText.h"

namespace SateLink {
// A descriptor is version 1, printable literal bytes and 0x80+decimal places.
// Capture the board's own decimal rounding, including "-0.00".
class AutoSchema {
  struct Decimal : Print {
    uint64_t magnitude=0;
    uint8_t digits=0, fraction=0;
    bool minus=false, point=false, valid=true;
    size_t write(uint8_t c) override {
      if (c=='-' && !digits && !point && !minus) minus=true;
      else if (c=='.' && digits && !point) point=true;
      else if (c>='0' && c<='9' && digits<18) {
        magnitude=magnitude*10+(c-'0');
        ++digits;
        if (point) ++fraction;
      } else valid=false;
      return 1;
    }
  };
  struct Entry { uint64_t id; uint32_t at; uint8_t age; };
  Entry cache[4]={};
  uint8_t cursor=0, desc[80], values[64], n=0, m=0;
  uint32_t seq=0;
  bool packet(Print &port,uint32_t flight,uint32_t now,uint64_t id,bool schema) {
    using namespace SateLinkText::detail;
    uint8_t b[109]={'S','L',1,uint8_t(schema?240:241),1};
    uint8_t len=schema?n:m;
    put(b+5,flight,4); put(b+9,seq,4); put(b+13,now,4); put(b+17,len+8,2);
    put(b+19,uint32_t(id),4); put(b+23,uint32_t(id>>32),4);
    memcpy(b+27,schema?desc:values,len);
    seal(b,27+len);
    return port.write(b,29+len)==size_t(29+len);
  }
 public:
  void reset(uint32_t first) { seq=first; memset(cache,0,sizeof cache); cursor=0; }
  void start() { n=1; desc[0]=1; m=0; }
  bool literal(const char *s) {
    if (!s) return false;
    while (*s) {
      if (*s<32 || *s>126 || n==sizeof desc) return false;
      desc[n++]=*s++;
    }
    return true;
  }
  bool number(uint64_t magnitude,bool negative,uint8_t places=0) {
    if (n==sizeof desc || magnitude>UINT64_MAX/2) return false;
    desc[n++]=128+places;
    uint64_t code=magnitude*2+negative;
    do {
      if (m==sizeof values) return false;
      values[m++]=(code&127)|(code>=128?128:0);
      code>>=7;
    } while (code);
    return true;
  }
  bool decimal(double v,int places) {
    if (places<0 || places>9) return false;
    Decimal d;
    d.print(v,places);
    return d.valid && d.digits && d.fraction==places && d.point==(places!=0)
        && number(d.magnitude,d.minus,places);
  }
  SateLinkText::Status send(Print &port,uint32_t flight,uint32_t now) {
    using namespace SateLinkText;
    if (!m) return BadLine;
    uint64_t id=14695981039346656037ULL;
    for (uint8_t i=0;i<n;i++) id=(id^desc[i])*1099511628211ULL;
    Entry *slot=nullptr;
    for (auto &e:cache) if (e.age && e.id==id) slot=&e;
    if (!slot || slot->age>=16 || now-slot->at>=5000) {
      if (!packet(port,flight,now,id,true)) return ShortWrite;
      if (!slot) slot=&cache[cursor++%4];
      *slot={id,now,0};
    }
    ++slot->age;
    if (!packet(port,flight,now,id,false)) return ShortWrite;
    ++seq;
    return Sent;
  }
};
}
