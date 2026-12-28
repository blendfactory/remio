// The pinned libavif reader parses the ISO 21496-1 tmap payload directly.
#include "read.c"
#include <stdlib.h>

typedef struct {
    uint32_t offset, size;
} Span;

typedef struct {
    Span samples;
    uint32_t width, height, primaries, transfer, matrix, fullRange;
} PlaneImage;

typedef struct {
    PlaneImage primary, gain;
    Span metadata, primaryICC, alternateICC;
    uint32_t width, height, alternatePrimariesAndTransfer, alternateMatrixAndRange;
} Input;

typedef struct {
    uint8_t *bytes;
    uint32_t size;
} Output;

_Static_assert(sizeof(Input) == 104, "Rust input header must match");

static avifBool validSpan(Span span, uint32_t size)
{
    return span.offset >= sizeof(Input) && span.offset <= size && span.size <= size - span.offset;
}

static avifResult loadImage(const uint8_t *bytes, uint32_t size, const PlaneImage *source,
                            avifPixelFormat format, uint32_t bitDepth, avifImage **out)
{
    if (!validSpan(source->samples, size) || !source->width || !source->height ||
        source->width > 16384 || source->height > 16384 ||
        (uint64_t)source->width * source->height > 26000000 ||
        source->primaries > 255 || source->transfer > 255 || source->matrix > 255 ||
        source->fullRange > 1 || (bitDepth != 8 && bitDepth != 10 && bitDepth != 12)) {
        return AVIF_RESULT_INVALID_ARGUMENT;
    }
    const uint32_t cw = (source->width + 1) / 2;
    const uint32_t ch = (source->height + 1) / 2;
    const uint32_t length = source->width * source->height +
        (format == AVIF_PIXEL_FORMAT_YUV420 ? 2 * cw * ch : 0);
    const uint32_t sampleBytes = bitDepth > 8 ? 2 : 1;
    if (source->samples.size != length * sampleBytes) return AVIF_RESULT_INVALID_ARGUMENT;

    avifImage *image = avifImageCreate(source->width, source->height, bitDepth, format);
    if (!image) return AVIF_RESULT_OUT_OF_MEMORY;
    *out = image;
    image->colorPrimaries = source->primaries;
    image->transferCharacteristics = source->transfer;
    image->matrixCoefficients = source->matrix;
    image->yuvRange = source->fullRange ? AVIF_RANGE_FULL : AVIF_RANGE_LIMITED;
    avifResult status = avifImageAllocatePlanes(image, AVIF_PLANES_YUV);
    if (status != AVIF_RESULT_OK) return status;
    const uint8_t *start = bytes + source->samples.offset;
    const int count = format == AVIF_PIXEL_FORMAT_YUV400 ? 1 : 3;
    for (int channel = 0; channel < count; channel++) {
        const uint32_t rowBytes = avifImagePlaneWidth(image, channel) * sampleBytes;
        const uint32_t height = avifImagePlaneHeight(image, channel);
        for (uint32_t row = 0; row < height; row++) {
            memcpy(image->yuvPlanes[channel] + row * image->yuvRowBytes[channel], start, rowBytes);
            start += rowBytes;
        }
    }
    return AVIF_RESULT_OK;
}

static avifBool sameBytes(avifRWData a, avifRWData b)
{
    return a.size == b.size && (!a.size || !memcmp(a.data, b.data, a.size));
}

static avifBool sameImage(const avifImage *a, const avifImage *b)
{
    if (a->width != b->width || a->height != b->height || a->depth != b->depth ||
        a->yuvFormat != b->yuvFormat || a->yuvRange != b->yuvRange ||
        a->yuvChromaSamplePosition != b->yuvChromaSamplePosition ||
        a->colorPrimaries != b->colorPrimaries || a->transferCharacteristics != b->transferCharacteristics ||
        a->matrixCoefficients != b->matrixCoefficients || !sameBytes(a->icc, b->icc)) {
        return AVIF_FALSE;
    }
    const int count = a->yuvFormat == AVIF_PIXEL_FORMAT_YUV400 ? 1 : 3;
    for (int channel = 0; channel < count; channel++) {
        const uint32_t rowBytes = avifImagePlaneWidth(a, channel) * (a->depth > 8 ? 2 : 1);
        const uint32_t height = avifImagePlaneHeight(a, channel);
        for (uint32_t row = 0; row < height; row++) {
            if (memcmp(a->yuvPlanes[channel] + row * a->yuvRowBytes[channel],
                       b->yuvPlanes[channel] + row * b->yuvRowBytes[channel], rowBytes)) {
                return AVIF_FALSE;
            }
        }
    }
    return AVIF_TRUE;
}

