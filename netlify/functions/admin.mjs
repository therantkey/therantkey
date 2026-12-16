// POST /api/admin — everything the private admin page does. Needs the admin password.
import {
  json, clean, pickCat, newId, validId, validDate, listAll, isAdmin, sleep,
  rantsStore, audioStore, LIMITS,
} from "../../lib/shared.mjs";
import { SAMPLES } from "../../lib/samples.mjs";

// Ask the background function to make (or remake) a voice.
async function queueVoice(req, kind, id) {
  const store = rantsStore();
  const key = `${kind}/${id}`;
  const item = await store.get(key, { type: "json" });
  if (!item) return false;
  await store.setJSON(key, { ...item, voice: "working", voiceError: null });
  const url = new URL("/.netlify/functions/voice-background", req.url);
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-password": req.headers.get("x-admin-password") || "" },
    body: JSON.stringify({ kind, id }),
  });
  if (!res.ok && res.status !== 202) {
    await store.setJSON(key, { ...item, voice: "error", voiceError: `Could not start the voice job (${res.status}).` });
  }
  return true;
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 8) {
    return json({ error: "Set ADMIN_PASSWORD (8+ characters) in Netlify's environment variables, then redeploy." }, 503);
  }
  if (!isAdmin(req)) {
    await sleep(800); // slows down password guessing
    return json({ error: "Wrong password." }, 401);
  }

  let b;
  try {
    b = await req.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }
  const store = rantsStore();
  const id = b.id;

  switch (b.action) {
    case "list": {
      const [pending, community, official] = await Promise.all([
        listAll("pending/"), listAll("community/"), listAll("official/"),
      ]);
      pending.sort((a, c) => a.createdAt - c.createdAt);
      community.sort((a, c) => (c.approvedAt || 0) - (a.approvedAt || 0));
      official.sort((a, c) => (c.date + c.createdAt).localeCompare(a.date + a.createdAt));
      return json({
        pending, community, official,
        voiceReady: Boolean(process.env.ELEVENLABS_API_KEY),
        filterOn: Boolean(process.env.OPENAI_API_KEY),
      });
    }

    case "approve": {
      if (!validId(id)) return json({ error: "Bad id" }, 400);
      const item = await store.get(`pending/${id}`, { type: "json" });
      if (!item) return json({ error: "That rant is no longer in the queue." }, 404);
      await store.setJSON(`community/${id}`, { ...item, approvedAt: Date.now(), audio: false, voice: "none" });
      await store.delete(`pending/${id}`);
      if (b.voice) await queueVoice(req, "community", id);
      return json({ ok: true });
    }

    case "reject": {
      if (!validId(id)) return json({ error: "Bad id" }, 400);
      await store.delete(`pending/${id}`);
      return json({ ok: true });
    }

    case "deleteCommunity":
    case "deleteOfficial": {
      if (!validId(id)) return json({ error: "Bad id" }, 400);
      const kind = b.action === "deleteOfficial" ? "official" : "community";
      await store.delete(`${kind}/${id}`);
      await audioStore().delete(id);
      return json({ ok: true });
    }

    case "addOfficial":
    case "editOfficial": {
      const title = clean(b.title, LIMITS.title);
      const text = clean(b.text, LIMITS.official);
      if (!title || text.length < 10) return json({ error: "Add a title and at least a sentence of rant." }, 400);
      const date = validDate(b.date) ? b.date : new Date().toISOString().slice(0, 10);
      let item;
      if (b.action === "editOfficial") {
        if (!validId(id)) return json({ error: "Bad id" }, 400);
        const old = await store.get(`official/${id}`, { type: "json" });
        if (!old) return json({ error: "That rant no longer exists." }, 404);
        const changedWords = old.title !== title || old.text !== text;
        item = { ...old, date, cat: pickCat(b.cat), title, text };
        if (changedWords && old.audio) {
          // The old recording no longer matches the words.
          item = { ...item, audio: false, voice: "none" };
          await audioStore().delete(id);
        }
      } else {
        item = { id: newId(), date, cat: pickCat(b.cat), title, text, createdAt: Date.now(), audio: false, voice: "none" };
      }
      await store.setJSON(`official/${item.id}`, item);
      if (b.voice) await queueVoice(req, "official", item.id);
      return json({ ok: true, id: item.id });
    }

    case "voice": {
      const kind = b.kind === "community" ? "community" : "official";
      if (!validId(id)) return json({ error: "Bad id" }, 400);
      const ok = await queueVoice(req, kind, id);
      return ok ? json({ ok: true }) : json({ error: "That rant no longer exists." }, 404);
    }

    case "importSamples": {
      const existing = await listAll("official/");
      if (existing.length) return json({ error: "You already have rants, so the samples weren't added." }, 409);
      const today = new Date();
      await Promise.all(
        SAMPLES.map((s, i) => {
          const d = new Date(today.getTime() - i * 864e5).toISOString().slice(0, 10);
          const item = { id: newId(), date: d, cat: s.c, title: s.t, text: s.b, createdAt: Date.now() + i, audio: false, voice: "none" };
          return store.setJSON(`official/${item.id}`, item);
        })
      );
      return json({ ok: true });
    }

    default:
      return json({ error: "Unknown action" }, 400);
  }
};

export const config = { path: "/api/admin" };
