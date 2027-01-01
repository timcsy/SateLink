#pragma once
#include <Arduino.h>
#include <new>
#include "FastPrint.h"
#include "AutoSchema.h"
#include "TemperatureBatch.h"
#include "SensorStream.h"
#include "SateLinkSignal.h"
#include "Downlink.h"
#include "RecoveryLink.h"

namespace SateLink {
using namespace SateLinkText;

// A single bound channel. Use FastPrint directly for custom/multiple streams.
class Channel {
  struct Route {
    Status submit(Channel &link, const Reading &s) {
      return link.send_(link,s);
    }
  };
  using Codec = FastPrint<Channel,Route>;
  struct Queue {
    uint32_t seq;
    TemperatureBatch<32> batch;
    Queue(uint8_t id,uint32_t flight,uint32_t first,uint16_t ms)
      :seq(first),batch(id,flight,seq,ms){}
    Status push(Channel &link,const Reading &s) {
      if (!batch.add(*link.out_,s.ms,s.centiC,s.valid)) return ShortWrite;
      if (batch.pending()>=link.key_ && !batch.flush(*link.out_)) return ShortWrite;
      return batch.pending()?Buffered:Sent;
    }
  };
  using Send = Status (*)(Channel &, const Reading &);
  Send send_=nullptr;
  using Drain = bool (*)(Channel &,bool);
  Drain drain_=nullptr;
  static bool drain(Channel &link,bool force) {
    auto &batch=link.queue_->batch;
    if (!batch.pending()) return true;
    bool ok=force ? batch.flush(*link.out_) : batch.poll(*link.out_,millis());
    if (!ok) return link.result(ShortWrite);
    if (!batch.pending()) link.last_=Sent;
    return true;
  }
  template<class Port> static auto writer(Port &port,int)
      -> decltype(port.write((const uint8_t *)nullptr,size_t(0)),port) { return port; }
  static Print &writer(Print &port,long) { return port; }
  template<class Port> static Status single(Channel &link,const Reading &r) {
    return Immediate().submit(writer(*static_cast<Port *>(link.out_),0),r);
  }
  static Status queued(Channel &link,const Reading &r) {
    return link.queue_->push(link,r);
  }
  // Link floating-point text conversion only for a text or debug port.
  using DecimalWriter = size_t (*)(Print &, double, int);
  DecimalWriter decimalWriter_=nullptr;
  static size_t writeDecimal(Print &port, double value, int digits) {
    return port.println(value,digits);
  }
  Print *out_=nullptr, *debug_=nullptr;
  Queue *queue_=nullptr;
  Codec codec_;
  uint32_t flight_=1, next_=1, errors_=0, debugErrors_=0;
  struct RateGate {
    uint32_t start;
    uint16_t hz, phase;
    bool timed;
    bool accept(uint32_t now) {
      uint32_t dt=now-start;
      if (timed) {
        // Keep the fractional remainder. Normal sampling needs no division.
        if (dt<1000) {
          uint32_t ticks=dt*hz+phase;
          if (ticks<1000) return false;
          phase=ticks<2000 ? ticks-1000 : ticks%1000;
        } else {
          phase=((dt%1000)*hz+phase)%1000;
        }
      }
      timed=true;
      start=now;
      return true;
    }
  };
  using Gate=bool (*)();
  Gate accept_=nullptr;
  uint8_t sensor_=18, key_=5;
  Schema schema_=SequencedTemperature;
  bool plain_=false, binary_=false, open_=false, skip_=false, failed_=false;
  Status last_=Pending;

