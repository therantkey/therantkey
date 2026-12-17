// Background function: makes ElevenLabs voices and saves them.
// Takes one rant ({kind, id}) or a list ({items: [{kind, id}, ...]}) and works through
// them one at a time, so ElevenLabs isn't hit with many requests at once.
// Netlify answers the caller straight away and lets this run for up to 15 minutes.
import { rantsStore, audioStore, makeVoice, isAdmin, validId } from "../../lib/shared.mjs";

async function voiceOne(kind, id) {
  const store = rantsStore();
  const key = `${kind}/${id}`;
  const item = await store.get(key, { type: "json" });
  if (!item) return;

  const spoken = kind === "official" ? `${item.title}. ${item.text}` : item.text;
  let update;
  try {
    const mp3 = await makeVoice(spoken);
    await audioStore().set(id, mp3);
    update = { audio: true, voice: "ready", voiceAt: Date.now(), voiceError: null };
  } catch (e) {
    console.error(e);
    update = { voice: "error", voiceError: String(e.message || e).slice(0, 300) };
  }

  // Re-read in case the rant was deleted while the voice was being made.
  const latest = await store.get(key, { type: "json" });
  if (!latest) {
    await audioStore().delete(id);
    return;
  }
  await store.setJSON(key, { ...latest, ...update });
}

export default async (req) => {
  if (req.method !== "POST" || !isAdmin(req)) return;
  let body;
  try {
    body = await req.json();
  } catch {
    return;
  }
  const list = Array.isArray(body?.items) ? body.items : [body];
  const valid = list
    .filter((x) => x && ["official", "community"].includes(x.kind) && validId(x.id))
    .slice(0, 200);
  for (const { kind, id } of valid) {
    await voiceOne(kind, id);
  }
};
