#pragma once
#include "SchemaBatch.h"

#ifndef SATELINK_INFER_LINES
#if defined(__AVR__) || !SATELINK_SCHEMA_SYNC
#define SATELINK_INFER_LINES 0
#else
#define SATELINK_INFER_LINES 1
#endif
#endif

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
  using Entry=SchemaSync::Entry;
  Entry cache[4]={};
  uint8_t cursor=0, desc[80], values[64], n=0, m=0;
  uint32_t seq=0;
#if SATELINK_SCHEMA_BATCH
  SchemaBatch batch;
#if SATELINK_SCHEMA_SYNC
  SchemaSync sync;
#endif
  uint64_t previous=0;
  uint32_t previousMs=0;
  bool active=false;
#endif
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
  SchemaSync::State syncState() const {
#if SATELINK_SCHEMA_SYNC
    return sync.state();
#else
    return SchemaSync::Idle;
#endif
  }
  bool drain(Print &port,uint32_t flight,bool force) {
#if SATELINK_SCHEMA_SYNC
    bool held=sync.holding();
    if (!sync.service(port,millis(),force)) return false;
    if (sync.holding()) return true;
    if (held) force=true;
#endif
#if SATELINK_SCHEMA_BATCH
    if (batch.pending() && (force || batch.due(millis())))
      return batch.drain(port,flight,seq);
#endif
    return true;
  }
  bool pending() const {
#if SATELINK_SCHEMA_BATCH
    return batch.pending();
#else
    return false;
#endif
  }
  void reset(uint32_t first,SchemaSync::Reader input=nullptr) {
#if SATELINK_SCHEMA_SYNC
    sync.reset(input,cache);
#if SATELINK_STABLE_SCHEMA && SATELINK_CAROUSEL
    batch.carousel=Carousel();
#endif
#endif
#if SATELINK_SCHEMA_BATCH
    active=false;
#endif
#if SATELINK_INFER_LINES
    memset(recent,0,sizeof recent);probe=0;
#endif
    seq=first; for (auto &e:cache) e=Entry(); cursor=0; }
  void start() { n=1; desc[0]=1; m=0; }
  // Whole-line CSV is eligible only when our decimal renderer reproduces
  // every byte. Leave padding, quotes, exponent notation and blanks intact.
  bool csv(const char *s) {
    start();
    const char *p=s;
    if (*p!='$') return false;
    while (*p && *p!=',') {
      if (*p<33 || *p>126 || n>=sizeof desc) return false;
      desc[n++]=*p++;
    }
    if (n<3 || *p!=',') return false;
    while (*p) {
      if (*p++!=',' || n>=sizeof desc) return false;
      desc[n++]=',';
      bool neg=*p=='-';
      if(neg) ++p;
      if(*p<'0'||*p>'9'||(*p=='0' && p[1]>='0' && p[1]<='9')) return false;
      uint64_t x=0;
      uint8_t places=0, digits=0;
      bool decimal=false;
      while (*p && *p!=',') {
        if(*p=='.' && !decimal){decimal=true;++p;continue;}
        if(*p<'0'||*p>'9'||++digits>18) return false;
        if(decimal && ++places>9) return false;
        x=x*10+(*p++-'0');
      }
      if((decimal && !places) || !number(x,neg,places)) return false;
    }
    return m!=0;
  }
#if SATELINK_INFER_LINES
  // Probe keys only affect admission. The full descriptor is always hashed
  // and sent by send(); a probe match can never substitute another format.
  uint32_t recent[4]={};
  uint16_t seenAt[4]={};
  uint8_t probe=0;
  bool rapid=false;
  bool infer(const uint8_t *p,uint8_t len,uint8_t wire,uint32_t now) {
    start(); desc[0]=2;
    const uint8_t *begin=p,*end=p+len;
    bool measurement=false;
    if(len<12 || *p=='$' || end[-1]!='\n') return false;
    while(p<end) {
      uint8_t c=*p;
      if((c<32 && c!='\t' && c!='\r' && c!='\n') || c>126 || n==sizeof desc) return false;
      bool neg=c=='-' && p+1<end && p[1]>='0' && p[1]<='9';
      if(!neg && (c<'0'||c>'9')) {desc[n++]=*p++;continue;}
      // Embedded identifiers alone (e.g. I2C) are not measurements.
      if(p==begin || p[-1]==' ' || p[-1]=='=' || p[-1]==':' || p[-1]==',' || p[-1]=='\t' || p[-1]=='\n') measurement=true;
      if(c=='0' && p+1<end && (p[1]=='x'||p[1]=='X')) return false;
      if(neg) ++p;
      // Retain padding as literals. Never convert through floating point.
      if(*p=='0' && p+1<end && p[1]>='0' && p[1]<='9') {
        if(neg) desc[n++]='-';
        if(n==sizeof desc) return false;
        desc[n++]=*p++;continue;
      }
      uint64_t magnitude=0;
      uint8_t digits=0,places=0;
      bool dot=false;
      while(p<end) {
        if(!dot && *p=='.' && p+1<end && p[1]>='0' && p[1]<='9') {
          dot=true; ++p;continue;
        }
        if(*p<'0'||*p>'9') break;
        if(++digits>18 || (dot && ++places>9)) return false;
        magnitude=magnitude*10+(*p++-'0');
      }
      if(!number(magnitude,neg,places)) return false;
    }
    if(!measurement || !m || wire<=m+25) return false;
    uint32_t key=2166136261u;
    for(uint8_t i=0;i<n;i++) key=(key^desc[i])*16777619u;
    for(uint8_t i=0;i<4;i++) if(key && recent[i]==key) {
      const uint16_t dt=uint16_t(now-seenAt[i]);
      seenAt[i]=uint16_t(now);
      rapid=dt>0 && dt<=150;
      // Amortize the map within a conservative four-row window.
      // Account for the five-second one-way refresh, including a margin
      // for jitter. Keep slow short lines independent when savings are small.
      return rapid || ((wire-m-25)*4>=29+n &&
          uint32_t(wire-m-25)*4000UL>=uint32_t(29+n)*dt);
    }
    uint8_t index=probe++%4;
    recent[index]=key;
    seenAt[index]=uint16_t(now);
    return false;
  }
