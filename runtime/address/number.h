/* Hub proposal. Preserve decimal input and allow explicit hexadecimal. */
#include <limits.h>
static int parse_number(const char *text, int *result) {
  if (!text || text[0] < '0' || text[0] > '9') return 0;
  int hex = text[0] == '0' && (text[1] == 'x' || text[1] == 'X');
  char *end = NULL;
  errno = 0;
  long value = strtol(text, &end, hex ? 16 : 10);
  if (errno || end == text || *end || value < 0 || value > INT_MAX) return 0;
  *result = (int)value;
  return 1;
}
