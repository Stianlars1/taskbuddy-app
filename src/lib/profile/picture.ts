// The profile picture's rules (Settings › Profil), apart from the browser:
// what the API takes (`PUT /api/v2/me/picture`, `PictureImage`) and what the
// app does with a file before it sends it. A phone photo is often larger than
// the API takes, so the browser makes it smaller first. The limit that counts
// is the one on what is sent.

/** The most bytes the API takes: 5 MiB. A larger body is a 413. */
export const apiMaxPictureBytes = 5 * 1024 * 1024;

/**
 * The most bytes the app sends. The picture goes through a server action, and
 * a Vercel Function takes at most 4.5 MB in a request, multipart framing
 * included: below both limits, with room. A photo at 2048 px is far smaller.
 */
export const maxPictureBytes = 4_000_000;

/**
 * The longest side the app sends. The API keeps 1024 and decodes at most
 * twice that, so a larger picture is work for nothing.
 */
export const maxPictureSide = 2048;

export type PictureType = "jpeg" | "png";

/**
 * Why a picture was not taken, by the app or by the API. The last three can
 * be tried again as they are.
 *
 * - `tooLarge`: too large to send (413, or found before sending).
 * - `tooManyPixels`: the API's `TOO_MANY_PIXELS`.
 * - `notJpegOrPng`: neither by its first bytes.
 * - `unreadable`: the API's `UNREADABLE` (broken, or more scans than it reads).
 * - `tooSlow`: 408 PICTURE_TOO_SLOW, the body did not arrive in time.
 * - `busy`: 503 PICTURE_BUSY, too many pictures at once.
 * - `accountBusy`: 409 ACCOUNT_BUSY, another change held the account.
 */
export type PictureRefusal =
  | "tooLarge"
  | "tooManyPixels"
  | "notJpegOrPng"
  | "unreadable"
  | "tooSlow"
  | "busy"
  | "accountBusy";

export const pictureRefusals: PictureRefusal[] = [
  "tooLarge",
  "tooManyPixels",
  "notJpegOrPng",
  "unreadable",
  "tooSlow",
  "busy",
  "accountBusy",
];

export function isPictureRefusal(value: unknown): value is PictureRefusal {
  return pictureRefusals.includes(value as PictureRefusal);
}

const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The type by the first bytes, as the API reads it, or null. */
export function sniffPicture(bytes: Uint8Array): PictureType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (pngMagic.every((byte, index) => bytes[index] === byte)) return "png";
  return null;
}

export const pictureMime: Record<PictureType, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
};

/**
 * What to do with a chosen file:
 *
 * - `send`: the file as it is. The API removes its metadata and turns it as
 *   its EXIF orientation says.
 * - `scale`: drawn upright at `width` x `height` and encoded again as `type`.
 * - `refuse`: nothing is sent.
 *
 * `size` is null when the browser could not decode the file: the API then
 * judges it, as long as it is not too large to send.
 */
export type PicturePlan =
  | { kind: "send" }
  | { kind: "scale"; width: number; height: number; type: PictureType }
  | { kind: "refuse"; reason: PictureRefusal };

export function planPicture(file: {
  type: PictureType | null;
  bytes: number;
  size: { width: number; height: number } | null;
}): PicturePlan {
  if (!file.type) return { kind: "refuse", reason: "notJpegOrPng" };
  const fits = file.bytes <= maxPictureBytes;
  if (!file.size) return fits ? { kind: "send" } : refuse("tooLarge");

  const { width, height } = file.size;
  const longest = Math.max(width, height);
  if (fits && longest <= maxPictureSide) return { kind: "send" };
  const factor = Math.min(1, maxPictureSide / longest);
  return {
    kind: "scale",
    width: Math.max(1, Math.round(width * factor)),
    height: Math.max(1, Math.round(height * factor)),
    type: file.type,
  };
}

const refuse = (reason: PictureRefusal): PicturePlan => ({
  kind: "refuse",
  reason,
});

/**
 * After a picture was encoded again: what is next. A PNG that is still too
 * large (a photo saved as PNG) is tried once more as a JPEG, which drops its
 * transparency; a JPEG that is still too large is refused.
 */
export function afterEncoding(
  type: PictureType,
  bytes: number,
): "send" | "asJpeg" | "tooLarge" {
  if (bytes <= maxPictureBytes) return "send";
  return type === "png" ? "asJpeg" : "tooLarge";
}
