import { exec, execSync, spawn } from "child_process";
import fs from "fs";
import path from "path";
import { searchDuckDuckGo } from "../utils/searchDuckDuckGo";
import { getPythonBackendUrl } from "../config";

export interface ToolResult {
  success: boolean;
  message: string;
  data?: any;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: { name: string; description: string; type: string; required?: boolean }[];
  execute: (params: Record<string, any>) => Promise<ToolResult>;
}

const workspacePath = path.join(process.cwd(), "workspace");

const tools: Record<string, ToolDefinition> = {};

export function registerTool(tool: ToolDefinition) {
  tools[tool.name] = tool;
}

export function getTool(name: string): ToolDefinition | undefined {
  return tools[name];
}

export function getAllTools(): ToolDefinition[] {
  return Object.values(tools);
}

export function getToolsForLLM(): string {
  return JSON.stringify(
    Object.values(tools).map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }))
  );
}

const memoryStore: Record<string, string> = {};
(() => {
  try {
    const mp = path.join(workspacePath, "jarvis_memory.json");
    if (fs.existsSync(mp)) Object.assign(memoryStore, JSON.parse(fs.readFileSync(mp, "utf-8")));
  } catch {}
})();

function persistMemory() {
  try {
    const mp = path.join(workspacePath, "jarvis_memory.json");
    fs.writeFileSync(mp, JSON.stringify(memoryStore, null, 2), "utf-8");
  } catch {}
}

