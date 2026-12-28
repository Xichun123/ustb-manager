import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INTERACTIVE_FLAGS = new Set(["--step", "-w", "--watch"]);

export function isNonInteractiveRun(args = []) {
  if (args.some((arg) => INTERACTIVE_FLAGS.has(arg))) return false;
  return !process.stdout.isTTY || process.env.TERM === "dumb" || Boolean(process.env.CI);
}

export function runE2E(args, extraEnv = {}) {
  const e2eBin = path.join(
    __dirname,
    "node_modules/.bin",
    process.platform === "win32" ? "e2e.cmd" : "e2e"
  );
  const nonInteractive = isNonInteractiveRun(args);

  // Detach from PTY in dumb/CI/piped environments so e2e disables its 80ms ANSI LiveWindow repaints.
  const runner = spawn(e2eBin, args, {
    cwd: __dirname,
    env: {
      ...process.env,
      E2E_TELEMETRY_DISABLED: "1",
      ...extraEnv,
    },
    stdio: nonInteractive ? ["ignore", "pipe", "pipe"] : "inherit",
  });

  if (nonInteractive) {
    runner.stdout?.pipe(process.stdout);
    runner.stderr?.pipe(process.stderr);
  }

  return new Promise((resolve, reject) => {
    runner.on("error", reject);
    runner.on("close", (code, signal) => {
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runE2E(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
