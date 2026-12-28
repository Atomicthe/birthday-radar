/**
 * 從檔案開頭讀出圖片的格式和寬高（不用裝套件）。
 * 不看對方回報的格式：必勝客寫 image/jpg、王品的圖床寫 application/octet-stream，照著判斷會把好好的圖丟掉。
 */
export type ImageInfo = { type: "image/jpeg" | "image/png" | "image/webp"; w: number; h: number };

export function imageInfo(b: Uint8Array): ImageInfo | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n));
  if (b.length < 30) return null;
  if (b[0] === 0x89 && tag(1, 3) === "PNG") return { type: "image/png", w: v.getUint32(16), h: v.getUint32(20) };
  if (tag(0) === "RIFF" && tag(8) === "WEBP") {
    const kind = tag(12);
    if (kind === "VP8X") return { type: "image/webp", w: 1 + v.getUint16(24, true) + (b[26] << 16), h: 1 + v.getUint16(27, true) + (b[29] << 16) };
    if (kind === "VP8 ") return { type: "image/webp", w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    if (kind === "VP8L") {
      const n = v.getUint32(21, true);
      return { type: "image/webp", w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1];
    // SOF0～SOF15（C4、C8、CC 不是）裡面寫著寬高
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: "image/jpeg", w: v.getUint16(i + 7), h: v.getUint16(i + 5) };
    if (m === 0xff) i++;
    else if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) i += 2;
    else i += 2 + v.getUint16(i + 2);
  }
  return null;
}
