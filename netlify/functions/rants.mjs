// GET /api/rants — public list of your rants and approved visitor rants.
import { json, listAll, voiceSpeed, rantsStore, SFX_ID, SFX_KEY } from "../../lib/shared.mjs";

export default async (req) => {
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  try {
    const sfxRec = (await rantsStore().get(SFX_KEY, { type: "json" })) || {};
    const sfxV = sfxRec.audio ? sfxRec.voiceAt || 1 : 0;
    let [official, community] = await Promise.all([listAll("official/"), listAll("community/")]);
    // Keep scheduled rants hidden until their day (a day of slack for time zones; the page checks the exact local date).
    const latest = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
    official = official.filter((r) => r.date <= latest);
    official.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
    // Rantastic! picks first, then newest.
    community.sort((a, b) => (b.star ? 1 : 0) - (a.star ? 1 : 0) || (b.approvedAt || 0) - (a.approvedAt || 0));
    const pub = (r) => ({ id: r.id, date: r.date, cat: r.cat, title: r.title, text: r.text, audio: r.audio ? r.voiceAt || 1 : 0 });
    const pubC = (r) => ({ id: r.id, name: r.name, cat: r.cat, text: r.text, at: r.approvedAt, star: !!r.star, audio: r.audio ? r.voiceAt || 1 : 0 });
    return json(
      { official: official.map(pub), community: community.slice(0, 200).map(pubC), speed: await voiceSpeed(), sfx: sfxV ? { id: SFX_ID, v: sfxV } : null },
      200,
      { "cache-control": "public, max-age=20" }
    );
  } catch (e) {
    console.error(e);
    return json({ error: "Could not load rants" }, 500);
  }
};

export const config = { path: "/api/rants" };
