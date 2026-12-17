// Lifecycle of an instance:
//   install  -> no database configured yet: the web installer asks for the PostgreSQL connection
//   waiting  -> database configured but not reachable (e.g. Docker database still starting): retries in the background
//   setup    -> database ready, no admin yet: the setup wizard creates the admin and the basic settings
//   ready    -> normal operation; /install and /setup answer 404
import fs from "node:fs";
import path from "node:path";
import { connect, migrate } from "./db.js";
import { databaseConfig, DATA_DIR } from "./config.js";
import { loadSettings } from "./settings.js";
import { setupCode } from "./security.js";

export const state = { phase: "install", setupCode: null, dbError: null };
const CODE_FILE = path.join(DATA_DIR, "setup-code.txt");

function announceSetupCode() {
  if (!state.setupCode) state.setupCode = setupCode();
  const line = "=".repeat(64);
  console.log(`\n${line}\n  KnowYourDoc ist noch nicht eingerichtet.\n  Öffne die App im Browser und gib diesen Setup-Code ein:\n\n      ${state.setupCode}\n\n  (Der Code steht auch in ${CODE_FILE})\n${line}\n`);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(CODE_FILE, state.setupCode + "\n", { mode: 0o600 });
  } catch (e) { console.warn("[setup] could not write setup code file:", e.message); }
}

export function clearSetupCode() {
  state.setupCode = null;
  try { fs.unlinkSync(CODE_FILE); } catch { /* already gone */ }
}

/** Connects, migrates and decides the phase. Safe to call again after the installer saved a database. */
export async function initialise() {
  const cfg = databaseConfig();
  if (!cfg) {
    state.phase = "install";
    announceSetupCode();
    return;
  }
  try {
    await connect(cfg);
    await migrate();
    const s = await loadSettings();
    state.dbError = null;
    if (s.setup_completed) { state.phase = "ready"; clearSetupCode(); }
    else { state.phase = "setup"; announceSetupCode(); }
  } catch (e) {
    state.phase = "waiting";
    state.dbError = e.message;
    console.error(`[db] Datenbank nicht erreichbar: ${e.message}. Neuer Versuch in 5 Sekunden.`);
    setTimeout(initialise, 5000);
  }
}
