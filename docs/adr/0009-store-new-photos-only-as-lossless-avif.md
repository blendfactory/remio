# ADR-0009: Store new photos only as lossless AVIF

- Status: Accepted
- Date: 2026-12-28
- Deciders: project owner
- Supersedes: [ADR-0008](0008-use-lossless-avif-for-photo-storage.md)

## Context

The project owner chose a uniform storage format for new photos, including cases where lossless AVIF is larger than the input. The upload needs to retain supported rendering and depth data and keep source Exif available.

## Decision

For new Phase 0 uploads, store only lossless AVIF, with no input-size comparison as a condition for saving. Convert on the device. Resize the primary photo proportionally so its longest edge is at most 1,024 pixels. Keep smaller images at their current dimensions. Resize the HDR gain map in proportion to the primary image and retain its rendering parameters. Preserve the depth map at its source resolution as an AVIF depth auxiliary image. Keep supported depth calibration bytes and depth XMP associated with the depth item.

Verify sample preservation after encoding. Extract supported Exif before conversion and persist it in D1 when the AVIF is saved to private R2. If the input or an auxiliary image cannot be preserved by the converter, show the reason for that photo and skip the upload. The batch continues with the other photos.

## Consequences

The stored AVIF may be larger than the input. Export returns the saved file. Existing files are readable with their original format and remain outside this new-upload rule. The input file, full-resolution primary image, and any unsupported camera-app editing behavior cannot be recovered from a newly saved AVIF. The browser still owns the source-selection experience.

A local experiment used a portrait iPhone HEIC with ISO HDR gain and depth maps. The AVIF kept a 768 × 1,024 primary image, a 384 × 512 gain map, and the original 576 × 768 depth samples. libavif decoded the gain map and libheif decoded the depth samples byte for byte. Depth calibration bytes and depth XMP traveled with the depth item. iPhone Photos editing behavior was not tested.

| Output | Bytes |
| --- | ---: |
| Input HEIC | 1,144,658 |
| Lossless AVIF, HDR gain map and depth | 1,699,053 |
| Lossless AVIF, HDR gain map only | 1,632,799 |
| Lossless AVIF, primary image only | 1,368,227 |

## Alternatives considered

The previous policy saved a smaller AVIF when available and let the user select the original. This optimized storage but kept multiple formats and asked for an extra decision during uploads. Dropping HDR or depth to obtain a smaller file would remove information the user chose to retain.
