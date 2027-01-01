#pragma once
#include "SateLinkText.h"

#ifndef SATELINK_SCHEMA_SYNC
#define SATELINK_SCHEMA_SYNC SATELINK_SCHEMA_BATCH
#endif
#if SATELINK_SCHEMA_SYNC && !SATELINK_SCHEMA_BATCH
#error "Schema sync requires batch storage"
#endif

#ifndef SATELINK_STABLE_SCHEMA
#define SATELINK_STABLE_SCHEMA SATELINK_SCHEMA_SYNC
#endif

#include "Carousel.h"
namespace SateLink {
// One outstanding announcement. The complete descriptor, mission, first
// sequence and timestamp bind the ACK to this particular transmission.
class SchemaSync {
 public:
  struct Entry {
    uint64_t id;
    uint32_t at;
    uint8_t age, broadcasts;
#if SATELINK_STABLE_SCHEMA && SATELINK_CAROUSEL
    uint32_t seen=0;
#endif
    bool stable=false, requested=false;
    Entry(uint64_t key=0,uint32_t now=0,uint8_t a=0,uint8_t b=0)
      :id(key),at(now),age(a),broadcasts(b){}
  };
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
#if SATELINK_STABLE_SCHEMA
  Entry *slots=nullptr;
  uint32_t lastRequest=0;
  bool requested=false;
  void request(uint32_t now) {
    uint32_t stamp=0,key=0;
    for(uint8_t i=0;i<4;i++) {
      stamp|=uint32_t(rx[13+i])<<(8*i);
      key|=uint32_t(rx[19+i])<<(8*i);
    }
    if (now-stamp>5000 || (requested && now-lastRequest<500)) return;
    for (uint8_t i=0;i<4;i++) {
      Entry &e=slots[i];
      if (e.age && uint32_t(e.id)==key && uint32_t(stamp-e.at)<0x80000000UL) {
        e.requested=true;
        lastRequest=now;
        requested=true;
      }
    }
  }
#endif
  bool consume(uint8_t v,uint32_t now) {
    static const uint8_t prefix[]={'S','L',1,245,1};
#if SATELINK_STABLE_SCHEMA
    if (used==3 && v==249) {rx[used++]=v;return false;}
#endif
    if (used<sizeof prefix && v!=prefix[used]) {used=v=='S';return false;}
    rx[used++]=v;
    if (used<sizeof rx) return false;
    uint8_t expected[29];
#if SATELINK_STABLE_SCHEMA
    if (rx[3]==249) {
      memcpy(expected,rx,27);
      memcpy(expected+5,announcement+5,4);
      expected[17]=8; expected[18]=0;
      memset(expected+23,0,4);
      SateLinkText::detail::seal(expected,27);
      if (!memcmp(rx,expected,sizeof rx)) {
        request(now); used=0;return false;
      }
    }
#endif
    memcpy(expected,announcement,27);
    expected[3]=245; expected[17]=8;
    SateLinkText::detail::seal(expected,27);
    if (state_==Waiting && !memcmp(rx,expected,sizeof rx)) {
#if SATELINK_STABLE_SCHEMA
      for (uint8_t i=0;i<4;i++) {
        uint8_t bytes[8];
        SateLinkText::detail::put(bytes,uint32_t(slots[i].id),4);
        SateLinkText::detail::put(bytes+4,uint32_t(slots[i].id>>32),4);
        if (slots[i].age && !memcmp(bytes,rx+19,8)) slots[i].stable=true;
      }
#endif
      used=0;return true;
    }
    // A truncated packet can hide the start of the next ACK.
    uint8_t i=1;
    while (i<sizeof rx && memcmp(rx+i,prefix,sizeof rx-i<3?sizeof rx-i:3)) ++i;
    used=sizeof rx-i;
    memmove(rx,rx+i,used);
    return false;
  }
 public:
  void reset(Reader in,Entry *cache) {
    input=in; used=0;state_=Idle;
#if SATELINK_STABLE_SCHEMA
    slots=cache; requested=false;
#endif
  }
  bool version(Print &port,uint32_t flight,uint32_t sequence,uint32_t now,uint64_t key) {
    using namespace SateLinkText::detail;
    uint8_t b[29]={'S','L',1,248,1};
    put(b+5,flight,4);put(b+9,sequence,4);put(b+13,now,4);put(b+17,8,2);
    put(b+19,uint32_t(key),4);put(b+23,uint32_t(key>>32),4);
    seal(b,27);
    return port.write(b,sizeof b)==sizeof b;
  }
  State state() const {return state_;}
  bool holding() const {return startup && state_==Waiting;}
  bool service(Print &port,uint32_t now,bool force) {
#if SATELINK_STABLE_SCHEMA
    if (state_==Idle) return true;
#else
    if (state_!=Waiting) return true;
#endif
    if (input && (attempts || !startup)) for (int i=0;i<96;++i) {
      int b=input(port);
      if (b<0) break;
      if (consume(uint8_t(b),now)) {state_=Confirmed;return true;}
    }
    if (state_!=Waiting) return true;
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
