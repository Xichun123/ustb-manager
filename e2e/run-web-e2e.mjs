import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startMockUpstream } from "./mock-upstream.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Failed to resolve free TCP port")));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(url);
      if (resp.ok) return;
    } catch {
      // retry until server listens
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Web server did not become ready at ${url}`);
}

function ensureWebDist() {
  const indexHtml = path.join(rootDir, "web/dist/index.html");
  if (fs.existsSync(indexHtml)) return;
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const res = spawnSync(npmCmd, ["--prefix", "web", "run", "build"], {
    cwd: rootDir,
    stdio: "inherit",
  });
  if (res.status !== 0) {
    throw new Error("Failed to build web/dist before running Web E2E");
  }
}

function resolveWebBinary(tmpDir) {
  const externalBin = process.env.E2E_WEB_BIN?.trim();
  if (externalBin) {
    const resolved = path.resolve(rootDir, externalBin);
    if (!fs.existsSync(resolved)) {
      throw new Error(`E2E_WEB_BIN does not exist: ${resolved}`);
    }
    return resolved;
  }

  ensureWebDist();

  const binName = process.platform === "win32" ? "ustb-web.exe" : "ustb-web";
  const outPath = path.join(tmpDir, binName);
  const build = spawnSync("go", ["build", "-o", outPath, "./cmd/web"], {
    cwd: rootDir,
    stdio: "inherit",
  });
  if (build.status !== 0) {
    throw new Error(`Failed to build fresh ./cmd/web binary (exit ${build.status})`);
  }
  return outPath;
}

function discoverWebTestFiles() {
  const testsDir = path.join(__dirname, "tests");
  return fs
    .readdirSync(testsDir)
    .filter((name) => /^web(?:-[^.]+)?\.e2e\.ts$/.test(name))
    .sort()
    .map((name) => `tests/${name}`);
}

function stopProcess(proc) {
  return new Promise((resolve) => {
    if (!proc || proc.exitCode !== null || proc.killed) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // already exited
      }
      resolve();
    }, 3000);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      proc.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ustb-web-e2e-"));
  const mock = await startMockUpstream(0);
  let webProc = null;

  try {
    const binPath = resolveWebBinary(tmpDir);
    const webPort = await findFreePort();
    const webUrl = `http://127.0.0.1:${webPort}`;
    const sessionKey = crypto.randomBytes(32).toString("base64");

    webProc = spawn(binPath, ["-addr", `127.0.0.1:${webPort}`, "-db", ":memory:"], {
      cwd: tmpDir,
      env: {
        ...process.env,
        USTB_SESSION_KEY: sessionKey,
        USTB_COOKIE_SECURE: "false",
        USTB_BYYT_BASE_URL: mock.url,
        USTB_SSO_BASE_URL: mock.url,
        USTB_SIS_BASE_URL: mock.url,
        USTB_WIFI_DIRECT_URL: mock.url,
        USTB_WIFI_WEBVPN_URL: mock.url,
        USTB_WIFI_PORTAL_URL: `${mock.url}/wifi-portal/`,
        USTB_RATE_LIMIT_AUTH: process.env.USTB_RATE_LIMIT_AUTH || "300:100",
        USTB_RATE_LIMIT_API: process.env.USTB_RATE_LIMIT_API || "1200:300",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    webProc.stderr.on("data", (d) => {
      if (process.env.E2E_VERBOSE === "1") process.stderr.write(d);
    });

    await waitForHealth(`${webUrl}/healthz`);

    const e2eBin = path.join(
      __dirname,
      "node_modules/.bin",
      process.platform === "win32" ? "e2e.cmd" : "e2e"
    );
    const extraArgs = process.argv.slice(2);
    const hasExplicitFile = extraArgs.some(
      (arg) => arg.includes(".e2e.ts") || arg.startsWith("tests/")
    );
    const testFiles = hasExplicitFile ? [] : discoverWebTestFiles();

    const runner = spawn(e2eBin, ["run", "--target", "web", ...testFiles, ...extraArgs], {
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
    await stopProcess(webProc);
    await mock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
