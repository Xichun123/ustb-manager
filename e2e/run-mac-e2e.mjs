import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startMockUpstream } from "./mock-upstream.mjs";
import { runE2E } from "./run-e2e-cli.mjs";

async function main() {
  const mock = await startMockUpstream(0);
  const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "ustb-mac-e2e-"));

  try {
    const extraArgs = process.argv.slice(2);
    const exitCode = await runE2E(["run", "--target", "mac", "tests/mac.e2e.ts", ...extraArgs], {
      USTB_DATA_DIR: isolatedDir,
      USTB_BYYT_BASE_URL: mock.url,
      USTB_SSO_BASE_URL: mock.url,
      USTB_SIS_BASE_URL: mock.url,
      USTB_WIFI_DIRECT_URL: mock.url,
      USTB_WIFI_PORTAL_URL: `${mock.url}/wifi-portal/`,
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
