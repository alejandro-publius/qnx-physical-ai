/* Resolve a firmware redirect in memory. No HTTP request is made. */
#include <curl/curl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define ORIGIN "https://updates.example.invalid"
#define REQUEST_URL ORIGIN "/firmware/v2/current.bin"

static CURLUcode resolve(const char *base, const char *location, char **path)
{
    CURLU *url = curl_url();
    if (!url)
        return CURLUE_OUT_OF_MEMORY;

    CURLUcode rc = curl_url_set(url, CURLUPART_URL, base, 0);
    if (rc == CURLUE_OK)
        rc = curl_url_set(url, CURLUPART_URL, location, 0);
    if (rc == CURLUE_OK)
        rc = curl_url_get(url, CURLUPART_PATH, path, 0);
    curl_url_cleanup(url);
    return rc;
}

static int check(const char *name, const char *location,
                 const char *expected_before, const char *expected_after)
{
    char *before = NULL, *after = NULL;
    /* Dropping the request path loses the directory for relative redirects. */
    CURLUcode rc = resolve(ORIGIN, location, &before);
    if (rc == CURLUE_OK)
        rc = resolve(REQUEST_URL, location, &after);

    int ok = 0;
    if (rc != CURLUE_OK) {
        fprintf(stderr, "%s: libcurl URL error %d\n", name, (int)rc);
    } else {
        printf("case=%s status=CURLUE_OK before_path=%s after_path=%s\n",
               name, before, after);
        ok = strcmp(before, expected_before) == 0 &&
             strcmp(after, expected_after) == 0;
        if (!ok)
            fprintf(stderr, "%s: expected %s and %s\n",
                    name, expected_before, expected_after);
    }
    curl_free(before);
    curl_free(after);
    return ok;
}

int main(void)
{
    if (curl_global_init(CURL_GLOBAL_DEFAULT) != CURLE_OK) {
        fputs("libcurl initialization failed\n", stderr);
        return EXIT_FAILURE;
    }
    const curl_version_info_data *info = curl_version_info(CURLVERSION_NOW);
    if (!info || !info->version) {
        fputs("libcurl version unavailable\n", stderr);
        curl_global_cleanup();
        return EXIT_FAILURE;
    }
    printf("library=curl version=%s\n", info->version);
    int ok = check("relative", "board.bin", "/board.bin", "/firmware/v2/board.bin")
          && check("root", "/board.bin", "/board.bin", "/board.bin")
          && check("parent", "../stable/board.bin", "/stable/board.bin",
                   "/firmware/stable/board.bin");
    curl_global_cleanup();
    return ok ? EXIT_SUCCESS : EXIT_FAILURE;
}
