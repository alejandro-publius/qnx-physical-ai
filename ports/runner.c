/* Stage beside the original probe.c and supply their combined SHA-256 at build time. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/utsname.h>

#define main hub_probe_main
#include "probe.c"
#undef main

/* Report the binary architecture, even on a host running under translation. */
#if defined(__x86_64__) || defined(__X86_64__)
#define HUB_ARCH "x86_64"
#elif defined(__aarch64__) || defined(__arm64__) || defined(__AARCH64__)
#define HUB_ARCH "aarch64"
#else
#define HUB_ARCH "other"
#endif

static int hub_token(const char *s)
{
    const char *allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._+-";
    return *s && s[strspn(s, allowed)] == '\0';
}

int main(void)
{
    static const char source[] = HUB_SOURCE_SHA256;
    struct utsname host;
    if (sizeof source != 65 || strspn(source, "0123456789abcdefABCDEF") != 64 ||
        uname(&host) < 0 || !hub_token(host.sysname) ||
        !hub_token(host.release) || !hub_token(host.machine))
        return EXIT_FAILURE;

    if (printf("hub_port=1 source=%s system=%s release=%s machine=%s arch=" HUB_ARCH "\n",
               source, host.sysname, host.release, host.machine) < 0 || fflush(stdout))
        return EXIT_FAILURE;

    int status = hub_probe_main();
    if (fflush(stdout) || ferror(stdout) || status != 0)
        return EXIT_FAILURE;
    if (puts("hub_end=ok") == EOF || fflush(stdout))
        return EXIT_FAILURE;
    return EXIT_SUCCESS;
}
