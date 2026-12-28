#!/bin/sh
set -eu

cd "$(dirname "$0")"
: "${WASI_SDK_PATH:?Set WASI_SDK_PATH to the root of WASI SDK 27}"
cmake_bin=${CMAKE:-cmake}
jobs=${JOBS:-4}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

unpack() {
    name=$1
    source_url=$2
    sha256=$3
    local_archive=$4
    archive="$work/$name.tar.gz"
    if [ -n "$local_archive" ]; then
        cp "$local_archive" "$archive"
    else
        curl -fsSL "$source_url" -o "$archive"
    fi
    printf '%s  %s\n' "$sha256" "$archive" | shasum -a 256 -c -
    mkdir "$work/$name"
    tar -xzf "$archive" -C "$work/$name" --strip-components 1
}

unpack aom 'https://storage.googleapis.com/aom-releases/libaom-3.15.3.tar.gz' \
    12c01dc731ed7b5a999e28120b45bf58a002ba3435a4ba2cfbc1e084a27c9c04 "${AOM_ARCHIVE:-}"
unpack avif 'https://codeload.github.com/AOMediaCodec/libavif/tar.gz/refs/tags/v1.4.2' \
    2b645287340ba5a631d268b551dc2d72bd73ac33335962dd36dcdb6d8366921d "${LIBAVIF_ARCHIVE:-}"

"$cmake_bin" -S "$work/aom" -B "$work/aom-build" \
    -DCMAKE_TOOLCHAIN_FILE="$WASI_SDK_PATH/share/cmake/wasi-sdk-p1.cmake" \
    -DCMAKE_C_FLAGS='-mllvm -wasm-enable-sjlj' -DCMAKE_CXX_FLAGS='-mllvm -wasm-enable-sjlj' \
    -DCMAKE_BUILD_TYPE=Release -DAOM_TARGET_CPU=generic -DCONFIG_MULTITHREAD=0 \
    -DCONFIG_RUNTIME_CPU_DETECT=0 -DENABLE_TESTS=OFF -DENABLE_DOCS=OFF \
    -DENABLE_EXAMPLES=OFF -DENABLE_TOOLS=OFF
"$cmake_bin" --build "$work/aom-build" --target aom --parallel "$jobs"

set --
for filename in "$work"/avif/src/*.c; do
    case "${filename##*/}" in
        read.c|codec_avm.c|codec_dav1d.c|codec_libgav1.c|codec_rav1e.c|codec_svt.c) ;;
        *) set -- "$@" "$filename" ;;
    esac
done
for filename in scale scale_common scale_any row_common planar_functions; do
    set -- "$@" "$work/avif/third_party/libyuv/source/$filename.c"
done
"$WASI_SDK_PATH/bin/clang" -O3 -mexec-model=reactor -mllvm -wasm-enable-sjlj \
    -Wl,--strip-all,--export=malloc,--export=free,--export=encodeYuvAvif,--export=encodeMonochromeAvif -Wl,-z,stack-size=2097152 \
    -DAVIF_CODEC_AOM=1 -DAVIF_CODEC_AOM_ENCODE=1 -DAVIF_CODEC_AOM_DECODE=1 \
    -I"$work/aom" -I"$work/avif/include" -I"$work/avif/src" -I"$work/avif/third_party/libyuv/include" \
    codec/yuv-avif.c "$@" "$work/aom-build/libaom.a" -lsetjmp -o "$work/yuv-avif.wasm"

mkdir -p web/pkg/avif
cp "$work/yuv-avif.wasm" web/pkg/avif/
cp "$work/aom/LICENSE" web/pkg/avif/libaom-LICENSE
cp "$work/aom/PATENTS" web/pkg/avif/libaom-PATENTS
cp "$work/avif/LICENSE" web/pkg/avif/libavif-LICENSE
