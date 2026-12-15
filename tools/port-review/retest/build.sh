#!/usr/bin/env bash
# Run in an empty work directory with the two pinned archives in downloads/.
set -euo pipefail
export LC_ALL=C
umask 077
here=$(cd -P "$(dirname "$0")" && pwd)
args=()
case ${1-} in
    qnx)
        : "${QNX_HOST:?Load the QNX 8 SDK}"
        args+=("-DCMAKE_TOOLCHAIN_FILE=$here/qnx.cmake")
        ;;
    host) ;;
    *) echo 'Choose host or qnx' >&2; exit 2 ;;
esac
sha256sum -c <<'SUMS'
e10ff4ce2943a9021f9b0398fe00029915dd4eaf32c7560e36305341ec826735  downloads/jpeg.tar.gz
3fa264c6117569780ea0f6447d98c77f29b285cfd665ced2ec7da4f51183607f  downloads/xml.tar.gz
SUMS
for lib in jpeg xml; do
    mkdir "$lib"
    tar -xzf "downloads/$lib.tar.gz" -C "$lib" --strip-components=1
done
sha256sum -c <<'SUMS'
4afe49cb62ba87be1a958d7fd29b822a2ba1a0e966d1136f616ee5353691a002  jpeg/testimages/testorig.ppm
SUMS
args+=(-DCMAKE_BUILD_TYPE=Release)
cmake -S jpeg -B jpeg-build "${args[@]}" -DWITH_SIMD=OFF -DWITH_TURBOJPEG=OFF \
    -DENABLE_SHARED=ON -DENABLE_STATIC=ON -DWITH_TESTS=ON
cmake -S xml -B xml-build "${args[@]}" -DBUILD_SHARED_LIBS=OFF \
    -DLIBXML2_WITH_ICONV=OFF -DLIBXML2_WITH_MODULES=OFF -DLIBXML2_WITH_ZLIB=OFF \
    -DLIBXML2_WITH_THREADS=ON -DLIBXML2_WITH_CATALOG=ON -DLIBXML2_WITH_TESTS=ON
cmake --build jpeg-build --parallel 4 --target cjpeg cjpeg-static md5cmp
cmake --build xml-build --parallel 4 --target runtest
mkdir -p suite/test
cp jpeg-build/cjpeg jpeg-build/cjpeg-static jpeg-build/test/md5cmp xml-build/runtest suite/
cp -L jpeg-build/libjpeg.so.62 suite/libjpeg.so.62
cp jpeg/testimages/testorig.ppm suite/
cp -R xml/test/threads suite/test/
if [[ $1 = qnx ]]; then
    for bin in suite/{cjpeg,cjpeg-static,md5cmp,runtest,libjpeg.so.62}; do
        file "$bin" | grep 'ELF 64-bit.*x86-64'
    done
    ntox86_64-readelf -d suite/cjpeg | grep -F '[libjpeg.so.62]'
    if ntox86_64-readelf -d suite/cjpeg-static | grep -F '[libjpeg.so'; then exit 2; fi
else
    cc -std=c11 -O2 -Wall -Wextra -Werror "$here/observe.c" -o suite/observe
fi
echo 'Built libjpeg-turbo 3.2.1 and libxml2 2.15.4'
