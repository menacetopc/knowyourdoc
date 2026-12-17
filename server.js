// KnowYourDoc entry point.
// Runs the same way everywhere: `node server.js` (Docker, systemd, Plesk/cPanel "Node.js application").
import { serve } from "@hono/node-server";
import { createApp } from "./server/src/app.js";
import { initialise } from "./server/src/state.js";
import { PORT, HOST, VERSION } from "./server/src/config.js";
import { getPool } from "./server/src/db.js";

await initialise();
const app = createApp();
const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
  console.log(`[knowyourdoc] v${VERSION} läuft auf http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${info.port}`);
});

// Clean shutdown so Docker/systemd restarts do not cut running requests or leave DB connections open
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    console.log(`[knowyourdoc] ${sig} erhalten, fahre herunter …`);
    server.close(async () => {
      await getPool()?.end().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
