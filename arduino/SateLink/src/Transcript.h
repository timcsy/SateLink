#pragma once
#include "SateLinkText.h"
#include <Arduino.h>
#include <stdio.h>
#include <stdarg.h>

// Independent byte records. An unfinished line is never joined across a lost
// fragment. Only use numeric packing when it saves bytes, including escapes.
namespace SateLink {
class Transcript : public Print {
#ifdef __AVR__
  static const size_t Capacity=80;
#else
  static const size_t Capacity=132;
#endif
  Print *port=nullptr, *mirror=nullptr;
  uint32_t flight=0, seq=0;
  uint8_t bytes[Capacity], used=0;
  bool continuation=false, group=false;
  uint32_t stamp=0;
  uint8_t complete=0;
  static uint8_t token(uint8_t c) {
    if(c>='0' && c<='9') return c-'0';
    switch(c) {
      case ',':return 10; case '.':return 11; case '-':return 12;
      case '\r':return 13; case '\n':return 14; default:return 15;
    }
  }
 public:
#if SATELINK_INFER_LINES
  virtual int route(const uint8_t *,uint8_t,uint8_t,uint32_t) {return 0;}
#endif
  bool failed=false;
  void reset(Print *p,uint32_t id,uint32_t first) {
    port=p; flight=id; seq=first; used=complete=0; group=continuation=failed=false;
  }
  void groupLines(bool enable) { group=enable; }
  bool ready() const {return complete && complete==used;}
  bool pending() const { return used!=0; }
  void debug(Print *p) {mirror=p;}
  bool emit(bool more=false) {
    if (!used) return !failed;
    using namespace SateLinkText::detail;
    uint8_t b[Capacity+23]={'S','L',1,112,1};
    put(b+5,flight,4);put(b+9,seq,4);const uint32_t now=group?stamp:millis();put(b+13,now,4);
    uint8_t flags=(continuation?2:0)|(more?4:0);
    continuation=more;
    const uint8_t *src=bytes;
    size_t length=used;
    if(!flags && used>9 && !memcmp(bytes,"$G",2) &&
       (bytes[2]=='P'||bytes[2]=='N') && bytes[6]==',' &&
       !memchr(bytes,'\n',used-1) && bytes[used-2]=='\r' && bytes[used-1]=='\n' &&
       (!memcmp(bytes+3,"GGA",3)||!memcmp(bytes+3,"RMC",3))) {
      flags|=8|(bytes[2]=='N'?16:0)|(bytes[3]=='R'?32:0);
      src+=7;
      length-=9; // Full sentence including talker and CRLF is reversible.
    }
    uint16_t n=0;
    auto nibble=[&](uint8_t v) {
      if(n%2) b[21+n/2]|=v&15;
      else b[21+n/2]=v<<4;
      ++n;
    };
    size_t i=0;
    for(;i<length && n/2<length-1u;i++) {
      const uint8_t c=src[i], code=token(c);
      nibble(code);
      if(code==15){nibble(c>>4);nibble(c);}
    }
    size_t size=(n+1)/2;
    if(i==length && size<length) flags|=1;
    else {size=length;memcpy(b+21,src,length);}
#if SATELINK_INFER_LINES
    {
      int decision=route(bytes,flags<=1?used:0,size+23,now);
      if(decision) {
        used=complete=0;
        failed=decision<0;
        return !failed;
      }
    }
#endif
    ++seq;
    b[19]=flags;b[20]=length;
    put(b+17,size+2,2);
    seal(b,21+size,headerCRC(112,1),5);
    used=complete=0;
    if(port->write(b,size+23)!=size+23) failed=true;
    return !failed;
  }
  using Print::write;
  size_t write(uint8_t c) override {return write(&c,1);}
  size_t write(const uint8_t *p,size_t n) override {
    if(failed) return 0;
    size_t sent=0;
    while(sent<n) {
      if(group && (!used || ready())) {
        const uint32_t now=millis();
        if(used && (now!=stamp || n-sent>Capacity-used || p[sent]=='$') && !emit()) break;
        if(!used) stamp=now;
      }
      if(used==Capacity) {
        // Never make previously complete lines depend on a later fragment.
        if(complete) {
          const size_t keep=used-complete;
          used=complete;
          if(!emit()) break;
          memmove(bytes,bytes+Capacity-keep,keep);
          used=keep;
        } else if(!emit(true)) break;
      }
      size_t count=n-sent;
      if(count>Capacity-used) count=Capacity-used;
      const uint8_t *lf=(const uint8_t*)memchr(p+sent,'\n',count);
      if(lf) count=lf-(p+sent)+1;
      memcpy(bytes+used,p+sent,count);
      if(mirror) mirror->write(p+sent,count);
      used+=count;
      sent+=count;
      if(lf) complete=used;
      if(lf && (!group || continuation || used==Capacity ||
          (used>=2 && bytes[0]=='$' && bytes[1]=='G')) && !emit()) return sent-1;
    }
    return sent;
  }
};
}