// ============================================================
// TOOL: app_launch
// ============================================================
registerTool({
  name: "app_launch",
  description: "Launches a desktop application by name. Works for any installed app like Chrome, VS Code, Spotify, Notepad, etc.",
  parameters: [
    { name: "app_name", type: "string", description: "Application name (e.g. 'chrome', 'visual studio code', 'notepad', 'spotify')", required: true },
    { name: "flags", type: "string", description: "Optional command-line flags or arguments", required: false },
  ],
  execute: async (params) => {
    const appName = (params.app_name || "").trim();
    if (!appName) return { success: false, message: "No application name provided." };
    try {
      // Forward to Python backend for robust existence checking and web fallbacks
      const backendUrl = getPythonBackendUrl();
      const res = await fetch(`${backendUrl}/api/app/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app_name: appName, action: "launch" })
      });
      const data = await res.json();
      return { success: data.success, message: data.message };
    } catch (e: any) {
      return { success: false, message: `Failed to launch "${appName}": ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: app_close
// ============================================================
registerTool({
  name: "app_close",
  description: "Closes a running application by process name.",
  parameters: [
    { name: "app_name", type: "string", description: "Process name or window title (e.g. 'chrome', 'notepad')", required: true },
  ],
  execute: async (params) => {
    const appName = (params.app_name || "").replace(/[^a-zA-Z0-9\s.\-]/g, "").trim();
    if (!appName) return { success: false, message: "No application name provided." };
    try {
      const backendUrl = getPythonBackendUrl();
      const res = await fetch(`${backendUrl}/api/app/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app_name: appName, action: "close" })
      });
      const data = await res.json();
      return { success: data.success, message: data.message };
    } catch (e: any) {
      return { success: false, message: `Failed to connect to Python backend for closing: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: shell_exec
// ============================================================
registerTool({
  name: "shell_exec",
  description: "Executes a shell command and returns stdout/stderr. Use for any system operation not covered by other tools.",
  parameters: [
    { name: "command", type: "string", description: "Full shell command to execute", required: true },
  ],
  execute: async (params) => {
    const command = (params.command || "").trim();
    if (!command) return { success: false, message: "No command provided." };
    return new Promise((resolve) => {
      exec(command, { timeout: 10000, maxBuffer: 1024 * 500 }, (error, stdout, stderr) => {
        const out = (stdout + (stderr ? "\nSTDERR: " + stderr : "")).slice(0, 2000);
        if (error && !stdout) resolve({ success: false, message: `Command failed: ${error.message}. ${stderr.slice(0, 500)}`, data: out });
        else resolve({ success: true, message: "Command executed.", data: out });
      });
    });
  },
});

// ============================================================
// TOOL: system_control
// ============================================================
registerTool({
  name: "system_control",
  description: "Performs system-level actions: lock, shutdown, restart, logout, volume_up, volume_down, mute, screenshot, minimize_all.",
  parameters: [
    { name: "action", type: "string", description: "Action: lock | shutdown | restart | logout | volume_up | volume_down | mute | minimize_all", required: true },
  ],
  execute: async (params) => {
    const action = (params.action || "").toLowerCase().trim();
    switch (action) {
      case "lock":
        exec("rundll32.exe user32.dll,LockWorkStation");
        return { success: true, message: "Workstation locked, sir." };
      case "shutdown":
        exec("shutdown /s /t 10");
        return { success: true, message: "System shutdown initiated. 10 second grace period." };
      case "restart":
        exec("shutdown /r /t 10");
        return { success: true, message: "System restart initiated. Back shortly." };
      case "logout":
        exec("shutdown /l");
        return { success: true, message: "Signing out." };
      case "volume_up":
        execSync("powershell -Command \"(New-Object -ComObject WScript.Shell).SendKeys([char]175)\"");
        return { success: true, message: "Volume increased." };
      case "volume_down":
        execSync("powershell -Command \"(New-Object -ComObject WScript.Shell).SendKeys([char]174)\"");
        return { success: true, message: "Volume decreased." };
      case "mute":
        execSync("powershell -Command \"(New-Object -ComObject WScript.Shell).SendKeys([char]173)\"");
        return { success: true, message: "Volume muted." };
      case "minimize_all":
        execSync("powershell -Command \"$shell = New-Object -ComObject shell.application; $shell.MinimizeAll()\"");
        return { success: true, message: "All windows minimized." };
      default:
        return { success: false, message: `Unknown action "${action}". Supported: lock, shutdown, restart, logout, volume_up, volume_down, mute, minimize_all.` };
    }
  },
});

// ============================================================
// TOOL: file_scan
// ============================================================
registerTool({
  name: "file_scan",
  description: "Lists files and folders in a given directory path. Recursive up to 2 levels deep.",
  parameters: [
    { name: "path", type: "string", description: "Directory path to scan. Use 'workspace' for the virtual workspace.", required: true },
  ],
  execute: async (params) => {
    let targetPath = (params.path || "workspace").trim();
    if (targetPath === "workspace" || targetPath === ".") targetPath = workspacePath;
    if (!fs.existsSync(targetPath)) return { success: false, message: `Path not found: ${targetPath}` };
    try {
      const items: string[] = [];
      const walk = (dir: string, depth: number) => {
        if (depth > 2) return;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const e of entries) {
          const full = path.join(dir, e.name);
          items.push((e.isDirectory() ? "[DIR] " : "[FILE] ") + full);
          if (e.isDirectory()) walk(full, depth + 1);
        }
      };
      walk(targetPath, 0);
      return { success: true, message: `Scanned ${items.length} items.`, data: items.join("\n") };
    } catch (e: any) {
      return { success: false, message: `Scan failed: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: file_read
// ============================================================
registerTool({
  name: "file_read",
  description: "Reads the contents of a file.",
  parameters: [
    { name: "path", type: "string", description: "Absolute or relative file path", required: true },
  ],
  execute: async (params) => {
    let fp = (params.path || "").trim();
    if (!fp) return { success: false, message: "No file path provided." };
    if (!fs.existsSync(fp)) {
      const alt = path.join(workspacePath, fp);
      if (fs.existsSync(alt)) fp = alt;
      else return { success: false, message: `File not found: ${fp}` };
    }
    try {
      const content = fs.readFileSync(fp, "utf-8").slice(0, 8000);
      return { success: true, message: `Read ${content.length} characters.`, data: content };
    } catch (e: any) {
      return { success: false, message: `Read failed: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: file_write
// ============================================================
registerTool({
  name: "file_write",
  description: "Creates or overwrites a file with given content.",
  parameters: [
    { name: "path", type: "string", description: "File path", required: true },
    { name: "content", type: "string", description: "Content to write", required: true },
  ],
  execute: async (params) => {
    let fp = (params.path || "").trim();
    const content = params.content || "";
    if (!fp) return { success: false, message: "No file path provided." };
    if (!path.isAbsolute(fp)) fp = path.join(workspacePath, fp);
    try {
      const dir = path.dirname(fp);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(fp, content, "utf-8");
      return { success: true, message: `File written: ${fp}` };
    } catch (e: any) {
      return { success: false, message: `Write failed: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: file_delete
// ============================================================
registerTool({
  name: "file_delete",
  description: "Deletes a file or empty directory.",
  parameters: [
    { name: "path", type: "string", description: "File path to delete", required: true },
  ],
  execute: async (params) => {
    let fp = (params.path || "").trim();
    if (!fp) return { success: false, message: "No path provided." };
    if (!fs.existsSync(fp)) {
      const alt = path.join(workspacePath, fp);
      if (fs.existsSync(alt)) fp = alt;
      else return { success: false, message: `File not found: ${fp}` };
    }
    try {
      const stat = fs.statSync(fp);
      if (stat.isDirectory()) fs.rmdirSync(fp);
      else fs.unlinkSync(fp);
      return { success: true, message: `Deleted: ${fp}` };
    } catch (e: any) {
      return { success: false, message: `Delete failed: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: web_search
// ============================================================
registerTool({
  name: "web_search",
  description: "Searches the web using DuckDuckGo and returns top results with titles, snippets, and URLs.",
  parameters: [
    { name: "query", type: "string", description: "The search query string", required: true },
  ],
  execute: async (params) => {
    const query = (params.query || "").trim();
    if (!query) return { success: false, message: "No search query provided." };
    const results = await searchDuckDuckGo(query);
    if (results.length === 0) return { success: false, message: "No results found." };
    const formatted = results.map((r, idx) => `${idx + 1}. ${r.title}\n   ${r.snippet}\n   URL: ${r.url}`).join("\n\n");
    return { success: true, message: `Found ${results.length} results for "${query}".`, data: formatted };
  },
});

// ============================================================
// TOOL: memory_set
// ============================================================
registerTool({
  name: "memory_set",
  description: "Stores a key-value pair in persistent memory for later reference.",
  parameters: [
    { name: "key", type: "string", description: "Memory key", required: true },
    { name: "value", type: "string", description: "Memory value", required: true },
  ],
  execute: async (params) => {
    const key = (params.key || "").trim();
    const value = (params.value || "").trim();
    if (!key) return { success: false, message: "No memory key provided." };
    memoryStore[key] = value;
    persistMemory();
    return { success: true, message: `Memory stored: "${key}" = "${value}".` };
  },
});

// ============================================================
// TOOL: memory_get
// ============================================================
registerTool({
  name: "memory_get",
  description: "Recalls a value from persistent memory by key.",
  parameters: [
    { name: "key", type: "string", description: "Memory key to recall", required: true },
  ],
  execute: async (params) => {
    const key = (params.key || "").trim();
    if (!key) return { success: false, message: "No key provided." };
    const value = memoryStore[key];
    if (value === undefined) return { success: false, message: `No memory found for key: "${key}".` };
    return { success: true, message: `Memory "${key}": "${value}".`, data: value };
  },
});

// ============================================================
// TOOL: web_fetch — fetch raw HTML/text from any URL
// ============================================================
registerTool({
  name: "web_fetch",
  description: "Fetches the text content of a web page by URL, stripping HTML tags.",
  parameters: [
    { name: "url", type: "string", description: "Full HTTPS URL to fetch", required: true },
  ],
  execute: async (params) => {
    const url = (params.url || "").trim();
    if (!url.startsWith("http")) return { success: false, message: "Invalid URL. Must start with http:// or https://" };
    try {
      const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(12000) });
      if (!response.ok) return { success: false, message: `HTTP ${response.status}.` };
      const text = (await response.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 5000);
      return { success: true, message: `Fetched ${url}.`, data: text };
    } catch (e: any) {
      return { success: false, message: `Fetch failed: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: open_url — Open URL in default browser
// ============================================================
registerTool({
  name: "open_url",
  description: "Opens a URL in the default system browser.",
  parameters: [
    { name: "url", type: "string", description: "URL to open", required: true },
  ],
  execute: async (params) => {
    const url = (params.url || "").trim();
    if (!url) return { success: false, message: "No URL provided." };
    try {
      const proc = spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" });
      proc.unref();
      return { success: true, message: `Opened ${url} in browser.` };
    } catch (e: any) {
      return { success: false, message: `Failed to open URL: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: wait — pause for N seconds (useful between steps)
// ============================================================
registerTool({
  name: "wait",
  description: "Pauses execution for N seconds. Use when waiting for an operation to complete.",
  parameters: [
    { name: "seconds", type: "number", description: "Seconds to wait", required: true },
  ],
  execute: async (params) => {
    const seconds = Math.min(Math.max(Number(params.seconds) || 1, 0.5), 10);
    await new Promise((r) => setTimeout(r, seconds * 1000));
    return { success: true, message: `Waited ${seconds} seconds.` };
  },
});

// ============================================================
// TOOL: file_move — Move/rename a file or directory
// ============================================================
registerTool({
  name: "file_move",
  description: "Moves or renames a file/directory from source to destination.",
  parameters: [
    { name: "source", type: "string", description: "Source file path", required: true },
    { name: "destination", type: "string", description: "Destination file path", required: true },
  ],
  execute: async (params) => {
    let src = (params.source || "").trim();
    let dst = (params.destination || "").trim();
    if (!src || !dst) return { success: false, message: "Both source and destination are required." };
    if (!path.isAbsolute(src)) src = path.join(workspacePath, src);
    if (!path.isAbsolute(dst)) dst = path.join(workspacePath, dst);
    if (!fs.existsSync(src)) return { success: false, message: `Source not found: ${src}` };
    try {
      const dir = path.dirname(dst);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.renameSync(src, dst);
      return { success: true, message: `Moved "${src}" → "${dst}".` };
    } catch (e: any) {
      return { success: false, message: `Move failed: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: file_copy — Copy a file
// ============================================================
registerTool({
  name: "file_copy",
  description: "Copies a file from source to destination.",
  parameters: [
    { name: "source", type: "string", description: "Source file path", required: true },
    { name: "destination", type: "string", description: "Destination file path", required: true },
  ],
  execute: async (params) => {
    let src = (params.source || "").trim();
    let dst = (params.destination || "").trim();
    if (!src || !dst) return { success: false, message: "Both source and destination required." };
    if (!path.isAbsolute(src)) src = path.join(workspacePath, src);
    if (!path.isAbsolute(dst)) dst = path.join(workspacePath, dst);
    if (!fs.existsSync(src)) return { success: false, message: `Source not found: ${src}` };
    try {
      const dir = path.dirname(dst);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(src, dst);
      return { success: true, message: `Copied "${src}" → "${dst}".` };
    } catch (e: any) {
      return { success: false, message: `Copy failed: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: app_search — Find apps in the index
// ============================================================
import { searchApp as searchAppIndex, getAppIndex } from "./appIndexer";
registerTool({
  name: "app_search",
  description: "Searches the local system app index for installed applications. Use before app_launch when you're not sure of the exact name.",
  parameters: [
    { name: "query", type: "string", description: "Partial or full app name to search", required: true },
  ],
  execute: async (params) => {
    const q = (params.query || "").trim();
    if (!q) {
      const list = getAppIndex().slice(0, 20).map(a => a.display_name);
      return { success: true, message: `Top 20 apps:`, data: list };
    }
    const result = searchAppIndex(q);
    if (!result) return { success: false, message: `No app matching "${q}" found in index.` };
    return { success: true, message: `Found: ${result.display_name} (${result.category})`, data: result };
  },
});

// ============================================================
// TOOL: window_control — manage open windows
// ============================================================
registerTool({
  name: "window_control",
  description: "Controls open windows on Windows desktop. Actions: minimize, maximize, restore, close, focus, snap_left, snap_right.",
  parameters: [
    { name: "action", type: "string", description: "minimize | maximize | restore | close | focus | snap_left | snap_right", required: true },
    { name: "title", type: "string", description: "Window title (partial match, e.g. 'chrome', 'notepad', 'word')", required: true },
  ],
  execute: async (params) => {
    const action = (params.action || "").toLowerCase().trim();
    const title = (params.title || "").trim();
    if (!action || !title) return { success: false, message: "Both action and title required." };
    const ps = `powershell -Command "$w = Get-Process | Where-Object { $_.MainWindowTitle -like '*${title}*' -and $_.MainWindowTitle -ne '' } | Select-Object -First 1; if ($w) { $h = $w.MainWindowHandle; Add-Type -AssemblyName System.Windows.Forms; $api = Add-Type -Name Win -Namespace PInvoke -PassThru -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n);'; switch ('${action}') { 'minimize' { $api::ShowWindow($h, 6) } 'maximize' { $api::ShowWindow($h, 3) } 'restore' { $api::ShowWindow($h, 9) } 'close' { $w.CloseMainWindow() | Out-Null } 'focus' { $api::ShowWindow($h, 9); $api::ShowWindow($h, 5) } default { 'unknown' } }; 'OK' } else { 'NOT_FOUND' }"`;
    try {
      const out = execSync(ps, { timeout: 8000, encoding: "utf-8" }).trim();
      if (out === "NOT_FOUND") return { success: false, message: `No window matching "${title}" found.` };
      return { success: true, message: `${action} on "${title}" executed.` };
    } catch (e: any) {
      return { success: false, message: `Window control failed: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: news_summary — Search and summarize news
// ============================================================
registerTool({
  name: "news_summary",
  description: "Fetches the latest news on a topic, summarizes the top 3 results into a digest.",
  parameters: [
    { name: "topic", type: "string", description: "News topic, e.g. 'AI', 'technology', 'world news', 'sports'", required: true },
  ],
  execute: async (params) => {
    const topic = (params.topic || "").trim();
    if (!topic) return { success: false, message: "No topic provided." };
    const query = `${topic} latest news today`;
    const results = await searchDuckDuckGo(query);
    if (results.length === 0) return { success: false, message: `No news found for "${topic}".` };
    const top = results.slice(0, 3);
    const fetched: string[] = [];
    for (const r of top) {
      try {
        const resp = await fetch(r.url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) });
        const text = (await resp.text()).replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 1000);
        fetched.push(`HEADLINE: ${r.title}\nSOURCE: ${r.site}\nURL: ${r.url}\nEXCERPT: ${text.slice(0, 400)}...\n`);
      } catch {
        fetched.push(`HEADLINE: ${r.title}\nSOURCE: ${r.site}\nURL: ${r.url}\nSNIPPET: ${r.snippet}\n`);
      }
    }
    return {
      success: true,
      message: `Latest ${topic} news digest (3 sources).`,
      data: fetched.join("\n---\n\n"),
    };
  },
});

// ============================================================
// TOOL: browser_youtube — Open YouTube search and (optionally) play
// ============================================================
registerTool({
  name: "browser_youtube",
  description: "Opens YouTube search for a query in the default browser. For 'play latest video of X' or 'search YouTube for X'.",
  parameters: [
    { name: "query", type: "string", description: "YouTube search query (creator name, song title, topic)", required: true },
  ],
  execute: async (params) => {
    const query = (params.query || "").trim();
    if (!query) return { success: false, message: "No YouTube query provided." };
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    try {
      const proc = spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" });
      proc.unref();
      return { success: true, message: `YouTube opened with search: "${query}". The latest videos should be at the top of the results, sir.` };
    } catch (e: any) {
      return { success: false, message: `Failed to open YouTube: ${e.message}` };
    }
  },
});

// ============================================================
// TOOL: list_processes — Show running processes
// ============================================================
registerTool({
  name: "list_processes",
  description: "Lists currently running Windows processes (name and PID). Useful for diagnostics.",
  parameters: [],
  execute: async () => {
    try {
      const out = execSync('tasklist /FO CSV /NH 2>nul | findstr /v "^$" | sort /R /+52 | head -25', { timeout: 8000, encoding: "utf-8" });
      const lines = out.split("\n").filter(Boolean).slice(0, 25);
      return { success: true, message: `Top 25 running processes.`, data: lines.join("\n") };
    } catch (e: any) {
      try {
        const fallback = execSync('tasklist /FO CSV /NH', { timeout: 8000, encoding: "utf-8" }).split("\n").slice(0, 25).join("\n");
        return { success: true, message: "Running processes.", data: fallback };
      } catch (e2: any) {
        return { success: false, message: `Process list failed: ${e2.message}` };
      }
    }
  },
});
