/* A batch of three synthetic readings, split after the second CSV row. */
#include <stdio.h>
#include <string.h>
#include <zlib.h>

static Bytef readings[] = "0,210\n1,211\n2,212\n";
enum { PREFIX = 12, BATCH = sizeof readings - 1, CAPACITY = 128 };

#define CHECK(expr) do { \
    if (!(expr)) { fprintf(stderr, "Check failed: %s\n", #expr); return 1; } \
} while (0)

struct consumer {
    Bytef bytes[CAPACITY];
    size_t count;
};

/* Expose only the newly available bytes to each consumer. */
static void publish(struct consumer *out, const z_stream *stream,
                    const Bytef *staged, int status, int wait_for_end)
{
    if (status == Z_STREAM_END || (!wait_for_end && status == Z_OK)) {
        memcpy(out->bytes + out->count, staged + out->count,
               stream->total_out - out->count);
        out->count = stream->total_out;
    }
}

static const char *status_name(int status)
{
    switch (status) {
    case Z_STREAM_END: return "Z_STREAM_END";
    case Z_DATA_ERROR: return "Z_DATA_ERROR";
    case Z_BUF_ERROR:  return "Z_BUF_ERROR";
    default:           return "unexpected";
    }
}

static int replay(const char *name, Bytef *wire, uInt split, uInt length,
                  int expected)
{
    struct consumer before = {0}, after = {0};
    Bytef staged[CAPACITY];
    z_stream stream = {0};
    CHECK(inflateInit(&stream) == Z_OK);
    stream.next_in = wire;
    stream.avail_in = split;
    stream.next_out = staged;
    stream.avail_out = sizeof staged;

    int first = inflate(&stream, Z_NO_FLUSH);
    publish(&before, &stream, staged, first, 0);
    publish(&after, &stream, staged, first, 1);
    int prefix_ok = first == Z_OK && stream.avail_in == 0 &&
                    before.count == PREFIX && after.count == 0 &&
                    memcmp(before.bytes, readings, PREFIX) == 0;

    /* End of input is known here. A truncated batch has no second chunk. */
    stream.avail_in = length - split;
    int last = inflate(&stream, Z_FINISH);
    publish(&before, &stream, staged, last, 0);
    publish(&after, &stream, staged, last, 1);
    CHECK(inflateEnd(&stream) == Z_OK);

    printf("case=%s status=%s before_bytes=%zu after_bytes=%zu\n",
           name, status_name(last), before.count, after.count);
    CHECK(prefix_ok);
    CHECK(last == expected && stream.avail_in == 0);
    CHECK(stream.total_out == (expected == Z_BUF_ERROR ? PREFIX : BATCH));
    CHECK(before.count == (expected == Z_STREAM_END ? BATCH : PREFIX));
    CHECK(after.count == (expected == Z_STREAM_END ? BATCH : 0));
    CHECK(memcmp(before.bytes, readings, before.count) == 0);
    CHECK(memcmp(after.bytes, readings, after.count) == 0);
    return 0;
}

int main(void)
{
    Bytef wire[CAPACITY];
    z_stream stream = {0};
    CHECK(deflateInit(&stream, Z_DEFAULT_COMPRESSION) == Z_OK);
    stream.next_out = wire;
    stream.avail_out = sizeof wire;
    stream.next_in = readings;
    stream.avail_in = PREFIX;
    int first = deflate(&stream, Z_SYNC_FLUSH);
    uInt split = (uInt)stream.total_out;
    int prefix_ok = first == Z_OK && stream.avail_in == 0 && stream.avail_out > 0;

    stream.avail_in = BATCH - PREFIX;
    int last = deflate(&stream, Z_FINISH);
    uInt length = (uInt)stream.total_out;
    CHECK(deflateEnd(&stream) == Z_OK);
    CHECK(prefix_ok && last == Z_STREAM_END && length > split);

    printf("library=zlib version=%s\n", zlibVersion());
    CHECK(replay("truncated", wire, split, split, Z_BUF_ERROR) == 0);
    CHECK(replay("valid", wire, split, length, Z_STREAM_END) == 0);
    wire[length - 1] ^= 1;  /* Damage the Adler-32 trailer only. */
    CHECK(replay("corrupt_tail", wire, split, length, Z_DATA_ERROR) == 0);
    return 0;
}
