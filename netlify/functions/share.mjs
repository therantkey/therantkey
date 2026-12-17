// GET /r/<id> — a share link for one rant.
// Facebook (and X, Threads, iMessage…) read this page's preview tags, so a shared post shows
// that rant's title and words. People who click it are sent on to the site with the rant open.
import { rantsStore, validId } from "../../lib/shared.mjs";

const SITE = "https://therantkey.com";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s);

export default async (req) => {
  const id = new URL(req.url).pathname.split("/").filter(Boolean)[1];
  if (!validId(id)) return Response.redirect(SITE + "/", 302);

  const store = rantsStore();
  let item = await store.get(`official/${id}`, { type: "json" });
  let title, kind = "official";
  if (item) {
    // Scheduled rants stay hidden until their day (one day of slack for time zones).
    const latest = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
    if (item.date > latest) item = null;
    else title = item.title;
  }
  if (!item) {
    item = await store.get(`community/${id}`, { type: "json" });
    kind = "community";
    if (item) title = `A rant from ${item.name || "Anonymous"}`;
  }
  if (!item) return Response.redirect(SITE + "/", 302);

  const url = `${SITE}/r/${id}`;
  const dest = `/?rant=${encodeURIComponent(id)}`;
  const desc = cut(item.text.replace(/\s+/g, " "), 200);
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | The Rant Key</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="The Rant Key">
<meta property="og:title" content="${esc(title)} | The Rant Key">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${SITE}/og-image.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The Rant Key: a big red RANT key on a comic-book burst">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)} | The Rant Key">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/og-image.jpg">
<meta name="theme-color" content="#16161A">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#16161A;color:#EDEDF2;font:16px/1.5 system-ui,sans-serif;text-align:center;padding:24px}a{color:#FFD23F;font-weight:700}</style>
<script>location.replace(${JSON.stringify(dest)});</script>
</head><body><p>${kind === "community" ? "A rant from the people" : esc(title)}<br><a href="${esc(dest)}">Open it on The Rant Key</a></p></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" },
  });
};

export const config = { path: "/r/*" };
