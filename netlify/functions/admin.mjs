// POST /api/admin — everything the private admin page does. Needs the admin password.
import {
  json, clean, pickCat, newId, validId, validDate, listAll, isAdmin, sleep, voiceSpeed, SPEED_KEY, clampSpeed, SFX_ID, SFX_KEY, sfxText,
  rantsStore, audioStore, LIMITS,
} from "../../lib/shared.mjs";
import { SAMPLES } from "../../lib/samples.mjs";

// Ask the background function to make (or remake) voices. Takes a list of {kind, id}.
// One background job works through the whole list in order.
async function queueVoices(req, list) {
  const store = rantsStore();
  const queued = [];
  for (const { kind, id } of list) {
    const key = kind === "sfx" ? SFX_KEY : `${kind}/${id}`;
    const item = (await store.get(key, { type: "json" })) || (kind === "sfx" ? {} : null);
    if (!item) continue;
    await store.setJSON(key, { ...item, voice: "working", voiceError: null });
    queued.push({ kind, id });
  }
  if (!queued.length) return 0;
  const url = new URL("/.netlify/functions/voice-background", req.url);
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-password": req.headers.get("x-admin-password") || "" },
    body: JSON.stringify({ items: queued }),
  });
  if (!res.ok && res.status !== 202) {
    for (const { kind, id } of queued) {
      const key = kind === "sfx" ? SFX_KEY : `${kind}/${id}`;
      const item = await store.get(key, { type: "json" });
      if (item) await store.setJSON(key, { ...item, voice: "error", voiceError: `Could not start the voice job (${res.status}).` });
    }
  }
  return queued.length;
}
const queueVoice = async (req, kind, id) => (await queueVoices(req, [{ kind, id }])) > 0;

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
        speed: await voiceSpeed(),
        sfx: { id: SFX_ID, text: sfxText(), ...((await store.get(SFX_KEY, { type: "json" })) || {}) },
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

    case "setCat": {
      // Change the topic of a visitor rant, waiting or published.
      if (!validId(id)) return json({ error: "Bad id" }, 400);
      const kind = b.kind === "pending" ? "pending" : "community";
      const item = await store.get(`${kind}/${id}`, { type: "json" });
      if (!item) return json({ error: "That rant no longer exists." }, 404);
      await store.setJSON(`${kind}/${id}`, { ...item, cat: pickCat(b.cat) });
      return json({ ok: true });
    }

    case "editVisitor": {
      // Fix the words or name of a visitor rant, waiting or published.
      if (!validId(id)) return json({ error: "Bad id" }, 400);
      const kind = b.kind === "pending" ? "pending" : "community";
      const old = await store.get(`${kind}/${id}`, { type: "json" });
      if (!old) return json({ error: "That rant no longer exists." }, 404);
      const text = clean(b.text, LIMITS.community);
      if (text.length < 10) return json({ error: "Keep at least a sentence of rant." }, 400);
      const name = clean(b.name, LIMITS.name);
      let item = { ...old, text, name, editedAt: Date.now() };
      let voiceCleared = false;
      if (kind === "community" && old.text !== text && old.audio) {
        // The old recording no longer matches the words.
        item = { ...item, audio: false, voice: "none" };
        await audioStore().delete(id);
        voiceCleared = true;
      }
      await store.setJSON(`${kind}/${id}`, item);
      if (kind === "community" && b.voice && old.text !== text) await queueVoice(req, "community", id);
      return json({ ok: true, voiceCleared, voiceQueued: Boolean(kind === "community" && b.voice && old.text !== text) });
    }

    case "star": {
      // Toggle the Rantastic! badge on a published visitor rant.
      if (!validId(id)) return json({ error: "Bad id" }, 400);
      const item = await store.get(`community/${id}`, { type: "json" });
      if (!item) return json({ error: "That rant no longer exists." }, 404);
      await store.setJSON(`community/${id}`, { ...item, star: !item.star });
      return json({ ok: true, star: !item.star });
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
      // Adds the sample rants dated before your earliest rant (or before today),
      // so your own rant stays "today's rant". Samples already in the list are skipped.
      const existing = await listAll("official/");
      const titles = new Set(existing.map((r) => r.title));
      const todo = SAMPLES.filter((s) => !titles.has(s.t));
      if (!todo.length) return json({ error: "The sample rants are already in your list." }, 409);
      const earliest = existing.map((r) => r.date).sort()[0];
      let start = new Date();
      if (validDate(b.today)) start = new Date(b.today + "T12:00:00Z");
      if (earliest) {
        const e = new Date(earliest + "T12:00:00Z");
        if (e < start) start = e;
      }
      const added = [];
      for (let i = 0; i < todo.length; i++) {
        const s = todo[i];
        const d = new Date(start.getTime() - (i + 1) * 864e5).toISOString().slice(0, 10);
        const item = { id: newId(), date: d, cat: s.c, title: s.t, text: s.b, createdAt: Date.now() + i, audio: false, voice: "none" };
        await store.setJSON(`official/${item.id}`, item);
        added.push({ kind: "official", id: item.id });
      }
      if (b.voice) await queueVoices(req, added);
      return json({ ok: true, added: added.length });
    }

    case "voiceAll": {
      // b.redo: remake every voice (e.g. after changing voice). Otherwise only rants without one.
      const [official, community] = await Promise.all([listAll("official/"), listAll("community/")]);
      const pick = (r) => r.voice !== "working" && (b.redo || !r.audio);
      const list = [
        ...official.filter(pick).map((r) => ({ kind: "official", id: r.id })),
        ...community.filter(pick).map((r) => ({ kind: "community", id: r.id })),
      ];
      // The "Rantastic!" shout counts too.
      const sfx = (await store.get(SFX_KEY, { type: "json" })) || {};
      if (sfx.voice !== "working" && (b.redo || !sfx.audio)) list.push({ kind: "sfx", id: SFX_ID });
      const n = await queueVoices(req, list);
      return json({ ok: true, queued: n });
    }

    case "speed": {
      const n = Number(b.speed);
      if (!Number.isFinite(n)) return json({ error: "Pick a speed between 0.5 and 2" }, 400);
      const speed = clampSpeed(n);
      await store.setJSON(SPEED_KEY, { speed, at: Date.now() });
      return json({ ok: true, speed });
    }

    case "sfx": {
      await queueVoices(req, [{ kind: "sfx", id: SFX_ID }]);
      return json({ ok: true });
    }

    default:
      return json({ error: "Unknown action" }, 400);
  }
};

export const config = { path: "/api/admin" };