// Encode an auxiliary monochrome plane and verify every decoded sample.
int encodeMonochromeAvif(const uint8_t *bytes, uint32_t size, Output *out, uint32_t bitDepth)
{
    if (size < sizeof(Input)) return AVIF_RESULT_INVALID_ARGUMENT;
    const Input *input = (const Input *)bytes;
    avifImage *image = NULL;
    avifEncoder *encoder = avifEncoderCreate();
    avifDecoder *decoder = avifDecoderCreate();
    avifRWData encoded = AVIF_DATA_EMPTY;
    avifResult status = AVIF_RESULT_OUT_OF_MEMORY;
    if (!encoder || !decoder) goto done;
    status = loadImage(bytes, size, &input->primary, AVIF_PIXEL_FORMAT_YUV400, bitDepth, &image);
    if (status != AVIF_RESULT_OK) goto done;
    encoder->quality = AVIF_QUALITY_LOSSLESS;
    encoder->speed = 8;
    encoder->maxThreads = 1;
    status = avifEncoderWrite(encoder, image, &encoded);
    if (status != AVIF_RESULT_OK) goto done;
    status = avifDecoderSetIOMemory(decoder, encoded.data, encoded.size);
    if (status != AVIF_RESULT_OK) goto done;
    status = avifDecoderParse(decoder);
    if (status != AVIF_RESULT_OK) goto done;
    status = avifDecoderNextImage(decoder);
    if (status != AVIF_RESULT_OK) goto done;
    if (!sameImage(image, decoder->image)) {
        status = AVIF_RESULT_DECODE_COLOR_FAILED;
        goto done;
    }
    out->bytes = encoded.data;
    out->size = (uint32_t)encoded.size;
    encoded = (avifRWData)AVIF_DATA_EMPTY;
done:
    avifRWDataFree(&encoded);
    if (decoder) avifDecoderDestroy(decoder);
    if (encoder) avifEncoderDestroy(encoder);
    if (image) avifImageDestroy(image);
    return status;
}

static avifBool sameGainMap(const avifGainMap *a, const avifGainMap *b)
{
    return b && b->image && sameImage(a->image, b->image) &&
        a->useBaseColorSpace == b->useBaseColorSpace &&
        !memcmp(&a->baseHdrHeadroom, &b->baseHdrHeadroom, sizeof(a->baseHdrHeadroom)) &&
        !memcmp(&a->alternateHdrHeadroom, &b->alternateHdrHeadroom, sizeof(a->alternateHdrHeadroom)) &&
        !memcmp(a->gainMapMin, b->gainMapMin, sizeof(a->gainMapMin)) &&
        !memcmp(a->gainMapMax, b->gainMapMax, sizeof(a->gainMapMax)) &&
        !memcmp(a->gainMapGamma, b->gainMapGamma, sizeof(a->gainMapGamma)) &&
        !memcmp(a->baseOffset, b->baseOffset, sizeof(a->baseOffset)) &&
        !memcmp(a->alternateOffset, b->alternateOffset, sizeof(a->alternateOffset)) &&
        sameBytes(a->altICC, b->altICC) && a->altColorPrimaries == b->altColorPrimaries &&
        a->altTransferCharacteristics == b->altTransferCharacteristics &&
        a->altMatrixCoefficients == b->altMatrixCoefficients && a->altYUVRange == b->altYUVRange;
}

static uint32_t scaledEdge(uint32_t edge, uint32_t resized, uint32_t original)
{
    const uint32_t result = (uint32_t)(((uint64_t)edge * resized + original / 2) / original);
    return result ? result : 1;
}

