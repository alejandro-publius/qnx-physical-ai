/* Run every nonempty combination of Hub probes in the order suggested by
 * the source matcher. Each measurement starts an unmodified executable. */
#define _QNX_SOURCE 1
#define _POSIX_C_SOURCE 200809L
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
#ifdef __QNXNTO__
#include <sys/syspage.h>
#endif

extern char **environ;
static const char *const names[] = {"clock", "mutex", "pipe", "shm", "ipc", "pulse"};
static const int stride[] = {1, 10, 17, 26, 40};

int main(int argc, char **argv) {
    const int list = argc == 2 && !strcmp(argv[1], "--list");
    if (argc != 1 && !list) return 2;
#ifdef __QNXNTO__
    if (!list) printf("MATRIX 1 %u 5 63 500\n", (unsigned)_syspage_ptr->num_cpu);
#else
    if (!list) return 2;
#endif
    for (int r = 0; r < 5; r++) {
        for (int i = 0; i < 63; i++) {
            /* Each stride is coprime to 63. Vary which set goes first. */
            const int mask = (i * stride[r] + 13 * r) % 63 + 1;
            char steps[64] = "";
            for (int j = 0; j < 6; j++) {
                if (!(mask & (1 << j))) continue;
                size_t used = strlen(steps);
                int added = snprintf(steps + used, sizeof steps - used, "%s%s",
                                     used ? "," : "", names[j]);
                if (added < 0 || (size_t)added >= sizeof steps - used) return 1;
            }
            printf("RUN %d %d %d %s\n", r + 1, i + 1, mask, steps);
            if (list) continue;
            if (fflush(stdout)) return 1;
            char *args[] = {"hub-probes", "x86_64", steps, "500", NULL};
            pid_t pid;
            int status;
            int rc = posix_spawn(&pid, "/system/bin/hub-probes", NULL, NULL, args, environ);
            if (rc || waitpid(pid, &status, 0) != pid ||
                !WIFEXITED(status) || WEXITSTATUS(status) != 0) return 1;
            printf("DONE %ld 0\n", (long)pid);
        }
    }
    return fflush(stdout) ? 1 : 0;
}
