// GET /api/audio?id=... — plays the saved AI voice for a rant.
import { audioStore, validId } from "../../lib/shared.mjs";

export default async (req) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!validId(id)) return new Response("Not found", { status: 404 });
  const data = await audioStore().get(id, { type: "arrayBuffer" });
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(data, {
    headers: {
      "content-type": "audio/mpeg",
      "content-length": String(data.byteLength),
      // The version query (?v=) changes whenever a voice is remade, so caching for a day is safe.
      "cache-control": "public, max-age=86400",
    },
  });
};

export const config = { path: "/api/audio" };
