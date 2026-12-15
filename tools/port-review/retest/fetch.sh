#!/usr/bin/env bash
# Optional online step. Fetch the two pinned public source archives.
set -euo pipefail
umask 077
mkdir downloads
curl -q -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 160 \
    https://codeload.github.com/libjpeg-turbo/libjpeg-turbo/tar.gz/7b4993786d856cbccabfc0ed2f923ba000e326cc \
    -o downloads/jpeg.tar.gz
curl -q -fsSL --proto '=https' --proto-redir '=https' --retry 2 --max-time 160 \
    https://codeload.github.com/GNOME/libxml2/tar.gz/96498992efa48d52b0e8b83058bd88dbdaf153c1 \
    -o downloads/xml.tar.gz
