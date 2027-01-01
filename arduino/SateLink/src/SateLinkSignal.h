#pragma once
#include "SensorStream.h"

// Application-defined quantity, signed 32-bit raw units. Reserve a code per
// quantity and a source per physical probe. Document units outside the radio.
namespace SateLink {
template<uint8_t Code> struct Scalar {
  static_assert(Code>=128,"Custom channels start at 128");
  enum { code=Code, fields=1 };
  int32_t raw;
  static uint8_t width(uint8_t){return 32;}
  uint32_t get(uint8_t) const {return uint32_t(raw);}
};
template<uint8_t Code,uint8_t Batch=8>
using Signal = SensorStream<Scalar<Code>,Batch>;
}
