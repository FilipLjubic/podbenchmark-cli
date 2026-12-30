export type OklabColor = Readonly<{
  lightness: number;
  a: number;
  b: number;
}>;

const SRGB_CHANNEL_LUT = new Float64Array(256);
for (let i = 0; i < 256; i += 1) {
  const gammaEncoded = i / 255;
  SRGB_CHANNEL_LUT[i] =
    gammaEncoded <= 0.04045
      ? gammaEncoded / 12.92
      : ((gammaEncoded + 0.055) / 1.055) ** 2.4;
}

const HEX_NIBBLE_LUT = new Int8Array(128).fill(-1);
for (let i = 0; i < 10; i += 1) HEX_NIBBLE_LUT[48 + i] = i;
for (let i = 0; i < 6; i += 1) {
  HEX_NIBBLE_LUT[65 + i] = 10 + i;
  HEX_NIBBLE_LUT[97 + i] = 10 + i;
}

const X_R = 506752 / 1228815;
const X_G = 87881 / 245763;
const X_B = 12673 / 70218;
const Y_R = 87098 / 409605;
const Y_G = 175762 / 245763;
const Y_B = 12673 / 175545;
const Z_R = 7918 / 409605;
const Z_G = 87881 / 737289;
const Z_B = 1001167 / 1053270;

function parseHexRgbPacked(hex: string): number {
  if (typeof hex !== "string") return -1;
  let source = hex;
  const rawLen = source.length;
  if (rawLen === 0) return -1;
  const first = source.charCodeAt(0);
  const last = source.charCodeAt(rawLen - 1);
  if (first <= 32 || first >= 127 || last <= 32 || last >= 127) {
    source = source.trim();
  }
  const len = source.length;
  let offset: number;
  if (len === 7) {
    if (source.charCodeAt(0) !== 35) return -1;
    offset = 1;
  } else if (len === 6) {
    offset = 0;
  } else {
    return -1;
  }

  const c0 = source.charCodeAt(offset);
  const c1 = source.charCodeAt(offset + 1);
  const c2 = source.charCodeAt(offset + 2);
  const c3 = source.charCodeAt(offset + 3);
  const c4 = source.charCodeAt(offset + 4);
  const c5 = source.charCodeAt(offset + 5);
  if ((c0 | c1 | c2 | c3 | c4 | c5) >= 128) return -1;
  const n0 = HEX_NIBBLE_LUT[c0] ?? -1;
  const n1 = HEX_NIBBLE_LUT[c1] ?? -1;
  const n2 = HEX_NIBBLE_LUT[c2] ?? -1;
  const n3 = HEX_NIBBLE_LUT[c3] ?? -1;
  const n4 = HEX_NIBBLE_LUT[c4] ?? -1;
  const n5 = HEX_NIBBLE_LUT[c5] ?? -1;
  if ((n0 | n1 | n2 | n3 | n4 | n5) < 0) return -1;
  return (n0 << 20) | (n1 << 16) | (n2 << 12) | (n3 << 8) | (n4 << 4) | n5;
}

/**
 * Converts a six-digit sRGB swatch to OKLab using the CSS Color 4 reference
 * matrices. This primitive deliberately does not define an acceptable matching
 * distance; that boundary belongs to reviewed selected-source policy.
 *
 * @see https://www.w3.org/TR/css-color-4/#color-conversion-code
 */
export function srgbHexToOklab(hex: string): OklabColor | null {
  const packed = parseHexRgbPacked(hex);
  if (packed < 0) return null;

  const red = SRGB_CHANNEL_LUT[(packed >>> 16) & 255] ?? 0;
  const green = SRGB_CHANNEL_LUT[(packed >>> 8) & 255] ?? 0;
  const blue = SRGB_CHANNEL_LUT[packed & 255] ?? 0;

  const x = X_R * red + X_G * green + X_B * blue;
  const y = Y_R * red + Y_G * green + Y_B * blue;
  const z = Z_R * red + Z_G * green + Z_B * blue;

  const l = Math.cbrt(
    0.819022437996703 * x +
      0.3619062600528904 * y -
      0.1288737815209879 * z
  );
  const m = Math.cbrt(
    0.0329836539323885 * x +
      0.9292868615863434 * y +
      0.0361446663506424 * z
  );
  const s = Math.cbrt(
    0.0481771893596242 * x +
      0.2642395317527308 * y +
      0.6335478284694309 * z
  );

  return {
    lightness:
      0.210454268309314 * l +
      0.7936177747023054 * m -
      0.0040720430116193 * s,
    a:
      1.9779985324311684 * l -
      2.42859224204858 * m +
      0.450593709617411 * s,
    b:
      0.0259040424655478 * l +
      0.7827717124575296 * m -
      0.8086757549230774 * s,
  };
}

/** CSS Color 4 Delta E OK: Euclidean distance in OKLab coordinates. */
export function oklabDelta(left: OklabColor, right: OklabColor): number {
  return Math.hypot(
    left.lightness - right.lightness,
    left.a - right.a,
    left.b - right.b
  );
}

export function srgbHexOklabDelta(
  leftHex: string,
  rightHex: string
): number | null {
  const left = srgbHexToOklab(leftHex);
  const right = srgbHexToOklab(rightHex);
  return left && right ? oklabDelta(left, right) : null;
}
