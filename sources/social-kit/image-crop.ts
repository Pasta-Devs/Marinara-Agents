// The crop geometry Noodle's and Slurp's post image crop editors share. Crops are fractions of the source image.

export type CropAspect = "original" | "square" | "portrait" | "landscape";

export interface NormalizedCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageSize {
  width: number;
  height: number;
}

export const CROP_BOUND_TOLERANCE = 1e-6;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
