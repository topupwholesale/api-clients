// Next.js calls register() once when the server starts. The watcher needs a server that keeps running: next start, Docker, a VPS.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { settings, watch } = await import("./lib/store");
    settings(); // a missing setting stops the start, not the first purchase
    void watch();
  }
}
