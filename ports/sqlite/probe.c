/* A missing sample must not leave a device event without a reading. */
#include <sqlite3.h>
#include <stdio.h>
#include <stdlib.h>

enum write_mode { SEPARATE_WRITES, ONE_TRANSACTION };
enum sample { MISSING_SAMPLE, VALID_SAMPLE };

static int execute(sqlite3 *db, const char *sql)
{
    return sqlite3_exec(db, sql, NULL, NULL, NULL);
}

/* The device keeps the same event ID when it retries a delivery. */
static int record(sqlite3 *db, enum write_mode mode, enum sample sample)
{
    if (mode == ONE_TRANSACTION) {
        int rc = execute(db, "BEGIN");
        if (rc != SQLITE_OK)
            return rc;
    }

    int rc = execute(db, "INSERT INTO events(id) VALUES(42)");
    if (rc == SQLITE_OK) {
        rc = execute(db, sample == MISSING_SAMPLE
            ? "INSERT INTO readings(event_id, humidity_pct) VALUES(42, NULL)"
            : "INSERT INTO readings(event_id, humidity_pct) VALUES(42, 57)");
    }

    if (mode == ONE_TRANSACTION) {
        if (rc == SQLITE_OK)
            rc = execute(db, "COMMIT");
        /* A failed statement can leave the enclosing transaction open. */
        if (rc != SQLITE_OK && !sqlite3_get_autocommit(db)) {
            int rollback = execute(db, "ROLLBACK");
            if (rollback != SQLITE_OK)
                return rollback;
        }
    }
    return rc;
}

static int check(sqlite3 *db, const char *name, int rc, int expected,
                 int events, int readings, int orphans, int complete)
{
    if (rc != expected || !sqlite3_get_autocommit(db)) {
        fprintf(stderr, "%s: expected SQLite code %d, got %d, autocommit=%d\n",
                name, expected, rc, sqlite3_get_autocommit(db));
        return 0;
    }

    /* Read the stored rows independently of the write results. */
    const char *sql =
        "SELECT (SELECT count(*) FROM events),"
        "       (SELECT count(*) FROM readings),"
        "       (SELECT count(*) FROM events e LEFT JOIN readings r"
        "          ON e.id = r.event_id WHERE r.event_id IS NULL),"
        "       (SELECT count(*) FROM events e JOIN readings r"
        "          ON e.id = r.event_id WHERE e.id = 42 AND r.humidity_pct = 57)";
    sqlite3_stmt *stmt = NULL;
    if (sqlite3_prepare_v2(db, sql, -1, &stmt, NULL) != SQLITE_OK ||
        sqlite3_step(stmt) != SQLITE_ROW) {
        fprintf(stderr, "%s: count query failed: %s\n", name, sqlite3_errmsg(db));
        sqlite3_finalize(stmt);
        return 0;
    }
    int e = sqlite3_column_int(stmt, 0);
    int r = sqlite3_column_int(stmt, 1);
    int o = sqlite3_column_int(stmt, 2);
    int c = sqlite3_column_int(stmt, 3);
    if (sqlite3_finalize(stmt) != SQLITE_OK || e != events || r != readings ||
        o != orphans || c != complete) {
        fprintf(stderr, "%s: unexpected counts: %d %d %d %d\n", name, e, r, o, c);
        return 0;
    }

    const char *status = rc == SQLITE_OK ? "SQLITE_OK" :
        rc == SQLITE_CONSTRAINT_NOTNULL ? "SQLITE_CONSTRAINT_NOTNULL" :
        "SQLITE_CONSTRAINT_PRIMARYKEY";
    printf("case=%s status=%s events=%d readings=%d orphans=%d complete=%d\n",
           name, status, e, r, o, c);
    return 1;
}

static int run(enum write_mode mode)
{
    sqlite3 *db = NULL;
    int ok = 0;
    if (sqlite3_open(":memory:", &db) != SQLITE_OK ||
        sqlite3_extended_result_codes(db, 1) != SQLITE_OK ||
        execute(db, "PRAGMA foreign_keys = ON;"
                    "CREATE TABLE events(id INTEGER PRIMARY KEY);"
                    "CREATE TABLE readings("
                    "  event_id INTEGER NOT NULL UNIQUE REFERENCES events(id),"
                    "  humidity_pct INTEGER NOT NULL CHECK(humidity_pct BETWEEN 0 AND 100)"
                    ");") != SQLITE_OK) {
        fprintf(stderr, "SQLite setup failed: %s\n", sqlite3_errmsg(db));
    } else if (mode == SEPARATE_WRITES) {
        ok = check(db, "baseline", record(db, mode, MISSING_SAMPLE),
                   SQLITE_CONSTRAINT_NOTNULL, 1, 0, 1, 0);
    } else {
        ok = check(db, "rollback", record(db, mode, MISSING_SAMPLE),
                   SQLITE_CONSTRAINT_NOTNULL, 0, 0, 0, 0)
          && check(db, "retry", record(db, mode, VALID_SAMPLE),
                   SQLITE_OK, 1, 1, 0, 1)
          && check(db, "redelivery", record(db, mode, VALID_SAMPLE),
                   SQLITE_CONSTRAINT_PRIMARYKEY, 1, 1, 0, 1);
    }
    if (sqlite3_close(db) != SQLITE_OK) {
        fputs("SQLite close failed\n", stderr);
        return 0;
    }
    return ok;
}

int main(void)
{
    printf("library=sqlite version=%s\n", sqlite3_libversion());
    return run(SEPARATE_WRITES) && run(ONE_TRANSACTION) ? EXIT_SUCCESS : EXIT_FAILURE;
}
