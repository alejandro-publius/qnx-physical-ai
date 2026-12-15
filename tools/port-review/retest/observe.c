/* Run only in the fixed suite assembled by build.sh. Child output stays
 * local. Report counts, process exits and whether the named group ran. */
#ifdef __QNXNTO__
#define _QNX_SOURCE 1
#include <sys/syspage.h>
#include <sys/utsname.h>
#ifndef __x86_64__
#error "This kit targets x86_64"
#endif
#elif defined(HUB_REQUIRE_QNX)
#error "Use the QNX 8 compiler"
#else
#define _POSIX_C_SOURCE 200809L
#endif
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

enum { RUNS = 3 };
static char dir[] = "/tmp/hub-retest-XXXXXX";
static char jpg[128], out[128], err[128];

static void check(int ok, const char *what) {
    if (!ok) {
        fprintf(stderr, "Incomplete retest: %s\n", what);
        exit(2);
    }
}

static void child_log(const char *path, int stream) {
    int fd = open(path, O_WRONLY|O_CREAT|O_TRUNC, 0600);
    if (fd < 0 || dup2(fd, stream) != stream) _exit(126);
    if (fd != stream) close(fd);
}

static int run(char *const args[]) {
    fflush(stdout);
    pid_t p = fork();
    check(p >= 0, "fork");
    if (!p) {
        child_log(out, STDOUT_FILENO);
        child_log(err, STDERR_FILENO);
        alarm(180);
        execv(args[0], args);
        _exit(127);
    }
    int status;
    pid_t child;
    do {child = waitpid(p, &status, 0);} while (child < 0 && errno == EINTR);
    check(child == p && WIFEXITED(status), "child exit");
    int rc = WEXITSTATUS(status);
    check(rc != 126 && rc != 127, "missing executable");
    return rc;
}

static void jpeg(char *program, char *bits, char *expected) {
    char *encode[] = {program, "-sample", "2x2", "-smooth", "1", "-dct", "int", "-opt",
                      "-precision", bits, "-outfile", jpg, "testorig.ppm", NULL};
    int enc = run(encode);
    struct stat s;
    int ready = !enc && !stat(jpg, &s) && s.st_size > 0;
    /* A comparator that always returns zero must fail this test. */
    char *good[] = {"./md5cmp", expected, jpg, NULL};
    char *bad[] = {"./md5cmp", "00000000000000000000000000000000", jpg, NULL};
    int match = ready ? run(good) : -1;
    int reject = ready ? run(bad) : -1;
    printf("JPEG %s %s %d %d %d %ld\n",
           program + 2, bits, enc, match, reject, ready ? (long)s.st_size : 0L);
    check(!enc && ready && !match && reject == 255, "JPEG reference or negative control");
    check(!unlink(jpg), "remove test output");
}

static void xml(int trial) {
    char *args[] = {"./runtest", "-v", "--out", dir, "Catalog and Threads regression tests", NULL};
    int status = run(args);
    FILE *log = fopen(out, "r");
    check(log != NULL, "runtest stdout");
    char line[2048];
    int group = 0, passed = 0, total = 0, lines = 0, warnings = 0, errors = 0;
    while (fgets(line, sizeof line, log)) {
        group += !strcmp(line, "## Catalog and Threads regression tests\n");
        passed += !strcmp(line, "Ran 500 tests, no errors\n");
        total += !strcmp(line, "Total 500 tests, no errors\n");
    }
    check(feof(log) && !ferror(log) && !fclose(log), "read stdout");
    log = fopen(err, "r");
    check(log != NULL, "runtest stderr");
    while (fgets(line, sizeof line, log)) {
        check(strchr(line, '\n') != NULL, "long or incomplete diagnostic");
        lines++;
        warnings += strstr(line, "I/O warning : failed to load") != NULL;
        errors += strstr(line, "parser error : Entity") != NULL;
    }
    check(feof(log) && !ferror(log) && !fclose(log), "read stderr");
    printf("XML %d %d %d %d %d %d %d %d\n", trial, status, group, passed, total, lines, warnings, errors);
    check(!status && group == 1 && passed == 1 && total == 1, "thread group result");
}

int main(void) {
    check(mkdtemp(dir) != NULL, "private output directory");
    snprintf(out, sizeof out, "%s/stdout", dir);
    snprintf(err, sizeof err, "%s/stderr", dir);
    snprintf(jpg, sizeof jpg, "%s/test.jpg", dir);
#ifdef __QNXNTO__
    struct utsname u;
    check(!uname(&u), "uname");
    printf("HUB-RETEST 1 %s %s x86_64 %u\n", u.sysname, u.release, (unsigned)_syspage_ptr->num_cpu);
#else
    puts("HUB-RETEST 1 HOST - - 0");
#endif
    char *bins[] = {"./cjpeg", "./cjpeg-static"};
    for (int b = 0; b < 2; b++) {
        jpeg(bins[b], "8", "388708217ac46273ca33086b22827ed8");
        jpeg(bins[b], "12", "7af8e60be4d9c227ec63ac9b6630855e");
    }
    for (int trial = 1; trial <= RUNS; trial++) xml(trial);
    check(!unlink(out) && !unlink(err) && !rmdir(dir), "remove temporary files");
    puts("END");
    return fflush(stdout) == EOF ? 2 : 0;
}
