// Recorded by matchPorts against the exact public files below. No upstream source is bundled.
// Run node ports/reference.mjs <id> <file> against a matching checkout to reproduce.
export const references = {
  "libpng": {
    "label": "OpenCV 4.10.0",
    "path": "modules/imgcodecs/src/grfmt_png.cpp",
    "url": "https://github.com/opencv/opencv/blob/71d3237a093b60a27601c20e9ee6c3e52154e8b1/modules/imgcodecs/src/grfmt_png.cpp",
    "blob": "aca73bd000fc543ef3f5ed549e85599720ca006e",
    "sha256": "c975bba1a74e0a3427210550fcc6c39ffb78ef9a1e2454bbc0a7bf06a2722876",
    "matches": [
      {
        "id": "libpng",
        "line": 61,
        "token": "png.h"
      },
      {
        "id": "zlib",
        "line": 62,
        "token": "zlib.h"
      }
    ]
  },
  "sqlite": {
    "label": "CPython v3.13.0",
    "path": "Modules/_sqlite/connection.h",
    "url": "https://github.com/python/cpython/blob/60403a5409ff2c3f3b07dd2ca91a7a3e096839c7/Modules/_sqlite/connection.h",
    "blob": "7a748ee3ea0c5811cf7567aa7e7947b5c5ddd50c",
    "sha256": "7e670783b112ffa14a786a9f4ec80ae5bf7c31a36a5083f77945b999a964849b",
    "matches": [
      {
        "id": "sqlite",
        "line": 32,
        "token": "sqlite3.h"
      }
    ]
  },
  "curl": {
    "label": "Git v2.48.0",
    "path": "http.h",
    "url": "https://github.com/git/git/blob/fbe8d3079d4a96aeb4e4529cc93cc0043b759a05/http.h",
    "blob": "46e334c2c2f239bceb5089105b26abd14e5a4387",
    "sha256": "1f22007e28298663e30c5983e4f8d076461e2ff9ef7d65250be3d36027f0e01a",
    "matches": [
      {
        "id": "curl",
        "line": 8,
        "token": "curl/curl.h"
      }
    ]
  },
  "zlib": {
    "label": "Node.js v22.14.0",
    "path": "src/node_zlib.cc",
    "url": "https://github.com/nodejs/node/blob/5d2feb257bcee090e57900eb51720171a6aa92f3/src/node_zlib.cc",
    "blob": "90307cd4984ae5aa55386f2980ad9cd540322dfd",
    "sha256": "263ed3de08020bbaff65f57e002468c527c39357d71c50043750a6248119e649",
    "matches": [
      {
        "id": "zlib",
        "line": 37,
        "token": "zlib.h"
      }
    ]
  }
};
