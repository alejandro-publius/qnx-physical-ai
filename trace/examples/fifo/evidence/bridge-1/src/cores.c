#define _QNX_SOURCE 1
#include <sys/neutrino.h>
#include <sys/syspage.h>
#include <stdio.h>
int main(void) {
    printf("CORES %u\n", (unsigned)_syspage_ptr->num_cpu);
    return 0;
}
