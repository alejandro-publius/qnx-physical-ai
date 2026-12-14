/* Host observation only. Stop at the very first driver call. */
#ifndef ADDRESS_TRIAL_H
#define ADDRESS_TRIAL_H
#include <stdio.h>
#include <stdlib.h>
#define EOK 0
#define PCA9685_DEFAULT_I2C_BUS 1
#define PCA9685_DEFAULT_I2C_ADDR 64
typedef struct { int unused; } pwm_driver_pca9685_t;
static int pwm_driver_pca9685_init(pwm_driver_pca9685_t *driver, int bus, int address) {
  (void)driver;
  printf("%d %d\n", bus, address);
  exit(0);
}
#define pwm_driver_pca9685_destroy(...) abort()
#define pwm_driver_pca9685_soft_reset(...) (abort(), 1)
#define pwm_driver_pca9685_set_frequency(...) (abort(), 1)
#define pwm_driver_pca9685_set_pwm(...) abort()
#define pwm_driver_pca9685_set_pwm_all(...) abort()
#endif
