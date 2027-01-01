#pragma once
#include "SateLinkText.h"

#ifndef SATELINK_SCHEMA_BATCH
#define SATELINK_SCHEMA_BATCH 1
#endif

#include "SchemaSync.h"

// Legacy receivers cannot expand mode 3. Keep the small AVR stack and
// historical protocol configurations on the original encodings.
#ifndef SATELINK_SCHEMA_FOR
#if SATELINK_STABLE_SCHEMA && SATELINK_CAROUSEL == 3 && !defined(__AVR__)
#define SATELINK_SCHEMA_FOR 1
#else
#define SATELINK_SCHEMA_FOR 0
#endif
#endif

namespace SateLink {
// Rows stay in their original sign/magnitude LEB representation until drain.
// A packet is independently decodable, even after losing the previous packet.
class SchemaBatch {
  static const uint8_t Columns=12;
  uint8_t data[128], used=0, count=0, fields=0;
  uint16_t offsets[3];
#if SATELINK_SCHEMA_FOR
  uint8_t starts[3];
#endif
  uint32_t first=0;
  uint64_t key=0;
  bool compact=false;

  static uint64_t read(const uint8_t *&p) {
    uint64_t v=0;
    for (uint8_t shift=0;;shift+=7) {
      uint8_t b=*p++;
      v|=uint64_t(b&127)<<shift;
      if (!(b&128)) return v;
    }
  }
  static uint8_t width(uint64_t v) {
    return v ? 64-__builtin_clzll(v) : 0;
  }
  // Map -0 to -1, -1 to -2 etc. Unsigned arithmetic also covers crossings
  // between the two extremes without signed overflow.
  static uint64_t ordered(uint64_t v) { return (v>>1)^(0ULL-(v&1)); }
  static uint64_t difference(uint64_t a,uint64_t b) {
    uint64_t d=a-b;
    return (d<<1)^(0ULL-(d>>63));
  }
  uint8_t encode(uint8_t *out,uint8_t &mode) const {
    mode=0;
    if (fields>Columns) { memcpy(out,data,used); return used; }
    uint64_t last[Columns];
    uint8_t bits[Columns]={};
    const uint8_t *p=data;
#if SATELINK_SCHEMA_FOR
    // Walk columns using one cursor per row. Only one min/max pair is live.
    // Reuse last[] for the minimum until the winning codec is known.
    const uint8_t *row[4]={data};
    for (uint8_t r=1;r<count;++r) row[r]=data+starts[r-1];
    const uint64_t bias=1ULL<<63; // unsigned order, including -0 < +0
    uint8_t tags[Columns];
    uint8_t head=starts[0];
    uint16_t delta=head, baseBytes=0, spanBits=0, total=0;
    for (uint8_t c=0;c<fields;++c) {
      uint64_t prev=ordered(read(row[0])), lo=prev^bias, hi=lo;
      uint8_t index=0;
      for (uint8_t r=1;r<count;++r) {
        uint64_t v=ordered(read(row[r])), u=v^bias;
        if (u<lo) { lo=u; index=r; }
        if (u>hi) hi=u;
        uint8_t w=width(difference(v,prev));
        prev=v;
        if (bits[c]<w) bits[c]=w;
        delta+=w ? (w+6)/7 : 1;
      }
      total+=bits[c];
      uint8_t w=width(hi-lo);
      // A 64-bit span cannot fit the six-bit width. Use a legacy encoding.
      if (w==64) baseBytes=sizeof data + 1;
      tags[c]=(index<<6)|w;
      spanBits+=w;
      last[c]=lo^bias;
      uint64_t base=(last[c]<<1)^(0ULL-(last[c]>>63));
      baseBytes+=base ? (width(base)+6)/7 : 1;
    }
    uint16_t packed=head+fields+(total*(count-1)+7)/8;
    uint16_t cost=baseBytes+fields+(spanBits*(count-1)+7)/8;
    uint8_t pos=0;
    if (cost<used && cost<delta && cost<packed) {
      mode=3;
      for (uint8_t c=0;c<fields;++c) {
        uint64_t x=(last[c]<<1)^(0ULL-(last[c]>>63));
        do { out[pos++]=(x&127)|(x>=128?128:0); x>>=7; } while(x);
        bits[c]=tags[c]&63;
      }
      memcpy(out+pos,tags,fields); pos+=fields;
    }
#else
    for (uint8_t c=0;c<fields;++c) last[c]=ordered(read(p));
    uint8_t head=p-data;
    uint16_t delta=head;
    for (uint8_t r=1;r<count;++r) for (uint8_t c=0;c<fields;++c) {
      uint64_t v=ordered(read(p)), d=difference(v,last[c]);
      last[c]=v;
      uint8_t w=width(d);
      if (bits[c]<w) bits[c]=w;
      delta+=w ? (w+6)/7 : 1;
    }
    uint16_t total=0;
    for (uint8_t c=0;c<fields;++c) total+=bits[c];
    uint16_t packed=head+fields+(total*(count-1)+7)/8;
    uint8_t pos;
#endif
    if (mode!=3) {
      if (used<=delta && used<=packed) { memcpy(out,data,used); return used; }
      mode=delta<=packed ? 1 : 2;
      p=data;
      for (uint8_t c=0;c<fields;++c) last[c]=ordered(read(p));
      memcpy(out,data,head);
      pos=head;
      if (mode==2) { memcpy(out+pos,bits,fields); pos+=fields; }
    }
    uint8_t bit=0;
    for (uint8_t r=mode==3?0:1;r<count;++r) for (uint8_t c=0;c<fields;++c) {
      uint64_t v=ordered(read(p)),d;
#if SATELINK_SCHEMA_FOR
      if (mode==3) {
        if (r==(tags[c]>>6)) continue; // minimum row is implicit
        d=v-last[c];
      } else
#endif
      {
        d=difference(v,last[c]);
        last[c]=v;
      }
      if (mode==1) {
        do { out[pos++]=(d&127)|(d>=128?128:0); d>>=7; } while(d);
      } else {
        for (uint8_t left=bits[c];left;) {
          if (!bit) out[pos]=0;
          uint8_t take=left<8-bit ? left:8-bit;
          out[pos]|=uint8_t((d&((1U<<take)-1))<<bit);
          d>>=take; left-=take; bit+=take;
          if (bit==8) { ++pos; bit=0; }
        }
      }
    }
    return pos+(bit!=0);
  }
 public:
#if SATELINK_STABLE_SCHEMA && SATELINK_CAROUSEL
  Carousel carousel;
#endif
  bool pending() const { return count!=0; }
  bool full() const { return count==4; }
  bool due(uint32_t now) const { return count && now-first>=300; }
  bool fits(uint64_t id,uint32_t now,uint8_t len) const {
    return !count || (key==id && now-first<=300 && used+len<=sizeof data && !full());
  }
  void add(uint64_t id,uint32_t now,const uint8_t *values,uint8_t len,bool stable) {
    if (!count) {
      compact=stable; first=now; key=id; fields=0;
      for(uint8_t i=0;i<len;++i) if (!(values[i]&128)) ++fields;
    } else offsets[count-1]=now-first;
#if SATELINK_SCHEMA_FOR
    if (count) starts[count-1]=used;
#endif
    memcpy(data+used,values,len); used+=len; ++count;
  }
  bool drain(Print &port,uint32_t flight,uint32_t &seq) {
    using namespace SateLinkText::detail;
    if (!count) return true;
    uint8_t b[166+(SATELINK_STABLE_SCHEMA && SATELINK_CAROUSEL==3 ? 29:0)]={'S','L',1,241,1};
    put(b+5,flight,4); put(b+9,seq,4); put(b+13,first,4);
    put(b+19,uint32_t(key),4); put(b+23,uint32_t(key>>32),4);
    uint8_t end=27;
#if SATELINK_SCHEMA_SYNC
    // Message ID (low byte) and three guard bytes prevent ID-only guesses.
    if (compact && count==1) {
      b[3]=247; memcpy(b+23,data,used); end=23+used;
    } else
#endif
    if (count==1) { memcpy(b+end,data,used); end+=used; }
    else if (compact && offsets[0]<=255 &&
             (count<3 || offsets[1]==2*offsets[0]) &&
             (count<4 || offsets[2]==3*offsets[0])) {
      // Only replace offsets with a period when all intervals match exactly.
#if SATELINK_SCHEMA_SYNC
      b[3]=246; b[24]=fields; b[25]=offsets[0];
      end=26+encode(b+26,b[23]);
      b[23]=uint8_t((b[23]<<4)|count);
#else
      b[3]=243; b[24]=count; b[25]=fields; b[26]=offsets[0];
      end+=encode(b+end,b[23]);
#endif
    } else {
      b[3]=242; b[28]=count; b[29]=fields; end=30;
      for(uint8_t i=1;i<count;++i) { put(b+end,offsets[i-1],2); end+=2; }
      end+=encode(b+end,b[27]);
    }
#if SATELINK_STABLE_SCHEMA && SATELINK_CAROUSEL==3
    carousel.attach(b,end);
#endif
    put(b+17,end-19,2); seal(b,end);
    if (port.write(b,end+2)!=size_t(end+2)) return false;
    seq+=count; used=count=0;
    return true;
  }
};
}
