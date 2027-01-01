#pragma once
// 0 = version only, 1 = cyclic, 2 = cyclic + XOR, 3 = inline + XOR.
#ifndef SATELINK_CAROUSEL
#define SATELINK_CAROUSEL 2
#endif
#if SATELINK_CAROUSEL < 0 || SATELINK_CAROUSEL > 3
#error "Unknown schema carousel"
#endif
#if SATELINK_STABLE_SCHEMA && SATELINK_CAROUSEL
namespace SateLink {
class Carousel {
  uint32_t last=0;
  bool started=false;
#if SATELINK_CAROUSEL == 3
  uint8_t tail[29];
  bool pending=false;
#endif
 public:
  template<class Entry>
  bool offer(Print &port,uint32_t flight,uint32_t now,Entry *slots,Entry &e,
             const uint8_t *desc,uint8_t n) {
    using namespace SateLinkText::detail;
    if (started && now-last<60000UL) return true;
    // Give older active formats priority without waiting on a vanished one.
    for (uint8_t i=0;i<4;++i) {
      Entry &other=slots[i];
      if (other.stable && now-other.seen<60000UL && now-other.at>now-e.at) return true;
    }
#if SATELINK_CAROUSEL == 3
    if (pending) return true;
    const uint8_t width=19;
    uint8_t *id=tail,*p=tail+8;
#else
    const uint8_t width=6;
    // Control frame 250 uses the sequence/time slots for the fingerprint.
    uint8_t b[29]={'S','L',1,250,1};
    put(b+5,flight,4); put(b+17,8,2);
    uint8_t *id=b+9,*p=b+19;
#endif
    put(id,uint32_t(e.id),4); put(id+4,uint32_t(e.id>>32),4);
    uint8_t k=(n+width-1)/width;
    uint8_t index=e.broadcasts;
    p[0]=n; p[1]=index;
    memset(p+2,0,width);
    for (uint8_t i=0;i<n;++i)
      if (index==k || i/width==index) p[2+i%width]^=desc[i];
    e.broadcasts=(index+1==k+(SATELINK_CAROUSEL!=1 && k>1))?0:index+1;
    e.at=now;
#if SATELINK_CAROUSEL == 3
    pending=true;
#else
    started=true; last=now;
    seal(b,27);
    return port.write(b,29)==29;
#endif
    return true;
  }
#if SATELINK_CAROUSEL == 3
  void attach(uint8_t *b,uint8_t &end) {
    if (!pending) return;
    b[3]=b[3]==241?251:b[3]==242?252:b[3]==246?253:254;
    memcpy(b+end,tail,29); end+=29;
    pending=false; started=true; last=millis();
  }
#endif
};
}
#endif
