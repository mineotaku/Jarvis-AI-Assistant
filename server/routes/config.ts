import { Router } from "express";
import { getNvidiaModel, getEnvValue, saveEnvValue, getPythonBackendUrl } from "../config";

const router = Router();

router.get("/api/config", (req, res) => {
  const key = getEnvValue("NVIDIA_API_KEY");
  res.json({
    keyConfigured: Boolean(key),
    NVIDIA_MODEL: getNvidiaModel(),
    PYTHON_BACKEND_URL: getPythonBackendUrl()
  });
});

router.post("/api/config/save", (req, res) => {
  const { key, model } = req.body;
  if ([key, model].some(value => value !== undefined && (typeof value !== "string" || /[\r\n"\\]/.test(value)))) {
    return res.status(400).json({ success: false, message: "Invalid configuration value." });
  }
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
  res.json({ success: true, keyConfigured: Boolean(getEnvValue("NVIDIA_API_KEY")), message: "Settings saved. Restart the Python service to reload its models." });
});

export default router;

