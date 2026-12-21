import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { SIGNED_URL_SECONDS, type PhotoBucket, type PhotoSigner } from "./listing-data";

/** Photo links must point at the address the browser can reach, not the server-side one. */
function browserUrl(url: string): string {
  const server = process.env["SUPABASE_URL"]?.replace(/\/+$/, "");
  const browser = String(import.meta.env["VITE_SUPABASE_URL"] ?? "").replace(/\/+$/, "");
  if (server && browser && server !== browser && url.startsWith(server)) return browser + url.slice(server.length);
  return url;
}

async function sign(bucket: PhotoBucket, paths: string[]): Promise<Map<string, string>> {
  const signed = new Map<string, string>();
  if (paths.length === 0) return signed;
  const { data } = await supabaseAdmin.storage.from(bucket).createSignedUrls(paths, SIGNED_URL_SECONDS);
  for (const entry of data ?? []) {
    if (entry.path && entry.signedUrl) signed.set(entry.path, browserUrl(entry.signedUrl));
  }
  return signed;
}

/**
 * Storage itself lets nobody but the uploader read a photo, so links are made here.
 * Only pass paths taken from rows the caller was allowed to read.
 */
export const signReadablePhotos: PhotoSigner = sign;

/** Signs only the photos that the given member can see through the listing and profile access rules. */
export async function signPhotosFor(
  client: SupabaseClient<Database>,
  listing: string[],
  avatars: string[],
): Promise<{ listing: Record<string, string>; avatars: Record<string, string> }> {
  const [images, profiles] = await Promise.all([
    listing.length ? client.from("listing_images").select("path").in("path", listing) : Promise.resolve({ data: [] }),
    avatars.length ? client.from("profiles").select("avatar_path").in("avatar_path", avatars) : Promise.resolve({ data: [] }),
  ]);
  const listingPaths = [...new Set((images.data ?? []).flatMap((row) => (row.path ? [row.path] : [])))];
  const avatarPaths = [...new Set((profiles.data ?? []).flatMap((row) => (row.avatar_path ? [row.avatar_path] : [])))];
  const [a, b] = await Promise.all([sign("listing-images", listingPaths), sign("avatars", avatarPaths)]);
  return { listing: Object.fromEntries(a), avatars: Object.fromEntries(b) };
}
