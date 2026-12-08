import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { verifyColyseus } from "../scripts/smoke-colyseus.js";

test("Colyseus replica le mosse e riprende la stessa partita su due processi distinti", { timeout: 45_000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "astro-colyseus-"));
  const root = fileURLToPath(new URL("../", import.meta.url));
  const env = { ...process.env, ASTRO_SQLITE_PATH: join(directory, "rooms.sqlite") };
  const processes = Array.from({ length: 2 }, () => {
    const child = spawn(process.execPath, ["--import", "tsx", "tests/fixtures/hosted-colyseus-server.ts"], {
      cwd: root, env, stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true,
    });
    const exited = once(child, "exit");
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
    const ready = Promise.race([
      once(child, "message").then(([port]) => {
        assert.equal(typeof port, "number");
        return `http://127.0.0.1:${port}`;
      }),
      exited.then(() => { throw new Error(`Il relay Colyseus si è chiuso all’avvio. ${output}`); }),
    ]);
    return { child, ready, exited };
  });
  t.after(async () => {
    for (const { child } of processes) {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
    await Promise.all(processes.map(({ exited }) => exited));
    rmSync(directory, { recursive: true, force: true });
  });

  const [first, second] = await Promise.all(processes.map(({ ready }) => ready));
  assert(first && second);
  await verifyColyseus(first, second);
});
