#!/bin/sh
set -eu

cd "$(dirname "$0")"
version=2.1.1
checksum=2cc4717747cc81f08bb686c3874fec15824c3224494cd6121045af443297940799d3cb77808e55fb5b61213d178d727e4951bb66e83d0745cfcb1d138b955134
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
archive="$work/avif.tgz"
if [ "$#" -gt 0 ]; then
    cp "$1" "$archive"
else
    curl -fsSL "https://registry.npmjs.org/@jsquash/avif/-/avif-$version.tgz" -o "$archive"
fi
printf '%s  %s\n' "$checksum" "$archive" | shasum -a 512 -c -
mkdir -p web/pkg/avif
tar -xzf "$archive" -C web/pkg/avif --strip-components 1 \
    package/LICENSE package/meta.js package/package.json \
    package/codec/enc/avif_enc.js package/codec/enc/avif_enc.wasm \
    package/codec/dec/avif_dec.js package/codec/dec/avif_dec.wasm
