import type { PhotoSigner } from "./listing-data";
import { signPhotos } from "./photos.functions";

/** Asks the server for photo links on behalf of the signed-in member. */
export const memberSigner: PhotoSigner = async (bucket, paths) => {
  if (paths.length === 0) return new Map();
  const result = await signPhotos({
    data: bucket === "avatars" ? { listing: [], avatars: paths } : { listing: paths, avatars: [] },
  });
  return new Map(Object.entries(bucket === "avatars" ? result.avatars : result.listing));
};
