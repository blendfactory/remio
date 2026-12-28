// Synthetic 32 × 24 gradient JPEG and a 16 × 16 AVIF made from it.
export const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAICAgICAQICAgIDAgIDAwYEAwMDAwcFBQQGCAcJCAgHCAgJCg0LCQoMCggICw8LDA0ODg8OCQsQERAOEQ0ODg7/2wBDAQIDAwMDAwcEBAcOCQgJDg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg4ODg7/wAARCAAYACADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAgJ/8QAGRAAAgMBAAAAAAAAAAAAAAAAABYBU6Fj/8QAGAEBAAMBAAAAAAAAAAAAAAAAAAIGBwj/xAAdEQABAgcAAAAAAAAAAAAAAAAAFVEBAwQUFlJi/9oADAMBAAIRAxEAPwDORCmjAhTRhayFNWBCmrCGYdFzSosRShTRgQpowtZCmrAhTVgzDoJUWLWQ+OBD44AcVKdZsa3bymCHxwIfHAAp1mwt5TH/2Q==', 'base64');
export const avif = Buffer.from('AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAC8AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgQAMAAAAABRpc3BlAAAAAAAAABAAAAAQAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAA3bWRhdBIACgkYDP/aICGg0IAyIBlHh4Yhh5555oBAgL7Qeq+ygLs4tLhvLKcGGemPe5bo', 'base64');

export function segment(marker, data) {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([head, data]);
}

export function insertBeforeScan(bytes, marker) {
  const scan = bytes.indexOf(Buffer.from([0xff, 0xda]));
  return Buffer.concat([bytes.subarray(0, scan), marker, bytes.subarray(scan)]);
}

export function tiff(little = true) {
  const data = Buffer.alloc(150);
  const short = (offset, n) => data[little ? 'writeUInt16LE' : 'writeUInt16BE'](n, offset);
  const long = (offset, n) => data[little ? 'writeUInt32LE' : 'writeUInt32BE'](n, offset);
  function entry(at, tag, type, count, value) {
    short(at, tag);
    short(at + 2, type);
    long(at + 4, count);
    if (type === 3) short(at + 8, value);
    else long(at + 8, value);
  }
  data.write(little ? 'II' : 'MM');
  short(2, 42);
  long(4, 8);
  short(8, 5);
  entry(10, 0x010f, 2, 8, 102);
  entry(22, 0x0110, 2, 12, 110);
  entry(34, 0x0112, 3, 1, 6);
  entry(46, 0x8769, 4, 1, 76);
  entry(58, 0x8825, 4, 1, 144); // Deliberately ignored GPS IFD pointer.
  short(76, 2);
  entry(78, 0x9003, 2, 20, 122);
  entry(90, 0x8827, 3, 1, 320);
  // Entries end at 102. Give the Exif IFD's next-directory pointer its own space.
  const values = Buffer.from('Fixture\0Camera 1234\0' + '2024:02:29 08:14:45\0', 'ascii');
  long(18, 106);
  long(30, 114);
  long(86, 126);
  values.copy(data, 106);
  return data;
}

export const exif = {
  make: 'Fixture', model: 'Camera 1234', captured_at: '2024:02:29 08:14:45', orientation: 6, iso: 320,
};
export const jpegWithExif = insertBeforeScan(jpeg, segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), tiff()])));
export const paddedJpeg = insertBeforeScan(jpegWithExif, segment(0xfe, Buffer.alloc(4096, 32)));

export function hdrJpeg(gainJpeg) {
  const prefix = Buffer.from('urn:iso:std:iso:ts:21496:-1\0');
  const parameters = Buffer.alloc(61);
  parameters[4] = 0x40;
  const fractions = [0, 1, 2, 1, 0, 1, 2, 1, 1, 1, 0, 1, 0, 1];
  fractions.forEach((value, i) => parameters.writeUInt32BE(value, 5 + i * 4));
  const gain = insertBeforeScan(gainJpeg, segment(0xe2, Buffer.concat([prefix, parameters])));
  const mpf = Buffer.alloc(86);
  mpf.write('MPF\0MM');
  mpf.writeUInt16BE(42, 6);
  mpf.writeUInt32BE(8, 8);
  mpf.writeUInt16BE(3, 12);
  mpf.writeUInt16BE(0xb000, 14);
  mpf.writeUInt16BE(7, 16);
  mpf.writeUInt32BE(4, 18);
  mpf.write('0100', 22);
  mpf.writeUInt16BE(0xb001, 26);
  mpf.writeUInt16BE(4, 28);
  mpf.writeUInt32BE(1, 30);
  mpf.writeUInt32BE(2, 34);
  mpf.writeUInt16BE(0xb002, 38);
  mpf.writeUInt16BE(7, 40);
  mpf.writeUInt32BE(32, 42);
  mpf.writeUInt32BE(50, 46);
  const tagged = insertBeforeScan(jpeg, segment(0xe2, Buffer.concat([prefix, Buffer.alloc(4)])));
  const padded = insertBeforeScan(tagged, segment(0xfe, Buffer.alloc(8192)));
  const primaryBytes = padded.length + mpf.length + 4;
  mpf.writeUInt32BE(primaryBytes, 58);
  mpf.writeUInt32BE(gain.length, 74);
  // The inserted APP2 is immediately after SOI. MP offsets are relative to its TIFF header.
  mpf.writeUInt32BE(primaryBytes - 10, 78);
  return Buffer.concat([padded.subarray(0, 2), segment(0xe2, mpf), padded.subarray(2), gain]);
}
