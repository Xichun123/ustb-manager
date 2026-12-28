import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";
import { desktop } from "@e2e-dev/desktop";
import { mobile } from "@e2e-dev/mobile";

const appVersion = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../mygo.json"), "utf8")
).version as string;

const configuredWorkers = Number(process.env.E2E_WORKERS);
const workers = Number.isInteger(configuredWorkers) && configuredWorkers > 0 ? configuredWorkers : 2;
const nonInteractive =
  !process.stdout.isTTY || process.env.TERM === "dumb" || Boolean(process.env.CI);

export default {
  tests: "tests/**/*.e2e.ts",
  workers,
  reporters: nonInteractive ? ["line"] : ["list"],
  targets: [
    {
      name: "web",
      fullyParallel: true,
      engine: web({
        viewport: { width: 1120, height: 760 },
      }),
      app: {
        url: process.env.E2E_WEB_URL || "http://127.0.0.1:18090",
      },
    },
    {
      name: "mac",
      engine: desktop(),
      app: {
        appPath: "../build/darwin-arm64/北科教务.app",
        launchArguments: [
          ...(process.env.USTB_DATA_DIR ? [`--data-dir=${process.env.USTB_DATA_DIR}`] : []),
          ...(process.env.USTB_BYYT_BASE_URL ? [`--byyt-url=${process.env.USTB_BYYT_BASE_URL}`] : []),
          ...(process.env.USTB_SSO_BASE_URL ? [`--sso-url=${process.env.USTB_SSO_BASE_URL}`] : []),
          ...(process.env.USTB_SIS_BASE_URL ? [`--sis-url=${process.env.USTB_SIS_BASE_URL}`] : []),
          ...(process.env.USTB_WIFI_DIRECT_URL ? [`--wifi-direct-url=${process.env.USTB_WIFI_DIRECT_URL}`] : []),
          ...(process.env.USTB_WIFI_WEBVPN_URL ? [`--wifi-webvpn-url=${process.env.USTB_WIFI_WEBVPN_URL}`] : []),
          ...(process.env.USTB_WIFI_PORTAL_URL ? [`--wifi-portal-url=${process.env.USTB_WIFI_PORTAL_URL}`] : []),
        ],
      },
    },
    {
      name: "android",
      engine: mobile({
        platform: "android",
        device: process.env.ANDROID_DEVICE,
        videoTouches: false,
      }),
      app: {
        bundleId: "com.xichun.ustbmanager",
        appPath: `../build/android/ustb-manager-${appVersion}.apk`,
      },
    },
  ],
} satisfies E2EConfig;
