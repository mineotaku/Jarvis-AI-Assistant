import { Router } from "express";
import multer from "multer";
import { getEnvValue, backendFetch } from "../config";
import { searchDuckDuckGo } from "../utils/searchDuckDuckGo";
import { runAgentLoop } from "../tools/agentLoop";
import { quickRoute } from "../tools/quickRouter";
import { buildAppIndex, searchApp, isIndexed, getAppIndex } from "../tools/appIndexer";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// ============================================================
// Preload app index
// ============================================================
buildAppIndex().catch((e) => console.log("[JARVIS] App index build postponed:", e.message));

// ============================================================
// POST /api/jarvis/command — Main intelligence endpoint
// ============================================================
router.post("/api/jarvis/command", async (req, res) => {
  const { command, history = [], memory = {}, activeContact = "Dad" } = req.body;
  if (typeof command !== "string" || !command.trim()) {
    return res.status(400).json({ error: "Missing or invalid command parameter" });
  }

  // Step 1: check if this is a fast-path simple command
  try {
    const qr = await quickRoute(command, typeof req.body.pendingApp === "string" ? req.body.pendingApp : undefined);
    if (qr.routed && qr.reply) {
      return res.json({ reply: qr.reply, actions: [], pendingApp: qr.pendingApp });
    }
  } catch {
    return res.status(502).json({ reply: "The shortcut failed. Check the desktop before retrying." });
  }

  let pythonReady = false;
  try {
    const health = await backendFetch("/api/health", { signal: AbortSignal.timeout(2000) });
    pythonReady = health.ok && (await health.json()).llm_configured;
  } catch {}
  if (pythonReady) {
    try {
      const response = await backendFetch("/api/jarvis/command", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body), signal: AbortSignal.timeout(180000)
      });
      const data = await response.json();
      return res.status(response.status).json(response.ok ? data : { reply: data.detail || "Command failed." });
    } catch {
      return res.status(502).json({ reply: "Command status unknown. Check the desktop before retrying." });
    }
  }

  // Step 3: Node.js agent loop (no Python dependency)
  const apiKey = getEnvValue("NVIDIA_API_KEY");
  if (!apiKey || apiKey.trim() === "") {
    return res.json({
      reply: "Sir, my neural core requires an NVIDIA API key. Please configure it in Sector Config.",
      actions: [],
    });
  }

  try {
    const result = await runAgentLoop(command);
    return res.json({ reply: result.reply, actions: [], agentSteps: result.steps, toolResults: result.toolResults });
  } catch (error) {
    console.error("[JARVIS Agent] Failed:", error);
    return res.status(500).json({ reply: "Sir, I encountered an error processing that request. My neural core may be misaligned.", actions: [] });
  }
});

// ============================================================
// PROXY endpoints (backward compatible)
// ============================================================

router.post("/api/transcribe", (req: any, res) => {
  upload.single("file")(req, res, async (err: any) => {
    if (err) return res.status(400).json({ text: "", success: false, error: err.message });
    try {
      if (!req.file) throw new Error("No file uploaded");
      const formData = new FormData();
      const blob = new Blob([req.file.buffer], { type: req.file.mimetype });
      formData.append("file", blob, req.file.originalname || "audio.wav");
      const response = await backendFetch("/api/transcribe", { method: "POST", body: formData });
      if (!response.ok) throw new Error(`Python transcribe failed: ${response.status}`);
      return res.json(await response.json());
    } catch (e: any) {
      console.error("[TRANSCRIBE PROXY] Error:", e.message);
      return res.status(500).json({ text: "", success: false, error: e.message });
    }
  });
});

router.post("/api/window/control", async (req, res) => {
  const { action, title = "", title1 = "", title2 = "" } = req.body || {};
  if (!action || typeof action !== "string") return res.status(400).json({ success: false, error: "Missing action" });
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const response = await backendFetch("/api/window/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, title, title1, title2 }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (response.ok) return res.json(await response.json());
    return res.status(response.status).json({ success: false, error: `Python HTTP ${response.status}` });
  } catch (e: any) {
    return res.status(503).json({ success: false, error: `Python unavailable: ${e?.message || e}` });
  }
});

router.post("/api/app/control", async (req, res) => {
  const { app_name, action = "launch" } = req.body || {};
  if (!app_name) return res.status(400).json({ success: false, error: "Missing app_name" });
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const response = await backendFetch("/api/app/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app_name, action }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (response.ok) return res.json(await response.json());
  } catch {}
  return res.status(503).json({ success: false, error: "Python backend unavailable. Use `/api/jarvis/command` instead." });
});

router.post("/api/reminders/add", async (req, res) => {
  try {
    const response = await backendFetch("/api/reminders/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req.body),
    });
    return res.json(await response.json());
  } catch {
    return res.json({ success: false, message: "Scheduler requires the Python backend." });
  }
});

router.get("/api/reminders/active", async (_req, res) => {
  try {
    const response = await backendFetch("/api/reminders/active");
    return res.json(await response.json());
  } catch {
    return res.json([]);
  }
});

router.post("/api/reminders/cancel", async (req, res) => {
  try {
    const response = await backendFetch("/api/reminders/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req.body),
    });
    return res.json(await response.json());
  } catch {
    return res.json({ success: false, message: "Scheduler requires the Python backend." });
  }
});

// ============================================================
// /api/app/search — Search the native app index
// ============================================================
router.get("/api/app/search", (req, res) => {
  const q = req.query.q;
  if (!q || typeof q !== "string") return res.json([]);
  const results = searchApp(q);
  return res.json(results ? [results] : []);
});

router.get("/api/app/all", (_req, res) => {
  return res.json(getAppIndex().slice(0, 100));
});

router.get("/api/app/status", (_req, res) => {
  return res.json({ indexed: isIndexed(), count: getAppIndex().length });
});

for (const endpoint of ["/api/contacts", "/api/contacts/save", "/api/contacts/delete"]) {
  const method = endpoint.endsWith("contacts") ? "get" : "post";
  router[method](endpoint, async (req, res) => {
    try {
      const response = await backendFetch(endpoint, {
        method: req.method, headers: { "Content-Type": "application/json" },
        body: method === "post" ? JSON.stringify(req.body) : undefined
      });
      res.status(response.status).json(await response.json());
    } catch {
      res.status(503).json({ success: false, message: "Contacts require the Python service." });
    }
  });
}

router.get("/api/mail/briefing", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const upstream = await backendFetch("/api/mail/briefing", { signal: AbortSignal.timeout(45000) });
    res.status(upstream.status).json(await upstream.json());
  } catch {
    res.status(503).json({ status: "error", message: "Inbox check unavailable. Start the Python service." });
  }
});

export default router;