#endif
  bool hasValues() const { return m!=0; }
  // Materialize only on fallback, using the original rounded digits.
  void replay(Print &dst) const {
    uint8_t pos=0;
    for (uint8_t i=1;i<n;i++) {
      if(desc[i]<128) {dst.write(desc[i]);continue;}
      uint64_t x=0;
      for(unsigned shift=0;pos<m && shift<64;shift+=7) {
        uint8_t b=values[pos++];
        x|=uint64_t(b&127)<<shift;
        if(!(b&128)) break;
      }
      if(x&1) dst.write('-');
      x>>=1;
      uint8_t digits=desc[i]-128;
      char text[24];uint8_t size=0;
      do {
        if(digits && size==digits) text[size++]='.';
        text[size++]=char('0'+x%10);x/=10;
      } while(x || size<=digits);
      while(size) dst.write(text[--size]);
    }
  }
  bool literal(const char *s) {
    if (!s) return false;
    const uint8_t before=n;
    while (*s) {
      if (*s<32 || *s>126 || n==sizeof desc) { n=before; return false; }
      desc[n++]=*s++;
    }
    return true;
  }
  bool number(uint64_t magnitude,bool negative,uint8_t places=0) {
    if (n==sizeof desc || magnitude>UINT64_MAX/2) return false;
    const uint8_t before=m;
    desc[n++]=128+places;
    uint64_t code=magnitude*2+negative;
    do {
      if (m==sizeof values) {--n; m=before; return false;}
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
#if SATELINK_SCHEMA_SYNC
    bool quick=active && previous==id && now-previousMs<=150;
    bool force=!quick || !batch.fits(id,now,m);
    if (force || sync.holding()) {
      if (!drain(port,flight,force)) return ShortWrite;
    } else if (!sync.service(port,now,false)) return ShortWrite;
    bool broadcast=!slot || slot->age>=48 || now-slot->at>=5000;
#if SATELINK_STABLE_SCHEMA
    if (slot && slot->stable && !slot->requested) {
      broadcast=false;
#if SATELINK_CAROUSEL
      slot->seen=now;
      if (now-slot->at>=60000UL && !batch.carousel.offer(port,flight,now,cache,*slot,desc,n))
        return ShortWrite;
#else
      if (now-slot->at>=60000UL) {
        if (!sync.version(port,flight,seq,now,id)) return ShortWrite;
        slot->at=now;
      }
#endif
    } else if (slot && slot->requested) broadcast=true;
#endif
    if (broadcast) {
      if (!drain(port,flight,true)) return ShortWrite;
      bool startup=!slot;
#if SATELINK_INFER_LINES
      // Slow inferred records repeat the map periodically instead of
      // blocking three times at startup. Explicit V1 streams are unchanged.
      if(desc[0]==2 && !rapid) startup=false;
#endif
      if (!sync.announce(port,flight,seq,now,id,desc,n,startup)) return ShortWrite;
      if (!slot) slot=&cache[cursor++%4];
      *slot={id,now,0,0};
    }
    // Zero marks an unused slot. Preserve the 4-row boundary across wrap.
    if (++slot->age==0) slot->age=4;
    bool compact=true;
    for (const auto &e:cache)
      if (e.age && e.id!=id && uint32_t(e.id)==uint32_t(id)) compact=false;
    previous=id; previousMs=now; active=true;
    batch.add(id,now,values,m,compact);
    if (sync.holding() && !batch.full()) return Buffered;
    if (quick && !batch.full() && !batch.due(now) && slot->age%4) return Buffered;
    if (sync.holding() && !sync.service(port,now,true)) return ShortWrite;
    return batch.drain(port,flight,seq) ? Sent:ShortWrite;
#else
    uint8_t interval=16;
#if SATELINK_SCHEMA_BATCH
    if (slot && slot->broadcasts>=3) interval=48;
#endif
    bool broadcast=!slot || slot->age>=interval || now-slot->at>=5000;
#if SATELINK_SCHEMA_BATCH
    bool quick=active && previous==id && now-previousMs<=150;
    if ((broadcast || !quick || !batch.fits(id,now,m)) && !batch.drain(port,flight,seq))
      return ShortWrite;
#endif
    if (broadcast) {
      if (!packet(port,flight,now,id,true)) return ShortWrite;
      uint8_t rounds=slot ? (slot->broadcasts<3 ? slot->broadcasts+1 : 3) : 1;
      if (!slot) slot=&cache[cursor++%4];
      *slot={id,now,0,rounds};
    }
    ++slot->age;
#if SATELINK_SCHEMA_BATCH
    previous=id; previousMs=now; active=true;
    if (quick) {
      bool compact=slot->broadcasts>=3;
      for (const auto &e:cache)
        if (e.age && e.id!=id && uint32_t(e.id)==uint32_t(id)) compact=false;
      batch.add(id,now,values,m,compact);
      if (!batch.full() && !batch.due(now) && slot->age%4) return Buffered;
      return batch.drain(port,flight,seq) ? Sent:ShortWrite;
    }
#endif
    if (!packet(port,flight,now,id,false)) return ShortWrite;
    ++seq;
    return Sent;
#endif
  }
};
}
