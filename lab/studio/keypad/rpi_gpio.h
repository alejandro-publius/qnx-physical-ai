/* Host-only subset used by the numeric keypad sample. */
#ifndef HUB_KEYPAD_GPIO_H
#define HUB_KEYPAD_GPIO_H

enum { GPIO_IN = 0, GPIO_OUT = 1, GPIO_PUD_UP = 1, GPIO_LOW = 4, GPIO_HIGH = 8 };
enum { GPIO_ERROR_MSG_NOT_SENT = -2 };

int rpi_gpio_setup(int pin, unsigned configuration);
int rpi_gpio_setup_pull(int pin, unsigned configuration, unsigned pull);
int rpi_gpio_output(int pin, unsigned level);
int rpi_gpio_input(int pin, unsigned *level);
int virtual_wait(unsigned microseconds);
#define usleep virtual_wait

#endif
