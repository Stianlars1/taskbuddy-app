import "server-only";

import type { PictureRefusal } from "@/lib/profile/picture";

import type { ApiError } from "../api/errors";

/** The API's `reason` for a picture it does not take. */
const pictureReasons: Record<string, PictureRefusal> = {
  NOT_JPEG_OR_PNG: "notJpegOrPng",
  UNREADABLE: "unreadable",
  TOO_MANY_PIXELS: "tooManyPixels",
};

/**
 * What a refused picture means for the page, or undefined when the API did
 * not refuse the picture (a failure, or a session that is gone). By status
 * where a server in front of the API can answer the same: a 413 or a 503 is
 * the same to the user whoever sent it, and the API's own 503 has no body
 * the client reads.
 */
export function pictureRefusal(error: ApiError): PictureRefusal | undefined {
  if (error.status === 413) return "tooLarge";
  if (error.status === 503) return "busy";
  if (error.status === 408 || error.code === "PICTURE_TOO_SLOW") {
    return "tooSlow";
  }
  if (error.code === "ACCOUNT_BUSY") return "accountBusy";
  if (error.code === "VALIDATION_FAILED" && error.reason) {
    return pictureReasons[error.reason];
  }
  return undefined;
}
