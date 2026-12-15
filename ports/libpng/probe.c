#include <png.h>
#include <setjmp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* Our 3 x 2 grayscale tile, with a single IDAT and a 12-byte IEND. */
static const png_byte tile[] = {
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x03,
    0x00, 0x00, 0x00, 0x02, 0x08, 0x00, 0x00, 0x00, 0x00, 0xb8, 0x1f, 0x39,
    0xc6,
    0x00, 0x00, 0x00, 0x10, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x50,
    0x48, 0x58, 0xc0, 0xf0, 0xa0, 0xc1, 0x01, 0x00, 0x0a, 0x28, 0x02, 0xc1,
    0x86, 0xf4, 0xaa, 0x7d,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82
};
enum { WIDTH = 3, HEIGHT = 2, IEND_BYTES = 12 };
typedef png_byte Frame[WIDTH * HEIGHT];
static const Frame expected = {32, 96, 160, 224, 128, 64};

struct Input {
    const png_byte *next;
    size_t remaining;
    int short_read;
};

static void PNGCBAPI read_error(png_structp png, png_const_charp message)
{
    const struct Input *in = png_get_error_ptr(png);
    if (!in->short_read)
        fprintf(stderr, "libpng: %s\n", message);
    png_longjmp(png, 1);
}

static void PNGCBAPI read_bytes(png_structp png, png_bytep dst, size_t count)
{
    struct Input *in = png_get_io_ptr(png);
    if (count > in->remaining) {
        in->short_read = 1;
        png_error(png, "incomplete tile");
    }
    memcpy(dst, in->next, count);
    in->next += count;
    in->remaining -= count;
}

static int render(struct Input *in, Frame before, Frame after)
{
    png_structp png = png_create_read_struct(PNG_LIBPNG_VER_STRING, in, read_error, NULL);
    if (!png)
        return 0;
    png_infop info = png_create_info_struct(png);
    if (!info) {
        png_destroy_read_struct(&png, NULL, NULL);
        return 0;
    }
    if (setjmp(png_jmpbuf(png))) {
        png_destroy_read_struct(&png, &info, NULL);
        return 0;
    }
    png_set_read_fn(png, in, read_bytes);
    png_read_info(png, info);
    if (png_get_image_width(png, info) != WIDTH ||
        png_get_image_height(png, info) != HEIGHT ||
        png_get_rowbytes(png, info) != WIDTH)
        png_error(png, "unexpected tile dimensions");

    Frame staged;
    for (size_t y = 0; y < HEIGHT; ++y) {
        png_bytep row = staged + y * WIDTH;
        png_read_row(png, row, NULL);
        memcpy(before + y * WIDTH, row, WIDTH);  /* Publish each row. */
    }
    png_read_end(png, NULL);
    memcpy(after, staged, sizeof staged);        /* Publish the complete tile. */
    png_destroy_read_struct(&png, &info, NULL);
    return 1;
}

/* Both displays start black. Every pixel in this tile is nonzero. */
static size_t visible(const Frame frame)
{
    size_t count = 0;
    for (size_t i = 0; i < sizeof(Frame); ++i)
        count += frame[i] != 0;
    return count;
}

static int check(const char *name, size_t length, int valid)
{
    struct Input in = {tile, length, 0};
    Frame before = {0}, after = {0};
    int ok = render(&in, before, after);
    printf("case=%s status=%s before_pixels=%zu after_pixels=%zu\n",
           name, ok ? "accepted" : "rejected", visible(before), visible(after));
    return ok == valid && in.short_read == !valid && in.remaining == 0 &&
           memcmp(before, expected, sizeof before) == 0 &&
           (valid ? memcmp(after, expected, sizeof after) == 0 : visible(after) == 0);
}

int main(void)
{
    printf("library=libpng version=%s\n", png_get_libpng_ver(NULL));
    int truncated = check("truncated", sizeof tile - IEND_BYTES, 0);
    int valid = check("valid", sizeof tile, 1);
    return truncated && valid ? EXIT_SUCCESS : EXIT_FAILURE;
}
