/* In the same translation unit as the application adapter. Only the stdin
 * main is renamed. No reference answers or expected outcomes are in the VM.
 * The host reassembles all 56 bytes for every case, including failures. */
#include "driver.h"
static const uint8_t cases[] =
#include "cases.inc"
;
enum { N = (sizeof cases - 1) / INPUT_BYTES, SIZE = N * OUTPUT_BYTES };
_Static_assert((sizeof cases - 1) % INPUT_BYTES == 0, "partial case");
static uint8_t observations[SIZE];
static uint32_t previous[65536];
static unsigned column;

static void emit(unsigned byte) {
    static const char hex[] = "0123456789abcdef";
    putchar(hex[(byte & 255) >> 4]);
    putchar(hex[byte & 15]);
    if (++column == 64) { putchar('\n'); column = 0; }
}

/* Literal 0..127, 255 + escaped byte, or 128..254 + LE distance
 * to copy 4..130 bytes. A collision only loses compression. */
static void encode(void) {
    for (unsigned i=0; i<SIZE;) {
        unsigned n=0, distance=0;
        if (i+4<=SIZE) {
            uint32_t key=0;
            for (unsigned j=0; j<4; j++) key |= (uint32_t)observations[i+j] << (j*8);
            const unsigned slot=(key*UINT32_C(2654435761))>>16;
            const unsigned at=previous[slot];
            previous[slot]=i+1;
            if (at && i+1-at<=65535) {
                distance=i+1-at;
                while (n<130 && i+n<SIZE && observations[i+n]==observations[i+n-distance]) ++n;
            }
        }
        if (n>=4) {
            emit(128+n-4); emit(distance & 255); emit(distance>>8); i+=n;
        } else {
            if (observations[i]>=128) emit(255);
            emit(observations[i++]);
        }
    }
    if (column) putchar('\n');
}

int main(void) {
    if (sizeof(float)!=4) return 2;
    for (unsigned i=0; i<N; ++i) {
        memcpy(request(),cases+i*INPUT_BYTES,INPUT_BYTES);
        memcpy(observations+i*OUTPUT_BYTES,run(),OUTPUT_BYTES);
        if (observations[i*OUTPUT_BYTES+7]) return 4;
    }
    printf("ROWS %u %u\n",(unsigned)N,(unsigned)SIZE);
    encode();
    puts("END-ROWS");
    return ferror(stdout) || fflush(stdout)!=0;
}