int encodeYuvAvif(const uint8_t *bytes, uint32_t size, Output *out)
{
    if (size < sizeof(Input)) return AVIF_RESULT_INVALID_ARGUMENT;
    const Input *input = (const Input *)bytes;
    if (!validSpan(input->metadata, size) || !validSpan(input->primaryICC, size) ||
        !validSpan(input->alternateICC, size) || !input->width || !input->height ||
        input->width > 1024 || input->height > 1024 ||
        input->width > input->primary.width || input->height > input->primary.height) {
        return AVIF_RESULT_INVALID_ARGUMENT;
    }

    avifImage *base = NULL;
    avifEncoder *encoder = NULL;
    avifDecoder *decoder = NULL;
    avifRWData encoded = AVIF_DATA_EMPTY;
    avifDiagnostics diag = {0};
    avifResult status;
#define CHECK(expr) do { status = (expr); if (status != AVIF_RESULT_OK) goto done; } while (0)
    CHECK(loadImage(bytes, size, &input->primary, AVIF_PIXEL_FORMAT_YUV420, 8, &base));
    base->gainMap = avifGainMapCreate();
    if (!base->gainMap) {
        status = AVIF_RESULT_OUT_OF_MEMORY;
        goto done;
    }
    avifGainMap *gain = base->gainMap;
    CHECK(loadImage(bytes, size, &input->gain, AVIF_PIXEL_FORMAT_YUV400, 8, &gain->image));
    const uint32_t mapWidth = scaledEdge(gain->image->width, input->width, base->width);
    const uint32_t mapHeight = scaledEdge(gain->image->height, input->height, base->height);
    CHECK(avifImageScale(base, input->width, input->height, &diag));
    CHECK(avifImageScale(gain->image, mapWidth, mapHeight, &diag));
    CHECK(avifImageSetProfileICC(base, bytes + input->primaryICC.offset, input->primaryICC.size));
    CHECK(avifRWDataSet(&gain->altICC, bytes + input->alternateICC.offset, input->alternateICC.size));
    CHECK(avifParseToneMappedImageBox(gain, bytes + input->metadata.offset, input->metadata.size, &diag));
    gain->altColorPrimaries = input->alternatePrimariesAndTransfer >> 16;
    gain->altTransferCharacteristics = input->alternatePrimariesAndTransfer & 0xffff;
    gain->altMatrixCoefficients = input->alternateMatrixAndRange >> 16;
    gain->altYUVRange = input->alternateMatrixAndRange & 1 ? AVIF_RANGE_FULL : AVIF_RANGE_LIMITED;

    encoder = avifEncoderCreate();
    decoder = avifDecoderCreate();
    if (!encoder || !decoder) {
        status = AVIF_RESULT_OUT_OF_MEMORY;
        goto done;
    }
    encoder->codecChoice = AVIF_CODEC_CHOICE_AOM;
    encoder->quality = AVIF_QUALITY_LOSSLESS;
    encoder->qualityGainMap = AVIF_QUALITY_LOSSLESS;
    encoder->speed = 8;
    encoder->maxThreads = 1;
    encoder->autoTiling = AVIF_TRUE;
    CHECK(avifEncoderWrite(encoder, base, &encoded));

    decoder->codecChoice = AVIF_CODEC_CHOICE_AOM;
    decoder->imageContentToDecode = AVIF_IMAGE_CONTENT_ALL;
    CHECK(avifDecoderSetIOMemory(decoder, encoded.data, encoded.size));
    CHECK(avifDecoderParse(decoder));
    CHECK(avifDecoderNextImage(decoder));
    if (!sameImage(base, decoder->image) || !sameGainMap(gain, decoder->image->gainMap)) {
        status = AVIF_RESULT_DECODE_COLOR_FAILED;
        goto done;
    }
    out->bytes = encoded.data;
    out->size = (uint32_t)encoded.size;
    encoded = (avifRWData)AVIF_DATA_EMPTY;
done:
    avifRWDataFree(&encoded);
    if (decoder) avifDecoderDestroy(decoder);
    if (encoder) avifEncoderDestroy(encoder);
    if (base) avifImageDestroy(base);
    return status;
#undef CHECK
}
