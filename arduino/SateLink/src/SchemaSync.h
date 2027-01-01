#pragma once
#include "SateLinkText.h"

#ifndef SATELINK_SCHEMA_SYNC
#define SATELINK_SCHEMA_SYNC SATELINK_SCHEMA_BATCH
#endif
#if SATELINK_SCHEMA_SYNC && !SATELINK_SCHEMA_BATCH
#error "Schema sync requires batch storage"
#endif

namespace SateLink {
// One outstanding announcement. The complete descriptor, mission, first
// sequence and timestamp bind the ACK to this particular transmission.
class SchemaSync {
 public:
  enum State : uint8_t { Idle, Waiting, Confirmed, OneWay };
  typedef int (*Reader)(Print&);
  template<class Port> static auto reader(Port &port,int)
    -> decltype(port.available(),port.read(),Reader()) {
    return [](Print &p)->int {
      Port &s=static_cast<Port&>(p);
      return s.available()>0 ? s.read() : -1;
    };
  }
  template<class Port> static Reader reader(Port &,long) {return nullptr;}
 private:
  Reader input=nullptr;
  State state_=Idle;
  uint8_t announcement[109],rx[29],used=0,length=0,attempts=0;
  uint32_t sent=0;
  bool startup=false;
  bool consume(uint8_t v) {
    static const uint8_t prefix[]={'S','L',1,245,1};
    if (used<sizeof prefix && v!=prefix[used]) {used=v=='S';return false;}
    rx[used++]=v;
    if (used<sizeof rx) return false;
    uint8_t expected[29];
    memcpy(expected,announcement,27);
    expected[3]=245; expected[17]=8;
    SateLinkText::detail::seal(expected,27);
    if (!memcmp(rx,expected,sizeof rx)) {used=0;return true;}
    // A truncated packet can hide the start of the next ACK.
    uint8_t i=1;
    while (i<sizeof rx && memcmp(rx+i,prefix,sizeof rx-i<5?sizeof rx-i:5)) ++i;
    used=sizeof rx-i;
    memmove(rx,rx+i,used);
    return false;
  }
 public:
  void reset(Reader in) {input=in; used=0;state_=Idle;}
  State state() const {return state_;}
  bool holding() const {return startup && state_==Waiting;}
  bool service(Print &port,uint32_t now,bool force) {
    if (state_!=Waiting) return true;
    if (input && (attempts || !startup)) for (int i=0;i<96;++i) {
      int b=input(port);
      if (b<0) break;
      if (consume(uint8_t(b))) {state_=Confirmed;return true;}
    }
    if (!startup) {
      if (now-sent>=300 || force) state_=OneWay;
      return true;
    }
    while (attempts<3 && (!input || force || now-sent>=uint32_t(attempts)*100)) {
      if (port.write(announcement,length)!=length) return false;
      ++attempts;
    }
    if (attempts==3) state_=OneWay;
    return true;
  }
  bool announce(Print &port,uint32_t flight,uint32_t seq,uint32_t now,
                uint64_t key,const uint8_t *desc,uint8_t n,bool initial) {
    using namespace SateLinkText::detail;
    uint8_t *b=announcement;
    b[0]='S';b[1]='L';b[2]=1;b[3]=244;b[4]=1;
    put(b+5,flight,4);put(b+9,seq,4);put(b+13,now,4);put(b+17,n+8,2);
    put(b+19,uint32_t(key),4);put(b+23,uint32_t(key>>32),4);
    memcpy(b+27,desc,n);seal(b,27+n);
    length=29+n; used=0; startup=initial;sent=now;attempts=0;
    state_=Waiting;
    if (initial) {
      if (service(port,now,false)) return true;
      state_=Idle;
      return false;
    }
    if (port.write(b,length)!=length) {state_=OneWay;return false;}
    if (!input) state_=OneWay;
    return true;
  }
};
}
