import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startMockUpstream } from "./mock-upstream.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

async function waitForHealth(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(url);
      if (resp.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Web server did not become ready at ${url}`);
}

async function main() {
  const mock = await startMockUpstream(0);
  const webPort = 18090 + Math.floor(Math.random() * 500);
  const webUrl = `http://127.0.0.1:${webPort}`;
  const sessionKey = crypto.randomBytes(32).toString("base64");

  const darwinBin = path.join(rootDir, "build/web/ustb-web-darwin");
  const cmd = fs.existsSync(darwinBin) ? darwinBin : "go";
  const args = fs.existsSync(darwinBin)
    ? ["-addr", `127.0.0.1:${webPort}`, "-db", ":memory:"]
    : ["run", "./cmd/web", "-addr", `127.0.0.1:${webPort}`, "-db", ":memory:"];

  const webProc = spawn(cmd, args, {
    cwd: rootDir,
    env: {
      ...process.env,
      USTB_SESSION_KEY: sessionKey,
      USTB_COOKIE_SECURE: "false",
      USTB_BYYT_BASE_URL: mock.url,
      USTB_SSO_BASE_URL: mock.url,
      USTB_SIS_BASE_URL: mock.url,
      USTB_WIFI_DIRECT_URL: mock.url,
      USTB_WIFI_PORTAL_URL: `${mock.url}/wifi-portal/`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  webProc.stderr.on("data", (d) => process.stderr.write(d));

  try {
    await waitForHealth(`${webUrl}/healthz`);

    const e2eBin = path.join(__dirname, "node_modules/.bin/e2e");
    const extraArgs = process.argv.slice(2);
    const runner = spawn(e2eBin, ["run", "--target", "web", "tests/web.e2e.ts", ...extraArgs], {
      cwd: __dirname,
      env: {
        ...process.env,
        E2E_TELEMETRY_DISABLED: "1",
        E2E_WEB_URL: webUrl,
      },
      stdio: "inherit",
    });

    const exitCode = await new Promise((resolve) => {
      runner.on("exit", (code) => resolve(code ?? 1));
    });
    process.exitCode = exitCode;
  } finally {
    webProc.kill("SIGTERM");
    await mock.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
