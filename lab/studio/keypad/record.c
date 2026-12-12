/* Exercise the unchanged setup and scanner. The sample's infinite main loop
 * is replaced by two scans with a fixed gap and no wall-clock sleeps. */
#define main upstream_main
#include "sample.c"
#undef main
#undef usleep

enum { HOLD_MS = 245, GAP_MS = 200 };
static const int rows[] = {18, 23, 24, 25}, columns[] = {12, 16, 20, 21};

static struct keypad {
    unsigned row_mask, column_mask, high_mask;
    int active_row;
    int first, second, refuse_at, closed_reads;
    unsigned now;
    char trace[96];
    size_t length;
} board;

static void require(bool valid) {
    if (!valid) {
        fputs("Unexpected keypad GPIO operation\n", stderr);
        exit(2);
    }
}

static int line(const int pins[], int pin) {
    for (int i = 0; i < 4; ++i)
        if (pin == pins[i]) return i;
    exit(2);
}

int rpi_gpio_setup(int pin, unsigned configuration) {
    unsigned bit = 1u << line(rows, pin);
    require(configuration == GPIO_OUT && !(board.row_mask & bit));
    board.row_mask |= bit;
    return 0;
}

int rpi_gpio_setup_pull(int pin, unsigned configuration, unsigned pull) {
    unsigned bit = 1u << line(columns, pin);
    require(configuration == GPIO_IN && pull == GPIO_PUD_UP && !(board.column_mask & bit));
    board.column_mask |= bit;
    return 0;
}

int rpi_gpio_output(int pin, unsigned level) {
    int row = line(rows, pin);
    unsigned bit = 1u << row;
    require(board.row_mask & bit);
    if (level == GPIO_LOW) {
        require(board.high_mask == 15 && board.active_row == -1);
        board.active_row = row;
        board.high_mask &= ~bit;
    } else {
        require(level == GPIO_HIGH && !(board.high_mask & bit));
        require(board.active_row == -1 || board.active_row == row);
        board.active_row = -1;
        board.high_mask |= bit;
    }
    return 0;
}

int virtual_wait(unsigned microseconds) {
    require(board.active_row >= 0 && (microseconds == 10000 || microseconds == 100000));
    board.now += microseconds / 1000;
    require(board.now < 1000);
    return 0;
}

int rpi_gpio_input(int pin, unsigned *level) {
    int column = line(columns, pin);
    require(board.active_row >= 0 && (board.column_mask & (1u << column)));
    int cell = board.active_row * 4 + column;
    bool closed = board.now < HOLD_MS && (cell == board.first || cell == board.second);
    bool error = closed && ++board.closed_reads == board.refuse_at;
    /* Each pair encodes one physical row/column intersection and a result.
     * On a failed read the caller's level is deliberately untouched. */
    require(board.length + 2 < sizeof board.trace);
    board.trace[board.length++] = "0123456789abcdef"[cell];
    board.trace[board.length++] = error ? 'E' : closed ? 'L' : 'H';
    if (error) return GPIO_ERROR_MSG_NOT_SENT;
    *level = closed ? GPIO_LOW : GPIO_HIGH;
    return 0;
}

static void trial(int first, int second, int refuse_at) {
    int outputs[] = ROW_PINS, inputs[] = COL_PINS;
    board = (struct keypad){.active_row = -1, .first = first, .second = second, .refuse_at = refuse_at};
    require(init_gpio(outputs, inputs));
    require(board.row_mask == 15 && board.column_mask == 15 && board.high_mask == 15);
    printf("%s{\"cells\":[%d,%d],\"refuseAt\":%d,\"scans\":[",
           first < 0 ? "" : ",", first, second, refuse_at);
    for (int pass = 0; pass < 2; ++pass) {
        board.length = 0;
        char key = scan_keypad(outputs, inputs);
        require(board.high_mask == 15 && board.active_row == -1);
        board.trace[board.length] = '\0';
        printf("%s{\"trace\":\"%s\",\"end\":%u,\"key\":\"", pass ? "," : "", board.trace, board.now);
        if (key) putchar(key);
        fputs("\"}", stdout);
        board.now += GAP_MS;
    }
    fputs("]}", stdout);
}

int main(void) {
    printf("{\"holdMs\":%d,\"gapMs\":%d,\"runs\":[", HOLD_MS, GAP_MS);
    trial(-1, -1, 0);
    for (int first = 0; first < 16; ++first) {
        for (int error = 0; error <= 2; ++error) trial(first, -1, error);
        for (int second = first + 1; second < 16; ++second) trial(first, second, 0);
    }
    puts("]}");
    return fflush(stdout) == 0 ? 0 : 2;
}
