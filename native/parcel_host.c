#include "stream.h"

#include <stdlib.h>

struct local_feed { struct observer policy; FILE *out; };
static int replay(void *arg, const char *line) {
    struct local_feed *feed = arg;
    char receipt[RECEIPT_BYTES];
    format_receipt(&feed->policy, line, receipt);
    return fprintf(feed->out, "%s\n", receipt) < 0 ? -1 : 0;
}

int main(void) {
    struct local_feed feed = { .out = stdout };
    observer_init(&feed.policy);
    if (csv_drive(stdin, stdout, replay, &feed) < 0) {
        perror("parcel-host: CSV I/O");
        return EXIT_FAILURE;
    }
    return EXIT_SUCCESS;
}
