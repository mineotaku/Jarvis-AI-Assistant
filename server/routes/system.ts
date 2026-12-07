import { Router } from "express";
import os from "os";

const router = Router();

function sampleCpu() {
  return os.cpus().reduce((sample, cpu) => ({
    idle: sample.idle + cpu.times.idle,
    total: sample.total + Object.values(cpu.times).reduce((sum, time) => sum + time, 0)
  }), { idle: 0, total: 0 });
}

let previous = sampleCpu();
let cpuPercent = 0;
function getCpuLoad() {
  const current = sampleCpu();
  const elapsed = current.total - previous.total;
  if (elapsed > 0) {
    cpuPercent = Math.round(100 * (1 - (current.idle - previous.idle) / elapsed));
    previous = current;
  }
  return cpuPercent;
}

router.get("/api/system/stats", (req, res) => {
  const freeMem = os.freemem();
  const totalMem = os.totalmem();
  const ramUsedPercent = Math.round(((totalMem - freeMem) / totalMem) * 100);
  const cpuLoadPercent = getCpuLoad();

  res.json({ cpu: cpuLoadPercent, ram: ramUsedPercent, security: "unassessed" });
});

router.post("/api/exec/open", (req, res) => {
  const { app } = req.body;
  if (!app || typeof app !== "string") {
    return res.status(400).json({ error: "Missing app parameter" });
  }

  const executables: Record<string, string> = {
    chrome: "chrome.exe", notepad: "notepad.exe", explorer: "explorer.exe",
    cmd: "cmd.exe", calc: "calc.exe", mspaint: "mspaint.exe"
  };
  const target = executables[app.toLowerCase().trim()];
  if (typeof target !== "string") return res.status(400).json({ error: "Unknown shortcut" });
  import("child_process").then(({ spawn }) => {
    const proc = spawn(target, [], { detached: true, stdio: "ignore" });
    proc.once("error", () => res.status(503).json({ success: false, message: "Application unavailable." }));
    proc.once("spawn", () => {
      proc.unref();
      res.json({ success: true, message: "Application launched." });
    });
  }).catch(nextError => res.status(500).json({ error: String(nextError) }));
});

export default router;

