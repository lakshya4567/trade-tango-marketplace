import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { signPhotosFor } from "./photos.server";

const schema = z.object({
  listing: z.array(z.string().min(1).max(300)).max(400),
  avatars: z.array(z.string().min(1).max(300)).max(100),
});

/** Short-lived photo links for a signed-in member, limited to what that member may see. */
export const signPhotos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => schema.parse(data))
  .handler(async ({ data, context }) => signPhotosFor(context.supabase, data.listing, data.avatars));
