// Shared helpers for The Rant Key server functions.
import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual } from "node:crypto";

export const CATS = [
  "Politics & government",
  "Society & culture",
  "Current events",
  "Corporate greed",
  "Tech & social media",
  "Sports",
  "Everyday absurdities",
];

export const LIMITS = { name: 30, title: 90, official: 1500, community: 500, communityMin: 20, perDay: 5 };

export const rantsStore = () => getStore({ name: "rants", consistency: "strong" });
export const audioStore = () => getStore({ name: "audio", consistency: "strong" });

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

// Strip control characters, trim and cap length.
export function clean(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .slice(0, max);
}

export const pickCat = (c) => (CATS.includes(c) ? c : "Everyday absurdities");

export const newId = () => Date.now().toString(36) + "-" + crypto.randomUUID().slice(0, 8);

export const validId = (id) => typeof id === "string" && /^[a-z0-9-]{6,40}$/.test(id);

export const validDate = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));

// Read every JSON item stored under a prefix, e.g. "official/".
export async function listAll(prefix) {
  const store = rantsStore();
  const { blobs } = await store.list({ prefix });
  const items = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  return items.filter(Boolean);
}

// Check the admin password sent in the x-admin-password header.
export function isAdmin(req) {
  const expected = process.env.ADMIN_PASSWORD || "";
  if (expected.length < 8) return false;
  const given = req.headers.get("x-admin-password") || "";
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

// How fast voices play on the site (1 = normal). Set from the admin page (saved, no deploy needed);
// falls back to VOICE_SPEED in Netlify, then 1.4.
export const SPEED_KEY = "settings/speed";
export const clampSpeed = (n) => Math.round(Math.min(2, Math.max(0.5, n)) * 100) / 100;
export async function voiceSpeed() {
  try {
    const saved = await rantsStore().get(SPEED_KEY, { type: "json" });
    if (saved && Number.isFinite(saved.speed)) return clampSpeed(saved.speed);
  } catch (e) {}
  const n = Number(process.env.VOICE_SPEED || 1.4);
  return Number.isFinite(n) ? clampSpeed(n) : 1.4;
}

// The "Rantastic!" shout that plays when the Rant Key is hit. Stored like a rant's voice, under a fixed name.
export const SFX_ID = "rantastic-sfx";
export const SFX_KEY = "settings/sfx";
export const sfxText = () => (process.env.CATCHPHRASE_TEXT || "Rantastic!").slice(0, 60);
export const sfxTags = () => process.env.CATCHPHRASE_TAGS || "[excited] [shouts]";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Turn text into an MP3 with ElevenLabs. Returns an ArrayBuffer.
export async function makeVoice(text, opts = {}) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set in Netlify's environment variables.");
  const voice = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";
  const model = process.env.ELEVENLABS_MODEL || "eleven_v3";
  const v3 = model === "eleven_v3";
  // Eleven v3 takes "audio tags" in square brackets that set the mood; other models would read them aloud.
  // Change the mood with VOICE_TAGS in Netlify, e.g. "[angry] [shouting]".
  const tags = (opts.tags ?? process.env.VOICE_TAGS ?? "[sarcastic] [exasperated]").replace(/[^\[\]a-zA-Z ,'-]/g, "").slice(0, 120);
  const input = v3 && tags ? `${tags} ${text}` : text;
  // Stability: 0 = Creative (most expressive), 0.5 = Natural, 1 = Robust (steadiest). Set ELEVENLABS_STABILITY to change.
  const st = Number(process.env.ELEVENLABS_STABILITY ?? (v3 ? 0 : 0.4));
  const voice_settings = Number.isFinite(st) ? { stability: Math.min(1, Math.max(0, st)) } : undefined;
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({ text: input, model_id: model, ...(voice_settings ? { voice_settings } : {}) }),
    }
  );
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`ElevenLabs said ${res.status}: ${detail}`);
  }
  return await res.arrayBuffer();
}

// Optional extra filter: if OPENAI_API_KEY is set, run OpenAI's free moderation check.
// Returns true when the text should be blocked. Fails open (approval queue still applies).
export async function flagged(text) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return false;
  try {
    const res = await fetch("https://api.openai.com/v1/moderations", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "omni-moderation-latest", input: text }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.results?.[0]?.flagged);
  } catch {
    return false;
  }
}
