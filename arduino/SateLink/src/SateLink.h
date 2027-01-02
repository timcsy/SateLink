#pragma once
#include <Arduino.h>
#include <new>
#include <math.h>
#include <stdlib.h>
#include "FastPrint.h"
#include "AutoSchema.h"
#include "Transcript.h"
#include "TemperatureBatch.h"
#include "SensorStream.h"
#include "SateLinkSignal.h"
#include "Downlink.h"
#include "RecoveryLink.h"

namespace SateLink {
using namespace SateLinkText;

// A single bound channel. Use FastPrint directly for custom/multiple streams.
class Channel {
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
  Print *out_=nullptr, *debug_=nullptr;
  Queue *queue_=nullptr;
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
  bool binary_=false, open_=false, skip_=false, failed_=false;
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
  AutoSchema *formats_=nullptr;
  SchemaSync::Reader schemaInput_=nullptr;
#if SATELINK_INFER_LINES
  struct RoutedTranscript final : Transcript {
    int route(const uint8_t *p,uint8_t len,uint8_t wire,uint32_t now) override {
      Channel &link=instance();
      if(len>=12 && *p!='$' && link.formats().infer(p,len,wire,now)) {
        return link.formats_->send(*link.out_,link.flight_,now)==ShortWrite?-1:1;
      }
      return link.drainCustom(true)?0:-1;
    }
  } bytes_;
#else
  Transcript bytes_;
#endif
  uint32_t serial_=0;
  bool custom_=false;
  // 0: none, 1: prefix, 2: sequence, 3: temperature tag.
  uint8_t prefix_=0;
  bool generic_=false;
  bool beginBytes() {
    if(generic_) return true;
    if(!out_ || (drain_ && !drain_(*this,true))) return false;
#if !SATELINK_INFER_LINES
    if(!drainCustom(true)) return false;
#endif
    if(!open_ && !beginLine()) return false;
    generic_=true;
    bytes_.failed=false;
    bytes_.debug(nullptr);
    if(binary_ && !skip_) {
      if(custom_) formats_->replay(bytes_);
      if(prefix_) {
        bytes_.print(schema_==PlainTemperature?"$Temp,":SATELINK_PREFIX);
        if(prefix_>=2 && schema_!=PlainTemperature) bytes_.print(serial_);
        if(prefix_==3 && schema_!=PlainTemperature) bytes_.print(",TEMP,");
      }
    }
    bytes_.debug(debug_);
    custom_=false; prefix_=0;
    return true;
  }
  bool finishBytes(bool newline) {
    if(!generic_ && !beginBytes()) return false;
    if(!skip_) {
      if(binary_) {
        if(newline) bytes_.println();
        if(bytes_.failed || (!bytes_.ready() && !bytes_.emit())) failed_=true;
      } else if(newline) {
        if(debug_ && !debug_->println()) ++debugErrors_;
        if(!out_->println()) failed_=true;
      }
    }
    generic_=open_=false;
    return result(skip_?Skipped:failed_?ShortWrite:(bytes_.ready() || (formats_ && formats_->pending()))?Buffered:Sent);
  }
  template<class T> bool generic(T v) {
    if(!beginBytes()) return false;
    if(skip_) return true;
    if(!binary_ && debug_) debug_->print(v);
    if(!(binary_?static_cast<Print&>(bytes_):*out_).print(v)) failed_=true;
    return !failed_;
  }
  template<class T> bool customField(T v) {
    if(!skip_ && binary_ && !encode(v)) return generic(v);
    if(debug_ && !debug_->print(v)) ++debugErrors_;
    if(!skip_ && !binary_ && !text(*out_,v)) failed_=true;
    return !failed_;
  }
  bool encode(const char *s) { return formats_->literal(s); }
  bool encode(char c) { const char s[]={c,0}; return c && encode(s); }
  template<class T> bool encode(T v) {
    return formats_->number(v<0 ? 0-uint64_t(v) : uint64_t(v),v<0);
  }
  bool customDecimal(double v,int digits) {
    if(digits<0 || digits>32) {failed_=true;return false;}
    if(!custom_ || (!skip_ && binary_ && !formats_->decimal(v,digits))) {
      if(!beginBytes()) return false;
      if(skip_) return true;
      if(!binary_ && debug_) debug_->print(v,digits);
      if(!(binary_?static_cast<Print&>(bytes_):*out_).print(v,digits)) failed_=true;
      return !failed_;
    }
    if(debug_ && !debug_->print(v,digits)) ++debugErrors_;
    if(!skip_ && !binary_ && !out_->print(v,digits)) failed_=true;
    return !failed_;
  }
  bool drainLines() {
    if(!bytes_.ready()) return true;
    if(!bytes_.emit()) return result(ShortWrite);
    return result(formats_ && formats_->pending()?Buffered:Sent);
  }
  bool finishCustom() {
    if(generic_) return finishBytes(true);
    if(binary_ && !failed_ && !skip_ && !formats_->hasValues()) return finishBytes(true);
    custom_=open_=false;
    if (debug_ && !debug_->println()) ++debugErrors_;
    if (skip_) return result(Skipped);
    if (!binary_) return result(out_->println() && !failed_ ? Sent:ShortWrite);
    if(!drainLines()) return false;
    return result(failed_ ? BadLine:formats_->send(*out_,flight_,millis()));
  }
  AutoSchema &formats() {
    static AutoSchema storage;
    if (!formats_) { formats_=&storage; formats_->reset(next_,schemaInput_); }
    return *formats_;
  }
  bool startCustom(const char *s) {
    if (!drainLines() || (drain_ && !drain_(*this,true)) || !beginLine()) return false;
    custom_=true;
    if (binary_) {
      formats().start();
    }
    return customField(s);
  }
  Channel()=default;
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
    if (sensor<18 || sensor>20 || (open_ && !generic_) || !flush()) return false;
    formats_=nullptr;bytes_.reset(&port,flight,first);prefix_=0;generic_=custom_=false;
#if SATELINK_SCHEMA_SYNC
    schemaInput_=binary ? SchemaSync::reader(port,0) : nullptr;
#endif
    send_=single<Port>; drain_=nullptr;
    out_=&port; debug_=nullptr; queue_=nullptr;
    binary_=binary; sensor_=sensor; flight_=flight; next_=first; schema_=schema;
    key_=5; accept_=nullptr; last_=Pending; errors_=debugErrors_=0;
    return true;
  }
  bool setDebug(Print &usb) {
    if (!out_ || &usb==out_ || open_) return false;
    debug_=&usb;
    return true;
  }
  void disableDebug() { if (!open_) { debug_=nullptr; } }
  bool setSampleRate(uint16_t hz) {
    if (!out_ || open_ || hz>1000) return false;
    static RateGate gate;
    gate={0,hz,0,false};
    accept_=nullptr;
    if (hz) accept_=[](){return gate.accept(millis());};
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
  // Opt in only when the sketch polls after each burst of prints.
  bool groupLines(bool enable=true) {
    if(open_ || !flush()) return false;
    bytes_.groupLines(enable);
    return true;
  }
  bool poll() { return drainLines() && drainCustom(false) && (!drain_ || drain_(*this,false)); }
  bool flush() { if((custom_ || prefix_) && !beginBytes()) return false; if(generic_ && !finishBytes(false)) return false; return !open_ && drainLines() && drainCustom(true) && (!drain_ || drain_(*this,true)); }
  Status status() const { return open_?Pending:last_; }
  uint32_t errors() const { return errors_; }
  uint32_t debugErrors() const { return debugErrors_; }

  // Preserve the fixed temperature wire format. Defer the prefix and
  // sequence until the tag is known, so other suffixes can be replayed.
  bool print(const char *s) {
    if(!s || !out_) return false;
    if(!*s) return true;
    if(custom_) return customField(s);
    if(generic_ || !binary_) return generic(s);
    if(!open_ && s[0]=='$' && s[1] && strcmp(s,"$Temp,") &&
       !(strlen(s)>6 && s[6]==',' && (!memcmp(s+3,"GGA",3)||!memcmp(s+3,"RMC",3))))
      return startCustom(s);
    if(!open_ && ((schema_==SequencedTemperature && !strcmp(s,SATELINK_PREFIX)) ||
                  (schema_==PlainTemperature && !strcmp(s,"$Temp,")))) {
      if(!drainCustom(true) || !beginLine()) return false;
      prefix_=schema_==PlainTemperature?3:1;
    } else if(prefix_==2 && !strcmp(s,",TEMP,")) prefix_=3;
    else return generic(s);
    if(debug_) debug_->print(s);
    return true;
  }
  bool print(char c) {
    if(c=='\n') return write(uint8_t(c))==1;
    return custom_ ? customField(c):generic(c);
  }
  template<class T> bool integer(T v) {
    if(custom_) return customField(v);
    if(prefix_==1 && v>=0 && uint64_t(v)<=UINT32_MAX) {
      serial_=v;prefix_=2;
      if(debug_) debug_->print(v);
      return true;
    }
    return generic(v);
  }
  bool print(unsigned int v) {return integer(v);}
  bool print(unsigned long v) {return integer(v);}
  bool print(int v) {return integer(v);}
  bool print(long v) {return integer(v);}
  bool print(double v,int digits=2) {return customDecimal(v,digits);}
  bool print(float v,int digits=2) {return customDecimal(v,digits);}
  template<class T> auto print(T value,int radix) -> decltype(value%10,bool()) {
    if(radix==10) return integer(value);
    if(radix==0) return write(uint8_t(value))==1;
    if(radix<2 || radix>36) return false;
    unsigned long n=static_cast<unsigned long>(value);
    char buf[sizeof(n)*8+1]; char *p=buf+sizeof(buf);*--p=0;
    do {unsigned v=n%radix;*--p=char(v<10?'0'+v:'A'+v-10);n/=radix;}while(n);
    return print(p);
  }
  template<class T> auto print(const T &s)->decltype(s.c_str(),bool()) {return print(s.c_str());}
  template<class T> auto println(const T &s)->decltype(s.c_str(),bool()) {return println(s.c_str());}
  bool println() {
    if(custom_) return finishCustom();
    return finishBytes(true);
  }
  bool println(double v,int digits=2) {
    // At half-cent ties and near negative zero, preserve the board's own
    // Print rounding via the byte path rather than approximating it.
    if(prefix_==3 && digits==2 && v>=-327.68 && v<=327.67 &&
        !(signbit(v) && v>=-0.005) && fabs(fabs(v*100)-int(fabs(v*100))-0.5)>1e-7) {
      prefix_=0;open_=false;
      if(debug_) debug_->println(v,digits);
      if(skip_) return result(Skipped);
      const int16_t raw=int16_t(v*100+(v<0?-0.5:0.5));
      Reading sample={schema_==PlainTemperature?next_++:serial_,millis(),flight_,raw,sensor_,true};
      return drainLines() && drainCustom(true) && result(send_(*this,sample));
    }
    if(digits<0 || digits>32) {
      custom_=generic_=open_=false;prefix_=0;return result(BadLine);
    }
    if(!customDecimal(v,digits)) {
      if(custom_) return finishCustom();
      if(generic_) finishBytes(false);
      return result(BadLine);
    }
    return println();
  }
  bool println(float v,int digits=2) {return println(double(v),digits);}
  template<class T> auto println(T v,int radix) -> decltype(v%10,bool()) {if(!print(v,radix)) return false;return println();}
  template<class T> auto println(T v) -> decltype(v%10,bool()) {if(!print(v)) return false;return println();}
  bool println(const char *s) {
    if(!s || !out_) return result(BadLine);
    if(custom_) {print(s);return finishCustom();}
    if(binary_ && prefix_==3 && !strcmp(s,"NA")) {
      prefix_=0;open_=false;
      if(debug_) debug_->println(s);
      if(skip_) return result(Skipped);
      Reading sample={schema_==PlainTemperature?next_++:serial_,millis(),flight_,0,sensor_,false};
      return drainLines() && drainCustom(true) && result(send_(*this,sample));
    }
    if(binary_ && !open_ && *s=='$' && !drainLines()) return false;
    if(binary_ && !open_ && s[0]=='$' && strncmp(s,"$Temp,",6) &&
       !(strlen(s)>6 && s[6]==',' && (!memcmp(s+3,"GGA",3)||!memcmp(s+3,"RMC",3))) &&
       formats().csv(s)) {
      if ((drain_ && !drain_(*this,true)) || !beginLine()) return false;
      if(debug_) debug_->print(s);
      custom_=true;
      return finishCustom();
    }
    if(binary_ && !open_) {
      const bool plain=schema_==PlainTemperature;
      uint32_t seq=next_;int16_t raw;bool valid;
      if(detail::parseLine(s,!plain,seq,raw,valid) && !strpbrk(s,"\r\n")) {
        char canonical[48];
        const unsigned long magnitude=static_cast<unsigned long>(raw<0?-long(raw):raw);
        int n=plain?snprintf(canonical,sizeof canonical,"$Temp,"):
          snprintf(canonical,sizeof canonical,SATELINK_PREFIX "%lu,TEMP,",(unsigned long)seq);
        if(n<0 || size_t(n)>=sizeof canonical) return result(TooLong);
        if(valid) snprintf(canonical+n,sizeof canonical-n,"%s%u.%02u",
          raw<0?"-":"",unsigned(magnitude/100),unsigned(magnitude%100));
        else snprintf(canonical+n,sizeof canonical-n,"NA");
        if(!strcmp(s,canonical)) {
          if(!drainCustom(true) || !beginLine()) return false;
          open_=false;if(debug_) debug_->println(s);
          if(skip_) return result(Skipped);
          if(plain) ++next_;
          Reading sample={seq,millis(),flight_,raw,sensor_,valid};
          return drainLines() && drainCustom(true) && result(send_(*this,sample));
        }
      }
    }
    if(*s && !generic(s)) {if(generic_) finishBytes(false);return false;}
    return finishBytes(true);
  }
  size_t write(uint8_t c) {return write(&c,1);}
  size_t write(const char *s) {return s?write((const uint8_t*)s,strlen(s)):0;}
  size_t write(const uint8_t *p,size_t n) {
    if(!n || !p || !beginBytes()) return 0;
    if(skip_) {if(p[n-1]=='\n') finishBytes(false);return n;}
    if(!binary_ && debug_) debug_->write(p,n);
    size_t sent=(binary_?static_cast<Print&>(bytes_):*out_).write(p,n);
    if(sent!=n) failed_=true;
    if(p[n-1]=='\n' || failed_) finishBytes(false);
    return sent;
  }
  // Format exactly once for the common case. The two historical fixed
  // temperature overloads below retain their implicit line ending.
  template<typename... Args> bool printf(const char *fmt,Args... args) {
    if(!fmt) return result(BadLine);
    char local[192];
    int n=snprintf(local,sizeof local,fmt,args...);
    if(n<0) return result(BadLine);
    if(size_t(n)<sizeof local) return write((const uint8_t*)local,n)==size_t(n);
    if(n>4096) return result(TooLong);
    char *large=static_cast<char*>(malloc(size_t(n)+1));
    if(!large) return result(TooLong);
    bool ok=snprintf(large,n+1,fmt,args...)==n && write((const uint8_t*)large,n)==size_t(n);
    free(large);return ok;
  }
  bool printf(const char *fmt,uint32_t seq,float c) {return printf(fmt,seq,double(c));}
  bool printf(const char *fmt,uint32_t seq,double c) {
    if(fmt && schema_==SequencedTemperature && !strcmp(fmt,SATELINK_PREFIX "%lu,TEMP,%.2f")) {
      print(SATELINK_PREFIX);print(seq);print(",TEMP,");return println(c,2);
    }
    return printf<uint32_t,double>(fmt,seq,c);
  }
  bool printf(const char *fmt,double c) {
    if(fmt && schema_==PlainTemperature && !strcmp(fmt,"$Temp,%.2f")) {
      print("$Temp,");return println(c,2);
    }
    return printf<double>(fmt,c);
  }
};
}
using SateLink::DELTA;
static SateLink::Channel &Telemetry=SateLink::Channel::instance();
using SateLink::PACKED_DELTA;
using SateLink::DELTA_OF_DELTA;
using SateLink::AUTO;
