/* Host-only GPIO recorder for two reviewed seven-segment sample programs.
 * Pin numbers model logic levels. No driver, device, or timer is accessed.
 * Each virtual sleep records the selected digit as one byte, A..G plus DP. */
#ifndef QNX_HUB_DISPLAY_LAB_H
#define QNX_HUB_DISPLAY_LAB_H
#include <stdio.h>
#include <stdlib.h>

enum { GPIO_LOW = 0, GPIO_HIGH = 1, GPIO_OUT = 2 };
enum {
    GPIO5 = 5, GPIO6 = 6, GPIO12 = 12, GPIO13 = 13, GPIO18 = 18,
    GPIO19 = 19, GPIO20 = 20, GPIO21 = 21, GPIO23 = 23, GPIO24 = 24,
    GPIO25 = 25, GPIO26 = 26
};

static int ready[27], level[27], seen[27];
static unsigned ticks;
#if WIDTH == 4
static const int segments[] = {23, 6, 20, 5, 24, 19, 12, 21};
static const int select_pin[] = {18, 13, 26, 25};
enum { scans = 10, values = 10000 };
#elif WIDTH == 1
static const int segments[] = {19, 26, 25, 20, 21, 13, 6, 12};
enum { scans = 1, values = 10 };
#else
#error "Choose one or four digits."
#endif

static int rpi_gpio_setup(int pin, int direction) {
    if (pin < 0 || pin >= 27 || direction != GPIO_OUT) return -1;
    ready[pin] = 1;
    return 0;
}

static void rpi_gpio_output(int pin, int state) {
    if (pin < 0 || pin >= 27 || !ready[pin] ||
        (state != GPIO_LOW && state != GPIO_HIGH)) exit(2);
    level[pin] = state;
    seen[pin] = 1;
}

static void capture_digit(unsigned usec) {
    unsigned bits = 0;
    const unsigned column = ticks % WIDTH;
#if WIDTH == 4
    if (usec != 1000) exit(2);
    for (unsigned i = 0; i < WIDTH; ++i) {
        int pin = select_pin[i];
        if (!seen[pin] || (level[pin] == GPIO_LOW) != (column == i)) exit(2);
    }
#else
    if (usec != 1000000) exit(2);
#endif
    for (unsigned i = 0; i < 8; ++i) {
        if (!seen[segments[i]]) exit(2);
        bits |= (unsigned)level[segments[i]] << i;
    }
    /* A timed outage in the model, independent of the value the app wrote.
     * Blank the middle bar in the units position for one count interval. */
    if (FAULT && ticks / (WIDTH * scans) == 8 && column == WIDTH - 1)
        bits &= ~(1u << 6);
    if (putchar((int)bits) == EOF) exit(2);
    if (++ticks == values * WIDTH * scans) exit(fflush(stdout) == 0 ? 0 : 2);
}
#define usleep capture_digit
#endif
