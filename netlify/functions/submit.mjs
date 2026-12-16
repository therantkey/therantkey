// POST /api/submit — a visitor sends a rant. It waits in the approval queue.
import { createHash } from "node:crypto";
import { json, clean, pickCat, newId, rantsStore, flagged, LIMITS } from "../../lib/shared.mjs";

export default async (req, context) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Something went wrong. Please try again." }, 400);
  }

  // Honeypot field: real people never fill it in, spam bots do.
  if (body.website) return json({ ok: true });

  const text = clean(body.text, LIMITS.community + 1);
  const name = clean(body.name, LIMITS.name) || "Anonymous";
  const cat = pickCat(body.cat);

  if (text.length < LIMITS.communityMin) return json({ error: `Give us at least ${LIMITS.communityMin} characters of outrage.` }, 400);
  if (text.length > LIMITS.community) return json({ error: `Keep it under ${LIMITS.community} characters.` }, 400);
  if (/https?:\/\/|www\.|\.(com|net|org|io|ly)\b/i.test(text + " " + name)) return json({ error: "No links, please. Just the rant." }, 400);

  // Up to LIMITS.perDay submissions per visitor per day. The address is only kept as a one-way hash.
  const store = rantsStore();
  const day = new Date().toISOString().slice(0, 10);
  const who = createHash("sha256").update((context?.ip || "unknown") + day + (process.env.ADMIN_PASSWORD || "")).digest("hex").slice(0, 32);
  const limitKey = `limits/${day}/${who}`;
  const count = (await store.get(limitKey, { type: "json" })) || 0;
  if (count >= LIMITS.perDay) return json({ error: "That's enough ranting for today. Come back tomorrow!" }, 429);
  await store.setJSON(limitKey, count + 1);

  if (await flagged(text + "\n" + name)) {
    return json({ error: "That rant breaks our rules (hate, threats, harassment or explicit content). Try again without it." }, 422);
  }

  const id = newId();
  await store.setJSON(`pending/${id}`, { id, name, cat, text, createdAt: Date.now() });
  return json({ ok: true });
};

export const config = { path: "/api/submit" };
