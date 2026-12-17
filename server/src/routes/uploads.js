// Image uploads for the editor (button, drag & drop, paste from clipboard).
// Only raster images are accepted, checked by their first bytes, not by the file name. SVG is refused on purpose
// because it can carry scripts.
import { Hono } from "hono";
import { one, q } from "../db.js";
import { requireUser } from "../auth.js";
import { randomToken } from "../security.js";
import { audit } from "../audit.js";

export const MAX_UPLOAD = 10 * 1024 * 1024;

/** Detects the image type from magic bytes. Returns a MIME type or null. */
export function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.slice(0, 6).toString("ascii") === "GIF87a" || buf.slice(0, 6).toString("ascii") === "GIF89a") return "image/gif";
  if (buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export const uploads = new Hono();

uploads.post("/", requireUser("editor"), async (c) => {
  const form = await c.req.parseBody().catch(() => null);
  const file = form?.file;
  if (!file || typeof file === "string") return c.json({ error: "Keine Datei erhalten." }, 400);
  if (file.size > MAX_UPLOAD) return c.json({ error: "Bilder dürfen höchstens 10 MB gross sein." }, 413);
  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniffImage(buf);
  if (!mime) return c.json({ error: "Nur PNG, JPEG, GIF und WebP werden unterstützt." }, 415);
  const id = randomToken(18);
  await q("INSERT INTO uploads (id, mime, size, data, filename, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6)",
    [id, mime, buf.length, buf, String(file.name || "").slice(0, 200), c.get("user").id]);
  audit(c, "image_uploaded", `upload:${id}`, { size: buf.length });
  return c.json({ id, url: `/uploads/${id}` }, 201);
});

/** Serves an image to signed-in users only. */
export async function serveUpload(c) {
  const id = c.req.param("id");
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(id)) return c.notFound();
  const row = await one("SELECT mime, data FROM uploads WHERE id=$1", [id]);
  if (!row) return c.notFound();
  return new Response(row.data, {
    headers: {
      "content-type": row.mime,
      "cache-control": "private, max-age=86400",
      "content-disposition": "inline",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    },
  });
}
