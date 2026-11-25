/**
 * Cross-platform development launcher.
 *
 * Sets NODE_ENV for the pretty dev logger and forwards values from .env.local /
 * .env, so `neon deploy` output is picked up without exporting variables by
 * hand in every terminal. Real environment variables always win.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

const readEnvFiles = async () => {
  try {
    const { readLocalEnv } = await import("./dist/load-env.mjs");
    return readLocalEnv();
  } catch {
    return {};
  }
};

const run = (args, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: here, env, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Exited with code ${code}`))));
  });

try {
  const baseEnv = { ...process.env, NODE_ENV: process.env.NODE_ENV ?? "development" };

  // Build first (no env needed), then start with file values merged in.
  await run(["./build.mjs"], baseEnv);

  const fileEnv = await readEnvFiles();
  const env = { ...fileEnv, ...baseEnv };
  for (const [key, value] of Object.entries(fileEnv)) {
    if (baseEnv[key] === undefined) env[key] = value;
  }

  await run(["--enable-source-maps", "./dist/index.mjs"], env);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
