// HTTP application: security headers, CSRF protection, authentication and routing.
import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { serveStatic } from "@hono/node-server/serve-static";
import { ROOT } from "./config.js";
import { state } from "./state.js";
import { sessionUser, tokenUser } from "./auth.js";
import { account } from "./routes/account.js";
import { admin } from "./routes/admin.js";
import { content } from "./routes/content.js";
import { setup } from "./routes/setup.js";
import { uploads, serveUpload, MAX_UPLOAD } from "./routes/uploads.js";
import { handleMcp } from "./mcp.js";

const PUBLIC = path.join(ROOT, "public");
const page = (name) => fs.readFileSync(path.join(PUBLIC, name), "utf8");
const PAGES = { app: page("index.html"), login: page("login.html"), setup: page("setup.html") };

// Content Security Policy: everything comes from this server. No CDNs, no external fonts, no trackers.
// 'unsafe-inline' for styles is needed by the editor; scripts stay strict.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function createApp() {
  const app = new Hono();

  // ---- Security headers on every response ----
  app.use("*", async (c, next) => {
    await next();
    const h = c.res.headers;
    if (!h.has("content-security-policy")) h.set("Content-Security-Policy", CSP);
    h.set("X-Content-Type-Options", "nosniff");
    h.set("X-Frame-Options", "DENY");
    h.set("Referrer-Policy", "same-origin");
    h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Resource-Policy", "same-origin");
    if (new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https")
      h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    if (c.req.path.startsWith("/api/") || c.req.path === "/mcp") h.set("Cache-Control", "no-store");
  });

  // ---- Health check for Docker / monitoring (no details about the instance) ----
  app.get("/healthz", (c) => c.json({ ok: state.phase === "ready", phase: state.phase }, state.phase === "waiting" ? 503 : 200));

  // ---- Who is calling? Session cookie or API token ----
  app.use("*", async (c, next) => {
    if (state.phase === "ready" && (c.req.path.startsWith("/api/") || c.req.path === "/mcp" || c.req.path.startsWith("/uploads/") || c.req.path === "/" || c.req.path === "/login")) {
      c.set("user", (await tokenUser(c)) || (await sessionUser(c)));
    }
    await next();
  });

  // ---- CSRF: browser writes must come from our own pages ----
  // Requests with a session cookie must carry the X-KYD header (cannot be set cross-site without CORS, which we never allow)
  // and, if the browser sends an Origin, it must match our host. Token requests (MCP) are not cookie based and skip this.
  app.use("/api/*", async (c, next) => {
    const m = c.req.method;
    if (m !== "GET" && m !== "HEAD" && !c.req.header("authorization")) {
      const origin = c.req.header("origin");
      const host = c.req.header("x-forwarded-host") || c.req.header("host");
      if (c.req.header("x-kyd") !== "1") return c.json({ error: "Anfrage abgelehnt (CSRF-Schutz)." }, 403);
      if (origin && new URL(origin).host !== host) return c.json({ error: "Anfrage abgelehnt (fremde Herkunft)." }, 403);
    }
    await next();
  });

  // ---- Body size limits ----
  app.use("/api/import", bodyLimit({ maxSize: 512 * 1024 * 1024, onError: (c) => c.json({ error: "Datei zu gross." }, 413) }));
  app.use("/api/uploads", bodyLimit({ maxSize: MAX_UPLOAD + 64 * 1024, onError: (c) => c.json({ error: "Bilder dürfen höchstens 10 MB gross sein." }, 413) }));
  app.use("/api/*", async (c, next) => {
    if (c.req.path === "/api/import" || c.req.path === "/api/uploads") return next();
    return bodyLimit({ maxSize: 5 * 1024 * 1024, onError: (cc) => cc.json({ error: "Anfrage zu gross." }, 413) })(c, next);
  });
  app.use("/mcp", bodyLimit({ maxSize: 5 * 1024 * 1024, onError: (c) => c.json({ error: "Anfrage zu gross." }, 413) }));

  // ---- Installer & setup wizard ----
  app.route("/api/setup", setup);
  const setupPage = (c) => (state.phase === "ready" ? c.notFound() : c.html(PAGES.setup));
  app.get("/setup", setupPage);
  app.get("/install", setupPage);

  // Everything below needs a finished setup
  app.use("*", async (c, next) => {
    if (state.phase === "ready" || c.req.path.startsWith("/vendor/") || /\.(css|js|mjs|svg|woff2)$/.test(c.req.path)) return next();
    if (c.req.path.startsWith("/api/") || c.req.path === "/mcp") return c.json({ error: "KnowYourDoc ist noch nicht eingerichtet." }, 503);
    return c.redirect("/setup");
  });

  // ---- API ----
  app.route("/api", account);
  app.route("/api/admin", admin);
  app.route("/api/uploads", uploads);
  app.route("/api", content);
  app.all("/api/*", (c) => c.json({ error: "Unbekannter Endpunkt" }, 404));

  // ---- MCP for Claude ----
  app.all("/mcp", handleMcp);

  // ---- Images (signed-in users only) ----
  app.get("/uploads/:id", async (c) => {
    const u = c.get("user");
    if (!u || u.pending_2fa) return c.text("Nicht angemeldet", 401);
    return serveUpload(c);
  });

  // ---- Pages ----
  app.get("/login", (c) => c.html(PAGES.login));
  app.get("/", (c) => {
    const u = c.get("user");
    if (!u || u.pending_2fa || u.token_id) return c.redirect("/login");
    return c.html(PAGES.app);
  });

  // ---- Static files (no directory listing, no dotfiles) ----
  app.use("/*", serveStatic({ root: path.relative(process.cwd(), PUBLIC) || ".", rewriteRequestPath: (p) => (p.includes("/.") ? "/__none__" : p) }));
  app.notFound((c) => c.text("Nicht gefunden", 404));
  app.onError((e, c) => {
    console.error("[error]", c.req.method, c.req.path, e);
    return c.req.path.startsWith("/api/") ? c.json({ error: "Serverfehler. Details stehen im Server-Log." }, 500) : c.text("Serverfehler", 500);
  });
  return app;
}
