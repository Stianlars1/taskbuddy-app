// @vitest-environment node
import { expect, it } from "vitest";

import { ApiError } from "../api/errors";
import { pictureRefusal } from "./profile-refusal";

it.each([
  [
    new ApiError("refused", { status: 413, code: "PAYLOAD_TOO_LARGE" }),
    "tooLarge",
  ],
  // From a server in front of the API, with no body.
  [new ApiError("refused", { status: 413 }), "tooLarge"],
  [
    new ApiError("validation", {
      status: 400,
      code: "VALIDATION_FAILED",
      reason: "TOO_MANY_PIXELS",
    }),
    "tooManyPixels",
  ],
  [
    new ApiError("validation", {
      status: 400,
      code: "VALIDATION_FAILED",
      reason: "NOT_JPEG_OR_PNG",
    }),
    "notJpegOrPng",
  ],
  [
    new ApiError("validation", {
      status: 400,
      code: "VALIDATION_FAILED",
      reason: "UNREADABLE",
    }),
    "unreadable",
  ],
  [
    new ApiError("refused", { status: 408, code: "PICTURE_TOO_SLOW" }),
    "tooSlow",
  ],
  // The client reads no body of a 5xx: by its status.
  [new ApiError("server", { status: 503 }), "busy"],
  [
    new ApiError("conflict", { status: 409, code: "ACCOUNT_BUSY" }),
    "accountBusy",
  ],
])("%s is %s", (error, refusal) => {
  expect(pictureRefusal(error)).toBe(refusal);
});

it.each([
  new ApiError("validation", { status: 400, code: "VALIDATION_FAILED" }),
  new ApiError("validation", {
    status: 400,
    code: "VALIDATION_FAILED",
    reason: "SOMETHING_NEW",
  }),
  new ApiError("refused", { status: 415 }),
  new ApiError("server", { status: 500 }),
  new ApiError("network"),
  new ApiError("unauthorized", { status: 401 }),
])("%s is not a refusal of the picture", (error) => {
  expect(pictureRefusal(error)).toBeUndefined();
});
