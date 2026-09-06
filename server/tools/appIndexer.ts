import fs from "fs";
import path from "path";

export interface AppEntry {
  name: string;
  display_name: string;
  target_path: string;
  category: string;
}

let appIndex: Map<string, AppEntry> = new Map();
let loaded = false;

const INDEX_PATH = path.join(process.cwd(), "workspace", "jarvis_app_index.json");

function sanitizeName(exeName: string): string {
  return exeName.replace(/\.exe$/i, "").replace(/[-_]/g, " ").replace(/\s+/g, " ").trim();
}

function guessCategory(name: string, dir: string): string {
  const dl = dir.toLowerCase();
  const nl = name.toLowerCase();
  if (nl.includes("chrome") || nl.includes("firefox") || nl.includes("edge") || nl.includes("opera") || nl.includes("brave")) return "browser";
  if (dl.includes("microsoft office") || dl.includes("libreoffice") || nl.includes("word") || nl.includes("excel") || nl.includes("powerpoint")) return "office";
  if (nl.includes("code") || nl.includes("sublime") || nl.includes("notepad") || nl.includes("terminal") || nl.includes("powershell") || nl.includes("cmd")) return "development";
  if (dl.includes("game") || nl.includes("steam") || nl.includes("epic") || nl.includes("minecraft")) return "gaming";
  if (nl.includes("spotify") || nl.includes("vlc") || nl.includes("music") || nl.includes("video") || nl.includes("photo")) return "media";
  return "utility";
}

function findExecutables(dir: string, maxDepth: number = 2): string[] {
  const results: string[] = [];
  if (maxDepth < 0) return results;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isFile() && e.name.endsWith(".exe") && !e.name.toLowerCase().startsWith("unins")) {
        results.push(full);
      } else if (e.isDirectory() && maxDepth > 0 && !e.name.startsWith(".")) {
        results.push(...findExecutables(full, maxDepth - 1));
      }
    }
  } catch {}
  return results.slice(0, 50);
}

