import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startMockUpstream } from "./mock-upstream.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const mock = await startMockUpstream(0);
  const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "ustb-mac-e2e-"));

  try {
    const e2eBin = path.join(__dirname, "node_modules/.bin/e2e");
    const extraArgs = process.argv.slice(2);
    const runner = spawn(e2eBin, ["run", "--target", "mac", "tests/mac.e2e.ts", ...extraArgs], {
      cwd: __dirname,
      env: {
        ...process.env,
        E2E_TELEMETRY_DISABLED: "1",
        USTB_DATA_DIR: isolatedDir,
        USTB_BYYT_BASE_URL: mock.url,
        USTB_SSO_BASE_URL: mock.url,
        USTB_SIS_BASE_URL: mock.url,
        USTB_WIFI_DIRECT_URL: mock.url,
        USTB_WIFI_PORTAL_URL: `${mock.url}/wifi-portal/`,
      },
      stdio: "inherit",
    });

    const exitCode = await new Promise((resolve) => {
      runner.on("exit", (code) => resolve(code ?? 1));
    });
    process.exitCode = exitCode;
  } finally {
    await mock.close();
    fs.rmSync(isolatedDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
