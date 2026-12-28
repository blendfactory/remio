# ADR-0008: Use lossless AVIF for photo storage

- Status: Superseded by [ADR-0009](0009-store-new-photos-only-as-lossless-avif.md)
- Date: 2026-12-27
- Deciders: project owner

## Context

Remio needs one default format for converted photos, including JPEG and HEIC from iPhones. Conversion must preserve decoded image quality and should reduce the file size. Users choose whether to store original files. Camera metadata must remain available if only the converted file is saved.

## Initial decision

Use lossless AVIF as the default for supported JPEG, HEIC/HEIF, and PNG files when conversion produces a smaller file. Run the conversion on the device. Preserve the supported input's decoded samples, resolution, bit depth, and color information. Verify a sample-for-sample round trip before upload. If the result is larger or the conversion cannot preserve the image, prompt the User to choose original storage before uploading it. Also offer original storage before attempting conversion.

Read supported Exif fields from the input before conversion and store them in D1. Store the selected photo file in private R2 according to [ADR-0006](0006-use-private-r2-for-private-experiment-photos.md).

## Consequences

Original files requiring features outside the conversion path, including HEIC gain maps and ProRAW, remain available through original storage. Remio can export the file it saved. The browser needs a lossless AVIF encoder and decoder. The demo stages the pinned libavif-based WebAssembly codec without a Node.js build step.

## Alternatives considered

Lossless WebP and PNG were measured when lossless AVIF exceeded the input size. The samples were six existing 720 × 480 JPEGs and one 720 × 480 HEIC generated locally from a sample JPEG. Measurements used libavif WebAssembly at speed 8, libwebp in lossless exact mode at level 6, and PNG with compression level 9. All three decoded to the same samples used for encoding. The WebP and PNG comparison files measured the image data without copying a source ICC profile.

| Input | Original bytes | AVIF bytes | WebP bytes | PNG bytes |
| --- | ---: | ---: | ---: | ---: |
| Six JPEGs, range | 37,340–103,013 | 372,035–888,458 | 230,492–525,682 | 377,397–876,059 |
| Generated HEIC | 106,638 | 525,639 | 285,728 | 480,651 |

All three formats were larger than the original on every sample. The selection rule therefore keeps AVIF as the only converted format and requires the User's choice to save the original when conversion would increase storage. Device performance and size distribution for photos from real iPhones remain unmeasured.

## Update on 2026-12-28

For supported photos, reduce the longer edge to at most 1,024 pixels before
lossless AVIF encoding. Keep the aspect ratio and retain images already within
the limit at their existing size. When the input has a supported ISO 21496-1 HDR
gain map, resize it in proportion to the primary image, encode it losslessly,
and preserve its gain parameters and color information. Verify losslessness
against the resized samples. This update replaces the initial requirement to
keep the original resolution in the converted file.

Keep the smaller-file check and the option to save the unmodified original. If
conversion cannot preserve the HDR gain map, offer original storage. Read
supported Exif fields from the input before resizing or encoding and save them
in D1 even when the stored file is AVIF.

### Full-resolution and resized HDR experiment

A local 5,712 × 4,284 HEIC with a 2,856 × 2,142 ISO gain map was 2,263,457 bytes.
Both AVIF paths preserved the gain parameters and input color profiles. The
native libavif/libaom measurement encoded YUV planes directly. The first browser
implementation used the staged libavif WebAssembly encoder with RGB samples.

| Output | Primary dimensions | Gain map dimensions | Bytes |
| --- | --- | --- | ---: |
| Native lossless AVIF, full size | 5,712 × 4,284 | 2,856 × 2,142 | 11,122,146 |
| Native lossless AVIF, resized | 1,024 × 768 | 512 × 384 | 569,931 |
| App conversion worker, resized through RGB | 1,024 × 768 | 512 × 384 | 1,424,155 |
| App conversion worker, resized directly in YUV | 1,024 × 768 | 512 × 384 | 569,915 |

These sizes are measurements for one photo. The native AVIF was verified
against the resized YUV planes. The RGB worker verified the resized RGB samples
before packaging both bitstreams, and a native AVIF decoder verified the combined
output's dimensions, gain parameters, and color profiles. iPhone device
performance remains unmeasured.

### Direct YUV conversion in the demo

The upload worker now prefers direct YUV conversion for supported 8-bit
HEIC grids containing YUV 4:2:0 primary images and monochrome ISO 21496-1
gain maps. The Rust decoder preserves the source planes. A libavif/libaom
WebAssembly module scales and encodes them, then checks their decoded samples
and gain-map parameters before upload. The 569,915-byte output decoded to
the same primary and gain-map planes as the 569,931-byte native reference
and retained the input ICC profiles. The worker uses the existing conversion
path for other supported layouts and when the YUV path cannot produce a
smaller file. Original selection and source Exif handling follow the same
upload flow for both conversion paths.