export async function buildAppIndex(): Promise<void> {
  if (loaded) return;

  const entries: AppEntry[] = [];

  // 1. Scan Start Menu shortcuts
  const startDirs = [
    path.join(process.env.PROGRAMDATA || "", "Microsoft", "Windows", "Start Menu"),
    path.join(process.env.APPDATA || "", "Microsoft", "Windows", "Start Menu"),
  ];
  for (const sd of startDirs) {
    if (!fs.existsSync(sd)) continue;
    const walk = (dir: string) => {
      try {
        const ents = fs.readdirSync(dir, { withFileTypes: true });
        for (const e of ents) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) walk(full);
          else if (e.name.endsWith(".lnk") || e.name.endsWith(".exe")) {
            const displayName = sanitizeName(path.basename(e.name, path.extname(e.name)));
            if (displayName.length >= 2) {
              entries.push({
                name: displayName.toLowerCase(),
                display_name: displayName,
                target_path: full,
                category: guessCategory(displayName, full),
              });
            }
          }
        }
      } catch {}
    };
    walk(sd);
  }

  // 2. Scan Program Files directories
  const programDirs = [
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
  ].filter(Boolean) as string[];

  for (const pd of programDirs) {
    if (!fs.existsSync(pd)) continue;
    try {
      const subDirs = fs.readdirSync(pd, { withFileTypes: true });
      for (const d of subDirs) {
        if (!d.isDirectory()) continue;
        const full = path.join(pd, d.name);
        const exes = findExecutables(full, 2);
        for (const exe of exes) {
          const name = sanitizeName(path.basename(exe));
          if (!name || name.length < 2) continue;
          const exists = entries.some((e) => e.target_path === exe);
          if (!exists && entries.length < 300) {
            entries.push({
              name: name.toLowerCase(),
              display_name: name,
              target_path: exe,
              category: guessCategory(name, full),
            });
          }
        }
      }
    } catch {}
  }

  // 3. Windows built-in apps
  const windowsApps: AppEntry[] = [
    { name: "notepad", display_name: "Notepad", target_path: "notepad", category: "development" },
    { name: "calculator", display_name: "Calculator", target_path: "calc", category: "utility" },
    { name: "calc", display_name: "Calculator", target_path: "calc", category: "utility" },
    { name: "explorer", display_name: "File Explorer", target_path: "explorer", category: "utility" },
    { name: "chrome", display_name: "Google Chrome", target_path: "chrome", category: "browser" },
    { name: "google chrome", display_name: "Google Chrome", target_path: "chrome", category: "browser" },
    { name: "edge", display_name: "Microsoft Edge", target_path: "msedge", category: "browser" },
    { name: "microsoft edge", display_name: "Microsoft Edge", target_path: "msedge", category: "browser" },
    { name: "firefox", display_name: "Firefox", target_path: "firefox", category: "browser" },
    { name: "task manager", display_name: "Task Manager", target_path: "taskmgr", category: "utility" },
    { name: "control panel", display_name: "Control Panel", target_path: "control", category: "utility" },
    { name: "settings", display_name: "Settings", target_path: "ms-settings:", category: "utility" },
    { name: "paint", display_name: "Paint", target_path: "mspaint", category: "media" },
    { name: "cmd", display_name: "Command Prompt", target_path: "cmd", category: "development" },
    { name: "command prompt", display_name: "Command Prompt", target_path: "cmd", category: "development" },
    { name: "powershell", display_name: "PowerShell", target_path: "powershell", category: "development" },
    { name: "snipping tool", display_name: "Snipping Tool", target_path: "snippingtool", category: "utility" },
    { name: "spotify", display_name: "Spotify", target_path: "spotify", category: "media" },
    { name: "vlc", display_name: "VLC Media Player", target_path: "vlc", category: "media" },
    { name: "discord", display_name: "Discord", target_path: "discord", category: "utility" },
    { name: "zoom", display_name: "Zoom", target_path: "zoom", category: "utility" },
    { name: "slack", display_name: "Slack", target_path: "slack", category: "utility" },
    { name: "whatsapp", display_name: "WhatsApp", target_path: "whatsapp", category: "utility" },
    { name: "telegram", display_name: "Telegram", target_path: "telegram", category: "utility" },
    { name: "vs code", display_name: "Visual Studio Code", target_path: "code", category: "development" },
    { name: "visual studio code", display_name: "Visual Studio Code", target_path: "code", category: "development" },
    { name: "visual studio", display_name: "Visual Studio", target_path: "devenv", category: "development" },
    { name: "intellij", display_name: "IntelliJ IDEA", target_path: "idea64", category: "development" },
    { name: "photoshop", display_name: "Adobe Photoshop", target_path: "photoshop", category: "media" },
    { name: "premiere", display_name: "Adobe Premiere", target_path: "premiere", category: "media" },
  ];
  for (const wa of windowsApps) {
    if (!entries.some((e) => e.name === wa.name)) entries.push(wa);
  }

  appIndex = new Map();
  for (const e of entries) {
    if (!appIndex.has(e.name)) appIndex.set(e.name, e);
  }
  loaded = true;

  try {
    fs.mkdirSync(path.dirname(INDEX_PATH), { recursive: true });
    fs.writeFileSync(INDEX_PATH, JSON.stringify([...appIndex.values()], null, 2), "utf-8");
  } catch {}

  console.log(`[APP INDEX] Indexed ${appIndex.size} applications.`);
}

export function searchApp(query: string): AppEntry | null {
  if (!loaded) return null;
  const q = query.toLowerCase().trim();
  const exact = appIndex.get(q);
  if (exact) return exact;
  for (const [name, entry] of appIndex) {
    if (name.includes(q) || entry.display_name.toLowerCase().includes(q)) return entry;
  }
  return null;
}

export function getAppIndex(): AppEntry[] {
  return [...appIndex.values()];
}

export function isIndexed(): boolean {
  return loaded;
}