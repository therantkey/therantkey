// Background function: makes the ElevenLabs voice for one rant and saves it.
// Netlify answers the caller straight away and lets this run for up to 15 minutes.
import { rantsStore, audioStore, makeVoice, isAdmin, validId } from "../../lib/shared.mjs";

export default async (req) => {
  if (req.method !== "POST" || !isAdmin(req)) return;
  let body;
  try {
    body = await req.json();
  } catch {
    return;
  }
  const { kind, id } = body || {};
  if (!["official", "community"].includes(kind) || !validId(id)) return;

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
};
