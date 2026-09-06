import { Router } from "express";
import { getEnvValue, saveEnvValue } from "../config";

const router = Router();

router.get("/api/config", (req, res) => {
  const key = getEnvValue("NVIDIA_API_KEY");
  let maskedKey = "";
  if (key) {
    if (key.length > 10) {
      maskedKey = key.slice(0, 6) + "..." + key.slice(-4);
    } else {
      maskedKey = "•".repeat(key.length);
    }
  }
  res.json({
    NVIDIA_API_KEY: maskedKey,
    NVIDIA_MODEL: getEnvValue("NVIDIA_MODEL") || "meta/llama-3.2-1b-instruct",
    PYTHON_BACKEND_URL: (process.env.PYTHON_BACKEND_URL || "http://127.0.0.1:8000").replace("localhost", "127.0.0.1")
  });
});

router.post("/api/config/save", (req, res) => {
  const { key, model } = req.body;
  if (key !== undefined) {
    const trimmedKey = key.trim();
    const currentKey = getEnvValue("NVIDIA_API_KEY");
    // Skip if key is empty or matches the current value
    if (!trimmedKey) {
      return res.status(400).json({ success: false, message: "API key cannot be empty." });
    }
    // Only save if the key has actually changed from the current one
    if (trimmedKey !== currentKey) {
      saveEnvValue("NVIDIA_API_KEY", trimmedKey);
    }
  }
  if (model) saveEnvValue("NVIDIA_MODEL", model);
  res.json({ success: true, message: "Configuration persisted locally, sir." });
});

export default router;

