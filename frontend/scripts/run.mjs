// Starts `next dev` or `next start` on the PORT set in .env / .env.local.
// Next.js chooses its port before it reads .env files, so this launcher loads them first.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import nextEnv from "@next/env";

const [command, ...rest] = process.argv.slice(2);
if (command !== "dev" && command !== "start") {
  console.error("Usage: node scripts/run.mjs <dev|start> [next options]");
  process.exit(1);
}

const projectDir = fileURLToPath(new URL("..", import.meta.url));
nextEnv.loadEnvConfig(projectDir, command === "dev");

const port = Number(process.env.PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT is missing or invalid. Add PORT=<number> to frontend/.env.local.");
  process.exit(1);
}

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, command, "-p", String(port), ...rest], { stdio: "inherit" });
child.on("exit", (code, signal) => (signal ? process.kill(process.pid, signal) : process.exit(code ?? 0)));
