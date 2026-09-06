import { Router } from "express";
import os from "os";

const router = Router();

// Use os.loadavg() for platform-independent CPU measurement
function getCpuLoad(): number {
  const load = os.loadavg();
  if (load.length > 0) {
    return Math.min(100, Math.round(load[0] * 100 / os.cpus().length));
  }
  return 0;
}

router.get("/api/system/stats", (req, res) => {
  const freeMem = os.freemem();
  const totalMem = os.totalmem();
  const ramUsedPercent = Math.round(((totalMem - freeMem) / totalMem) * 100);
  const cpuLoadPercent = getCpuLoad();

  res.json({ cpu: cpuLoadPercent, ram: ramUsedPercent, security: "secured" });
});

router.post("/api/exec/open", (req, res) => {
  const { app } = req.body;
  if (!app || typeof app !== "string") {
    return res.status(400).json({ error: "Missing app parameter" });
  }

  // Sanitize the app name to prevent command injection
  const sanitized = app.replace(/[^a-zA-Z0-9\s\-.]/g, "").trim();
  if (!sanitized || sanitized.length > 50) {
    return res.status(400).json({ error: "Invalid app name" });
  }

  const appMap: Record<string, string> = {
    chrome: "chrome",
    notepad: "notepad",
    explorer: "explorer",
    cmd: "cmd",
    calc: "calc",
    mspaint: "mspaint",
  };
  const target = appMap[sanitized.toLowerCase()] || sanitized;

  // Use spawn with args array instead of exec to prevent command injection
  import("child_process").then(({ spawn }) => {
    const proc = spawn("cmd", ["/c", "start", "", target], {
      detached: true,
      stdio: "ignore",
      timeout: 5000,
    });
    proc.on("error", (err) => {
      console.error(`Failed to launch app ${sanitized}:`, err);
      return res.status(500).json({ error: `Failed to launch app: ${err.message}` });
    });
    proc.unref();
    res.json({ success: true, message: `Successfully launched ${sanitized}` });
  }).catch((err) => {
    res.status(500).json({ error: `Failed to launch: ${err.message}` });
  });
});

export default router;

