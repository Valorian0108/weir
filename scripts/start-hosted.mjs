import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

mkdirSync(join(process.cwd(), "data"), { recursive: true });

function startKeeper() {
  const child = spawn(process.execPath, ["src/cli/keeper-weir.ts"], {
    stdio: "inherit",
    env: process.env,
  });
  child.on("exit", (code, signal) => {
    console.error(`weir keeper exited (${code ?? signal}); restarting in 5s`);
    setTimeout(startKeeper, 5_000);
  });
}

startKeeper();

const nextBin = join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
const port = process.env.PORT ?? "3000";
const app = spawn(process.execPath, [nextBin, "start", "-H", "0.0.0.0", "-p", port], {
  stdio: "inherit",
  env: process.env,
});

app.on("exit", (code, signal) => {
  console.error(`next exited (${code ?? signal})`);
  process.exit(code ?? 1);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    app.kill(signal);
    process.exit(0);
  });
}