enum Phase { Ground };
enum Event : uint8_t { Quiet, FirstEvent, SecondEvent, ThirdEvent };
struct FlightState {
  Phase phase=Ground;
  Event event=Quiet;
  uint32_t since=0,duration=0;
  void trigger(Event e,uint32_t now,uint32_t ms=15000) {
    event=e;since=now;duration=ms;
  }
  Event active(uint32_t now) const {return now-since<duration?event:Quiet;}
};
enum Traffic { Other, Fix, Height, Barometer, Accel, Gyro, Health, Thermal, Power, Attitude, Light, Humidity, LegacyMotion };
inline Traffic traffic(const uint8_t *p,size_t n) {
  switch(p[3]) {
    case 0xe4: return n>=24 && p[19]>=1 && p[19]<=5 ? Traffic(p[19]) : Other;
    case 1: case 126:return Health;
    case 32:return Fix;
    case 33:return Humidity;
    case 34:return Barometer;
    case 35:case 226:case 227:return Thermal;
    case 48:return LegacyMotion;
    case 49:return Attitude;
    case 64:return Power;
    case 16:return Light;
    default:return Other;
  }
}

// Synthetic instrument: preserve time references, then motion during a transient.
inline uint8_t priority(Traffic c,Phase,Event e){
  if(c==Fix)return 30;
  if(c==Accel || c==Gyro)return e==Quiet?1:16;
  return 6;
}
