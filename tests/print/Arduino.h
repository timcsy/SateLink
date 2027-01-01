#pragma once
#include <cstdio>
#include <cstring>
#include <cstdint>
#include <string>
#include <cmath>
#define ARDUINO 10819
extern uint32_t tick;
inline uint32_t millis() {return tick;}
class Print {
public:
 void setWriteError() {}
 virtual size_t write(uint8_t)=0;
 virtual size_t write(const uint8_t *p,size_t n) {
   size_t i=0;while (i<n && write(p[i])) ++i;return i;
 }
 size_t print(const char *s){return write((const uint8_t*)s,strlen(s));}
 size_t print(char c){return write(c);}
 template<class T> size_t print(T v){return print(std::to_string(v).c_str());}
 size_t print(double v,int d) {
   char b[128];snprintf(b,sizeof b,"%.*f",d,v);return print((const char*)b);
 }
 size_t println(){return print("\r\n");}
 size_t println(const char *s){size_t n=print(s);return n+println();}
 size_t println(double v,int d){size_t n=print(v,d);return n+println();}
};
