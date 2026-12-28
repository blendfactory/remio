export async function encodeYuvAvif(packet, depth = false) {
  let codec;
  const noFileSystem = () => 8; // WASI EBADF. The codec works entirely in memory.
  const imports = {
    wasi_snapshot_preview1: {
      clock_time_get(_clock, _precision, offset) {
        const time = BigInt(Math.round((performance.timeOrigin + performance.now()) * 1_000_000));
        new DataView(codec.memory.buffer).setBigUint64(offset, time, true);
        return 0;
      },
      fd_close: noFileSystem,
      fd_fdstat_get: noFileSystem,
      fd_fdstat_set_flags: noFileSystem,
      fd_prestat_get: noFileSystem,
      fd_prestat_dir_name: noFileSystem,
      fd_read: noFileSystem,
      fd_seek: noFileSystem,
      fd_write: noFileSystem,
      path_open: noFileSystem,
      proc_exit(code) { throw new Error(`AVIF codec exited with status ${code}`); },
    },
  };
  const response = await fetch(new URL('./pkg/avif/yuv-avif.wasm', import.meta.url));
  if (!response.ok) throw new Error('YUV AVIF codec is unavailable');
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), imports);
  codec = instance.exports;
  codec._initialize();

  const input = codec.malloc(packet.byteLength);
  const output = codec.malloc(8);
  let address = 0;
  try {
    if (!input || !output) throw new Error('YUV AVIF codec could not allocate memory');
    new Uint8Array(codec.memory.buffer, input, packet.byteLength).set(packet);
    const encode = depth ? codec.encodeDepthAvif : codec.encodeYuvAvif;
    const status = encode(input, packet.byteLength, output);
    if (status !== 0) throw new Error(`YUV AVIF conversion failed with status ${status}`);
    const result = new DataView(codec.memory.buffer, output, 8);
    address = result.getUint32(0, true);
    const size = result.getUint32(4, true);
    if (!address || !size) throw new Error('YUV AVIF conversion returned no image');
    return new Uint8Array(codec.memory.buffer, address, size).slice();
  } finally {
    codec.free(address);
    codec.free(output);
    codec.free(input);
  }
}
