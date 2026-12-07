import fs from "fs";
import path from "path";
import modelDefaults from "../jarvis-python/model-defaults.json";
import dotenv from "dotenv";

dotenv.config();

/** Escapes special regex characters so a string can be used as a literal pattern. */
function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function getPythonBackendUrl(): string {
  try {
    const portFile = fs.readFileSync(path.join(process.cwd(), ".jarvis-port"), "utf-8").trim();
    if (portFile && !isNaN(Number(portFile))) {
      return `http://127.0.0.1:${portFile}`;
    }
  } catch (e) {}
  return (process.env.PYTHON_BACKEND_URL || "http://127.0.0.1:8000").replace("localhost", "127.0.0.1");
}

export function getEnvValue(key: string): string {
  const escaped = escapeRegex(key);
  const localEnvPath = path.join(process.cwd(), ".env.local");
  if (fs.existsSync(localEnvPath)) {
    const content = fs.readFileSync(localEnvPath, "utf-8");
    const match = content.match(new RegExp(`^${escaped}=(.*)$`, "m"));
    if (match) {
      let val = match[1].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.substring(1, val.length - 1);
      }
      return val;
    }
  }
  const mainEnvPath = path.join(process.cwd(), ".env");
  if (fs.existsSync(mainEnvPath)) {
    const content = fs.readFileSync(mainEnvPath, "utf-8");
    const match = content.match(new RegExp(`^${escaped}=(.*)$`, "m"));
    if (match) {
      let val = match[1].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.substring(1, val.length - 1);
      }
      return val;
    }
  }
  return process.env[key] || "";
}

export function saveEnvValue(key: string, value: string): void {
  const localEnvPath = path.join(process.cwd(), ".env.local");
  let content = "";
  if (fs.existsSync(localEnvPath)) {
    content = fs.readFileSync(localEnvPath, "utf-8");
  }
  const escaped = escapeRegex(key);
  const regex = new RegExp(`^${escaped}=.*$`, "m");
  if (regex.test(content)) {
    content = content.replace(regex, () => `${key}="${value}"`);
  } else {
    content += `\n${key}="${value}"\n`;
  }
  fs.writeFileSync(localEnvPath, content.trim() + "\n", "utf-8");
}

export function backendFetch(endpoint: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  if (endpoint !== "/api/health") {
    headers.set("x-jarvis-token", fs.readFileSync(path.join(process.cwd(), ".jarvis-token"), "utf8"));
  }
  return fetch(new URL(endpoint, getPythonBackendUrl()), {
    signal: AbortSignal.timeout(15000), ...options, headers, redirect: "error"
  });
}

export function getNvidiaModel(): string {
  const selected = getEnvValue("NVIDIA_MODEL").trim();
  return selected && !modelDefaults.legacyText.includes(selected) ? selected : modelDefaults.text;
}
