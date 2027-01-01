// Capture raw UART0 output from a compiled Uno sketch. No terminal conversions.
#include <sim_avr.h>
#include <sim_elf.h>
#include <avr_uart.h>
#include <stdio.h>
static void emit(struct avr_irq_t *irq, uint32_t value, void *ctx) {
  (void)irq;
  (void)ctx;
  putchar(value & 255);
}
int main(int argc,char **argv) {
  elf_firmware_t fw = {0};
  if(argc != 2 || elf_read_firmware(argv[1], &fw))return 1;
  avr_t *avr = avr_make_mcu_by_name("atmega328p");
  if(!avr || avr_init(avr))return 2;
  avr->frequency=16000000;
  avr_load_firmware(avr,&fw);
  uint32_t flags=0;
  avr_ioctl(avr,AVR_IOCTL_UART_SET_FLAGS('0'),&flags);
  avr_irq_register_notify(avr_io_getirq(avr,AVR_IOCTL_UART_GETIRQ('0'),UART_IRQ_OUTPUT),emit,NULL);
  while(avr->cycle<56000000) {
    int state=avr_run(avr);
    if(state==cpu_Done||state==cpu_Crashed)return 3;
  }
  avr_terminate(avr);
  return 0;
}
