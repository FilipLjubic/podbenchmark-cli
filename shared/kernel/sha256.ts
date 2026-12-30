const ROUND_CONSTANTS = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const UTF8 = new TextEncoder();
const BLOCK_BYTES = 64;
const LENGTH_BYTES = 8;
const schedule = new Int32Array(64);
const state = new Int32Array(8);
const tail = new Uint8Array(BLOCK_BYTES * 2);
const tailView = new DataView(tail.buffer);

const nativeCrypto = globalThis.process?.getBuiltinModule?.("node:crypto");

function word(words: Int32Array, index: number): number {
  return words[index] ?? 0;
}

function resetState(): void {
  state[0] = 0x6a09e667;
  state[1] = 0xbb67ae85;
  state[2] = 0x3c6ef372;
  state[3] = 0xa54ff53a;
  state[4] = 0x510e527f;
  state[5] = 0x9b05688c;
  state[6] = 0x1f83d9ab;
  state[7] = 0x5be0cd19;
}

function compressBlock(message: DataView, offset: number): void {
  for (let index = 0; index < 16; index += 1) {
    schedule[index] = message.getInt32(offset + index * 4);
  }
  for (let index = 16; index < 64; index += 1) {
    const w15 = word(schedule, index - 15);
    const w2 = word(schedule, index - 2);
    const s0 =
      ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
    const s1 =
      ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
    schedule[index] =
      (word(schedule, index - 16) + s0 + word(schedule, index - 7) + s1) | 0;
  }
  let a = word(state, 0);
  let b = word(state, 1);
  let c = word(state, 2);
  let d = word(state, 3);
  let e = word(state, 4);
  let f = word(state, 5);
  let g = word(state, 6);
  let h = word(state, 7);
  for (let index = 0; index < 64; index += 1) {
    const sum1 =
      ((e >>> 6) | (e << 26)) ^
      ((e >>> 11) | (e << 21)) ^
      ((e >>> 25) | (e << 7));
    const choice = (e & f) ^ (~e & g);
    const temp1 =
      (h +
        sum1 +
        choice +
        word(ROUND_CONSTANTS, index) +
        word(schedule, index)) |
      0;
    const sum0 =
      ((a >>> 2) | (a << 30)) ^
      ((a >>> 13) | (a << 19)) ^
      ((a >>> 22) | (a << 10));
    const majority = (a & b) ^ (a & c) ^ (b & c);
    h = g;
    g = f;
    f = e;
    e = (d + temp1) | 0;
    d = c;
    c = b;
    b = a;
    a = (temp1 + sum0 + majority) | 0;
  }
  state[0] = word(state, 0) + a;
  state[1] = word(state, 1) + b;
  state[2] = word(state, 2) + c;
  state[3] = word(state, 3) + d;
  state[4] = word(state, 4) + e;
  state[5] = word(state, 5) + f;
  state[6] = word(state, 6) + g;
  state[7] = word(state, 7) + h;
}

/**
 * SHA-256 in plain JavaScript, for runtimes without a synchronous native hash.
 * Prefer `sha256Hex`, which picks the native one where it exists.
 */
export function portableSha256Hex(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? UTF8.encode(input) : input;
  const remainder = bytes.length % BLOCK_BYTES;
  const wholeBytes = bytes.length - remainder;
  const tailBytes =
    remainder + 1 + LENGTH_BYTES > BLOCK_BYTES ? BLOCK_BYTES * 2 : BLOCK_BYTES;
  tail.fill(0);
  tail.set(bytes.subarray(wholeBytes));
  tail[remainder] = 0x80;
  tailView.setUint32(
    tailBytes - LENGTH_BYTES,
    Math.floor(bytes.length / 0x2000_0000)
  );
  tailView.setUint32(tailBytes - 4, (bytes.length * 8) >>> 0);

  resetState();
  const message = new DataView(bytes.buffer, bytes.byteOffset, wholeBytes);
  for (let offset = 0; offset < wholeBytes; offset += BLOCK_BYTES) {
    compressBlock(message, offset);
  }
  for (let offset = 0; offset < tailBytes; offset += BLOCK_BYTES) {
    compressBlock(tailView, offset);
  }
  let hex = "";
  for (const word of state) hex += (word >>> 0).toString(16).padStart(8, "0");
  return hex;
}

/**
 * SHA-256 (FIPS 180-4) of a string's UTF-8 bytes, or of raw bytes, as 64
 * lowercase hexadecimal digits. Synchronous everywhere: Bun, Node and the
 * Worker hash natively, the browser in JavaScript, and all compute the same
 * digest.
 */
export function sha256Hex(input: string | Uint8Array): string {
  return nativeCrypto?.hash?.("sha256", input, "hex") ?? portableSha256Hex(input);
}