  bool beginLine() {
    if (!out_) return false;
    open_=true;
    last_=Pending;
    failed_=false;
    skip_=accept_ && !accept_();
    return true;
  }
  bool result(Status s) {
    last_=s;
    if (s==ShortWrite || s==BadLine || s==TooLong) { ++errors_; return false; }
    return true;
  }
  template<class T> inline __attribute__((always_inline)) bool field(T value) {
    if (plain_) {
      open_=true;
      return codec_.print(value);
    }
    return routedField(value);
  }
  template<class T> static bool text(Print &port,T v) { return port.print(v)!=0; }
#ifdef __AVR__
  // Arduino Print divides a 32-bit value by ten for each digit. Keep the
  // common small sequence case in 16 bits, preserving larger values.
  static bool text(Print &port,unsigned long v) {
    if (v>UINT16_MAX) return port.print(v)!=0;
    uint16_t n=uint16_t(v);
    uint8_t digits[5], pos=5;
    do {
      digits[--pos]='0'+n%10;
      n/=10;
    } while (n);
    return port.write(digits+pos,5-pos)==size_t(5-pos);
  }
#endif
  template<class T> __attribute__((noinline)) bool routedField(T value) {
    if (!open_ && !beginLine()) return false;
    if (debug_ && !text(*debug_,value)) ++debugErrors_;
    if (skip_) return true;
    if (binary_) return codec_.print(value);
    if (!text(*out_,value)) failed_=true;
    return !failed_;
  }
  template<class T> bool decimal(T value,int digits) {
    if (plain_) {
      open_=false;
      codec_.println(value,digits);
      return result(codec_.status());
    }
    if (!open_ && !beginLine()) return false;
    if (debug_ && !decimalWriter_(*debug_,value,digits)) ++debugErrors_;
    open_=false;
    if (skip_) return result(Skipped);
    if (binary_) {
      codec_.println(value,digits);
      return result(codec_.status());
    }
    return result(decimalWriter_(*out_,value,digits) && !failed_ ? Sent:ShortWrite);
  }
  AutoSchema *formats_=nullptr;
  SchemaSync::Reader schemaInput_=nullptr;
  bool custom_=false;
  template<class T> bool customField(T v) {
    if (debug_ && !debug_->print(v)) ++debugErrors_;
    if (!skip_ && !(binary_ ? encode(v) : text(*out_,v))) failed_=true;
    return !failed_;
  }
  bool encode(const char *s) { return formats_->literal(s); }
  bool encode(char c) { const char s[]={c,0}; return c && encode(s); }
  template<class T> bool encode(T v) {
    return formats_->number(v<0 ? 0-uint64_t(v) : uint64_t(v),v<0);
  }
  bool customDecimal(double v,int digits) {
    if (!custom_) return false;
    if (debug_ && !debug_->print(v,digits)) ++debugErrors_;
    if (!skip_ && !(binary_ ? formats_->decimal(v,digits) : out_->print(v,digits)!=0)) failed_=true;
    return !failed_;
  }
  bool finishCustom() {
    custom_=open_=false;
    if (debug_ && !debug_->println()) ++debugErrors_;
    if (skip_) return result(Skipped);
    if (!binary_) return result(out_->println() && !failed_ ? Sent:ShortWrite);
    return result(failed_ ? BadLine:formats_->send(*out_,flight_,millis()));
  }
  bool startCustom(const char *s) {
    if ((drain_ && !drain_(*this,true)) || !beginLine()) return false;
    custom_=true;
    if (binary_) {
      static AutoSchema storage;
      if (!formats_) { formats_=&storage; formats_->reset(next_,schemaInput_); }
      formats_->start();
    }
    return customField(s);
  }
  Channel():codec_(*this){}
  Channel(const Channel&)=delete;
  Channel& operator=(const Channel&)=delete;
 public:
  static Channel &instance() {
    static Channel link;
    return link;
  }
  // The sketch owns UART setup. Never change baud or pins on an existing link.
  template<class Port> inline __attribute__((always_inline)) bool begin(Port &port,bool binary,Schema schema=SequencedTemperature,uint8_t sensor=18,
             uint32_t flight=1,uint32_t first=1) {
    if (sensor<18 || sensor>20 || open_ || !flush()) return false;
    formats_=nullptr;
#if SATELINK_SCHEMA_SYNC
    schemaInput_=binary ? SchemaSync::reader(port,0) : nullptr;
#endif
    send_=single<Port>; drain_=nullptr;
    out_=&port; debug_=nullptr; queue_=nullptr;
    decimalWriter_=binary ? nullptr : writeDecimal;
    plain_=binary; binary_=binary; sensor_=sensor; flight_=flight; next_=first; schema_=schema;
    key_=5; accept_=nullptr; last_=Pending; errors_=debugErrors_=0;
    new (&codec_) Codec(*this,schema,sensor,flight,first);
    return true;
  }
  bool setDebug(Print &usb) {
    if (!out_ || &usb==out_ || open_) return false;
    decimalWriter_=writeDecimal; plain_=false; debug_=&usb;
    return true;
  }
  void disableDebug() { if (!open_) { debug_=nullptr; plain_=binary_ && !accept_; } }
  bool setSampleRate(uint16_t hz) {
    if (!out_ || open_ || hz>1000) return false;
    static RateGate gate;
    gate={0,hz,0,false};
    accept_=nullptr;
    if (hz) accept_=[](){return gate.accept(millis());};
    plain_=binary_ && !hz && !debug_;
    return true;
  }
  bool setKeyframeInterval(uint8_t n) {
    if (n<1 || n>32 || open_ || !flush()) return false;
    key_=n; return true;
  }
  // Configure before sending. Storage is linked only when this option is used.
  inline __attribute__((always_inline)) bool setCompression(Compression mode,uint16_t maxWaitMs=500) {
    if (!out_ || open_ || last_!=Pending || (mode<OFF || mode>AUTO)) return false;
    if (mode==OFF) { if(queue_) send_=single<Print>; queue_=nullptr; drain_=nullptr; return true; }
    if (!binary_) return false;
    alignas(Queue) static uint8_t storage[sizeof(Queue)];
    send_=queued; drain_=drain;
    queue_=new (storage) Queue(sensor_,flight_,next_,maxWaitMs);
    if (mode==PACKED_DELTA) queue_->batch.setPacking(Packing::First);
    if (mode==DELTA_OF_DELTA) queue_->batch.setPacking(Packing::Second);
    if (mode==AUTO) queue_->batch.setPacking(Packing::Auto);
    return true;
  }
  bool drainCustom(bool force) {
    if (!formats_ || (!formats_->pending() && formats_->syncState()!=SchemaSync::Waiting)) return true;
    if (!formats_->drain(*out_,flight_,force)) return result(ShortWrite);
    if (!formats_->pending()) last_=Sent;
    return true;
  }
  SchemaSync::State schemaState() const {return formats_ ? formats_->syncState():SchemaSync::Idle;}
  bool poll() { return drainCustom(false) && (!drain_ || drain_(*this,false)); }
  bool flush() { return !open_ && drainCustom(true) && (!drain_ || drain_(*this,true)); }
  Status status() const { return open_?Pending:last_; }
  uint32_t errors() const { return errors_; }
  uint32_t debugErrors() const { return debugErrors_; }

