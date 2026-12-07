import { workspaceFile } from "../tools/toolRegistry";
import { Router } from "express";
import fs from "fs";
import path from "path";

const router = Router();
const workspacePath = path.join(process.cwd(), "workspace");

// Ensure workspace exists
if (!fs.existsSync(workspacePath)) {
  fs.mkdirSync(workspacePath, { recursive: true });
  fs.writeFileSync(path.join(workspacePath, "diagnostic_readout.txt"), `[JARVIS VFS INITIALIZED]\nSystem sector: workspace/\nStatus: Connected\nIntegrity: 100%\nTime: ${new Date().toISOString()}`, "utf-8");
  fs.writeFileSync(path.join(workspacePath, "local_scrapers.py"), `# Local scraping routines\ndef get_local_telemetry():\n    return "Telemetry online, sir."\n`, "utf-8");
}

router.get("/api/files", (req, res) => {
  try {
    const fileNames = fs.readdirSync(workspacePath);
    const files = [];
    for (const name of fileNames) {
      try {
        const filePath = workspaceFile(name);
        const stats = fs.statSync(filePath);
        if (stats.isDirectory()) continue;
        
        let type: "text" | "code" | "system" = "text";
        if (name.endsWith(".py") || name.endsWith(".js") || name.endsWith(".ts") || name.endsWith(".html") || name.endsWith(".json")) {
          type = "code";
        } else if (name.includes("diagnostic")) {
          type = "system";
        }
        let content = "";
        if (stats.size < 500000) {
          content = fs.readFileSync(filePath, "utf-8");
        }
        files.push({ name, content, type, createdAt: stats.birthtime.toISOString() });
      } catch (statErr) {
        // file might have been deleted in the meantime
      }
    }
    res.json(files);
  } catch (e) {
    res.status(500).json({ error: "Failed to read VFS directory" });
  }
});

router.post("/api/files/save", (req, res) => {
  const { filename, content } = req.body;
  if (!filename) return res.status(400).json({ error: "Missing filename parameter" });
  const safeName = path.basename(filename);
  try {
    fs.writeFileSync(workspaceFile(safeName), content || "", "utf-8");
    res.json({ success: true, message: `File ${safeName} written to workspace disk.` });
  } catch (e) {
    res.status(500).json({ error: "Failed to write file to disk" });
  }
});

router.post("/api/files/delete", (req, res) => {
  const { filename } = req.body;
  if (!filename) return res.status(400).json({ error: "Missing filename parameter" });
  const safeName = path.basename(filename);
  try {
    const filePath = workspaceFile(safeName);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      res.json({ success: true, message: `File ${safeName} purged from workspace.` });
    } else {
      res.status(404).json({ error: "File not found" });
    }
  } catch (e) {
    res.status(500).json({ error: "Failed to delete file" });
  }
});

export default router;
