import {
  afterEncoding,
  type PictureRefusal,
  type PictureType,
  pictureMime,
  planPicture,
  sniffPicture,
} from "@/lib/profile/picture";

// The chosen file made ready to send, in the browser (the rules are in
// src/lib/profile/picture.ts). A photo larger than the app sends is drawn
// upright, as its EXIF orientation says, at most 2048 px on its longest side,
// and encoded again: what is sent then has no metadata at all.

export type PreparedPicture =
  | { kind: "ready"; picture: Blob }
  | { kind: "refused"; reason: PictureRefusal };

/** JPEG quality for a picture encoded again. */
const jpegQuality = 0.9;

async function decode(file: Blob): Promise<ImageBitmap | null> {
  try {
    // "from-image": turned as EXIF says, which the drawn copy no longer has.
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
}

function encode(
  image: ImageBitmap,
  width: number,
  height: number,
  type: PictureType,
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(null);
  if (type === "jpeg") {
    // A JPEG has no transparency: what was clear in a PNG becomes white.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  return new Promise((resolve) =>
    canvas.toBlob(resolve, pictureMime[type], jpegQuality),
  );
}

export async function preparePicture(file: File): Promise<PreparedPicture> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const type = sniffPicture(head);
  const image = type ? await decode(file) : null;
  try {
    const plan = planPicture({
      type,
      bytes: file.size,
      size: image ? { width: image.width, height: image.height } : null,
    });
    if (plan.kind === "refuse") return { kind: "refused", reason: plan.reason };
    if (plan.kind === "send" || !image) return { kind: "ready", picture: file };

    let encoded = await encode(image, plan.width, plan.height, plan.type);
    if (!encoded) return { kind: "refused", reason: "unreadable" };
    let next = afterEncoding(plan.type, encoded.size);
    if (next === "asJpeg") {
      encoded = await encode(image, plan.width, plan.height, "jpeg");
      if (!encoded) return { kind: "refused", reason: "unreadable" };
      next = afterEncoding("jpeg", encoded.size);
    }
    return next === "send"
      ? { kind: "ready", picture: encoded }
      : { kind: "refused", reason: "tooLarge" };
  } finally {
    image?.close();
  }
}