  inline __attribute__((always_inline)) bool print(const char *s) {
    if (custom_) { if (!s) { failed_=true; return false; } return customField(s); }
    if (!open_ && s && s[0]=='$' && s[1] && strcmp(s,"$Temp,") && strcmp(s,SATELINK_PREFIX))
      return startCustom(s);
    if (!open_ && !drainCustom(true)) return false;
    return s && field(s);
  }
  bool print(char v) { return custom_ ? customField(v):field(int(v)); }
  bool print(unsigned int v) { return custom_ ? customField(v):field(v); }
  bool print(unsigned long v) { return custom_ ? customField(v):field(v); }
  bool print(int v) { return custom_ ? customField(v):field(v); }
  bool print(long v) { return custom_ ? customField(v):field(v); }
  bool print(double v,int digits=2) { return customDecimal(v,digits); }
  bool println(double v,int digits=2) {
    if (!custom_) return decimal(v,digits);
    customDecimal(v,digits); return finishCustom();
  }
  bool println(float v,int digits=2) {
    return custom_ ? println(double(v),digits):decimal(v,digits);
  }
  bool println(int v,int digits=2) {
    if (!custom_) return decimal(double(v),digits);
    customField(v); return finishCustom();
  }
  bool println(long v) { return custom_ ? (customField(v),finishCustom()):decimal(double(v),2); }
  bool println(unsigned long v) { return custom_ ? (customField(v),finishCustom()):decimal(double(v),2); }
  bool println(unsigned int v) { return println((unsigned long)v); }
  bool println() { return custom_ && finishCustom(); }
  bool println(const char *s) {
    if (custom_) { print(s); return finishCustom(); }
    if (!s || (!open_ && !drainCustom(true))) return false;
    if (plain_) {
      open_=false;
      codec_.println(s);
      return result(codec_.status());
    }
    if (!open_ && !beginLine()) return false;
    if (debug_ && !debug_->println(s)) ++debugErrors_;
    open_=false;
    if (skip_) return result(Skipped);
    if (binary_) {
      codec_.println(s);
      return result(codec_.status());
    }
    return result(out_->println(s) && !failed_ ? Sent:ShortWrite);
  }
  // Checked classroom formats only. Each call is one complete line.
  bool printf(const char *fmt,uint32_t seq,double c) {
    if (open_ || !fmt || schema_!=SequencedTemperature || strcmp(fmt,SATELINK_PREFIX "%lu,TEMP,%.2f"))
      return result(BadLine);
    print(SATELINK_PREFIX); print(seq); print(",TEMP,"); return println(c,2);
  }
  bool printf(const char *fmt,double c) {
    if (open_ || !fmt || schema_!=PlainTemperature || strcmp(fmt,"$Temp,%.2f"))
      return result(BadLine);
    print("$Temp,"); return println(c,2);
  }
};
}
using SateLink::DELTA;
static SateLink::Channel &Telemetry=SateLink::Channel::instance();
using SateLink::PACKED_DELTA;
using SateLink::DELTA_OF_DELTA;
using SateLink::AUTO;
