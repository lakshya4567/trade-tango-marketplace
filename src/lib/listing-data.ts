import type { Tables } from "@/integrations/supabase/types";

export type ListingRow = Tables<"listings">;
export type ImageRef = { path: string | null; url: string | null; sort_order: number };
export type ListingWithImages = ListingRow & { images: string[] };
export type PhotoBucket = "listing-images" | "avatars";
/** Turns stored photo paths into links a browser can load. Paths it may not sign are left out. */
export type PhotoSigner = (bucket: PhotoBucket, paths: string[]) => Promise<Map<string, string>>;

export const LISTING_SELECT = "*, listing_images(path, url, sort_order)";
export const PAGE_SIZE = 12;
/** Kept short: a link keeps working until it runs out, even if the listing is withdrawn meanwhile. */
export const SIGNED_URL_SECONDS = 30 * 60;

/** Turns stored photo references into URLs a browser can load, keeping the photo order. */
export async function resolveImages<T extends { listing_images: ImageRef[] }>(
  sign: PhotoSigner,
  rows: T[],
): Promise<(T & { images: string[] })[]> {
  const paths = rows.flatMap((row) => row.listing_images.flatMap((image) => (image.path ? [image.path] : [])));
  const signed = await sign("listing-images", paths);
  return rows.map((row) => {
    const images = row.listing_images
      .toSorted((a, b) => a.sort_order - b.sort_order)
      .flatMap((image) => {
        if (image.url) return [image.url];
        const url = image.path ? signed.get(image.path) : undefined;
        return url ? [url] : [];
      });
    return { ...row, images };
  });
}

export async function avatarUrl(sign: PhotoSigner, path: string | null): Promise<string | null> {
  if (!path) return null;
  return (await sign("avatars", [path])).get(path) ?? null;
}

export type ListingFilters = {
  q?: string | undefined;
  category?: string | undefined;
  condition?: string | undefined;
  method?: string | undefined;
  kind?: string | undefined;
  city?: string | undefined;
  min?: number | undefined;
  max?: number | undefined;
  sort?: string | undefined;
  page?: number | undefined;
};
