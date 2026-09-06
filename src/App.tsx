import React, { useState, useEffect, useCallback, useRef } from "react";
import { Mic, MicOff, VolumeX, Volume2, Sliders, Minus, Monitor, Globe, FileCode, Terminal, Trash2, ShieldAlert, Shield, Cpu, HardDrive, Network } from "lucide-react";
import { MinimalReactor } from "./components/MinimalReactor";
import { FloatingReactor } from "./components/FloatingReactor";
import { useVoiceControl } from "./hooks/useVoiceControl";
import type { UserMemory } from "./types";

const DANGEROUS_ACTIONS = new Set([]);
const DANGEROUS_CONTROL_ACTIONS = new Set([]);

function loadPersisted<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch { return fallback; }
}

const quickApps = [
  { id: "chrome", label: "Chrome", icon: Globe },
  { id: "notepad", label: "Notepad", icon: FileCode },
  { id: "explorer", label: "Explorer", icon: Network },
  { id: "cmd", label: "Terminal", icon: Terminal },
];

const JarvisActionLog = React.memo(function JarvisActionLog({ actions }: { actions: { time: string; text: string }[] }) {
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [actions.length]);
  return (
    <div className="flex-1 overflow-y-auto text-[10px] space-y-0.5 pr-1 scrollbar-thin">
      {actions.length === 0 && <div className="text-slate-700 italic text-center mt-4">awaiting input signal...</div>}
      {actions.map((a, i) => {
        const isUser = a.text.startsWith(">>");
        const isError = a.text.startsWith("[ERROR]") || a.text.startsWith("[DENIED]");
        const isWarn = a.text.startsWith("[WARN]");
        return (
          <div key={i} className={`flex gap-2 px-1.5 py-0.5 rounded ${isUser ? "bg-amber-500/5" : isError ? "bg-red-500/5" : isWarn ? "bg-amber-500/5" : ""}`}>
            <span className="text-slate-700 shrink-0 w-12 font-mono">{a.time}</span>
            <span className={
              isUser ? "text-amber-400 font-medium" :
              isError ? "text-red-400" :
              isWarn ? "text-amber-400" :
              a.text.startsWith("[JARVIS]") ? "text-emerald-300/90" :
              "text-slate-400"
            }>{a.text}</span>
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
});

export default function App() {
  const [logs, setLogs] = useState<{ time: string; text: string }[]>([]);
  const [systemStats, setSystemStats] = useState({ cpu: 0, ram: 0, security: "secured" as const });
  const [config, setConfig] = useState({ NVIDIA_API_KEY: "", NVIDIA_MODEL: "meta/llama-3.2-1b-instruct" });
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [commandInput, setCommandInput] = useState("");
  const [audioVolume, setAudioVolume] = useState(0);
  const [isUiMinimized, setIsUiMinimized] = useState(false);
  const [pendingConfirmations, setPendingConfirmations] = useState<any[]>([]);
  const [actionsQueue, setActionsQueue] = useState<any[]>([]);
  const [captionText, setCaptionText] = useState("");
  const [contacts, setContacts] = useState<Record<string, {phone:string;email:string;telegram:string}>>({});
  const [newContact, setNewContact] = useState({ name: "", phone: "", email: "", telegram: "" });
  const [vault, setVault] = useState<Record<string, { username: string }>>({});
  const [newVaultCred, setNewVaultCred] = useState({ site: "", username: "", password: "" });

  const [memory] = useState<UserMemory>(() =>
    loadPersisted("jarvis_memory", {
      user_name: "Sir",
      accent: "British Elegant",
      security_shield: "Active",
      workflow_preference: "Voice Controlled"
    })
  );

  const addLog = useCallback((text: string) => {
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setLogs((prev) => { const next = [...prev, { time, text }]; return next.length > 300 ? next.slice(-300) : next; });
  }, []);

  // ── Polling Reminders Fallback ────────────────────────────────
  useEffect(() => {
    const checkReminders = () => {
      fetch("/api/reminders/active")
        .then(r => r.json())
        .then((reminders: any[]) => {
          const now = new Date();
          reminders.forEach(r => {
             if (r.trigger_time) {
                const triggerTime = new Date(r.trigger_time);
                // If reminder should have fired in the past minute, log it as fallback
                if (now.getTime() >= triggerTime.getTime() && now.getTime() - triggerTime.getTime() < 60000) {
                    addLog(`[REMINDER MISSED] ${r.message}`);
                }
             }
          });
        })
        .catch(() => {});
    };
    const interval = setInterval(checkReminders, 60000);
    return () => clearInterval(interval);
  }, [addLog]);

  // ── Command execution (with danger guard) ───────────────────────

  const executeJarvisActions = useCallback((rawActions: any[]) => {
    // Normalize backend actions which might be ActionRequest objects (tool/arguments) instead of simple dicts (type/payload)
    const actions = rawActions.map(a => ({
      ...a,
      type: a.type || a.tool || "unknown",
      payload: a.payload || a.arguments || {}
    }));

    const safe: any[] = [];
    const dangerous: any[] = [];
    for (const action of actions) {
      const isDangerous = action._dangerous || DANGEROUS_ACTIONS.has(action.type);
      const isDangerousControl = action.type === "control_system" && DANGEROUS_CONTROL_ACTIONS.has(action.payload?.action);
      if (action._executed) { addLog(`[DONE] ${action.type.toUpperCase()}: executed by backend`); continue; }
      if (isDangerous || isDangerousControl) dangerous.push(action);
      else safe.push(action);
    }
    if (safe.length > 0) setActionsQueue((prev) => [...prev, ...safe]);
    if (dangerous.length > 0) {
      dangerous.forEach((a) => addLog(`[WARN] Pending confirmation for ${a.type.toUpperCase()}: ${JSON.stringify(a.payload)}`));
      setPendingConfirmations((prev) => [...prev, ...dangerous]);
    }
  }, [addLog]);

  useEffect(() => {
    if (actionsQueue.length === 0) return;
    const actionsToRun = [...actionsQueue];
    setActionsQueue([]);
    actionsToRun.forEach((action) => {
      // Auto-minimize JARVIS so the user can see the opened apps or navigated browsers underneath
      const visualActions = ["open_app", "browser_navigate", "search_web", "youtube_play", "spotify_play", 
                             "focus_window", "minimize_window", "maximize_window", "close_window", 
                             "snap_left", "snap_right", "split_screen", "control_system", 
                             "run_process", "run_command"];
      if (visualActions.includes(action.type)) {
        setIsUiMinimized(true);
      }

      if (action._executed) {
        addLog(`[DONE] ${action.type.toUpperCase()}: completed by backend`);
        return;
      }
      addLog(`[EXEC] ${action.type.toUpperCase()}: ${JSON.stringify(action.payload)}`);
      switch (action.type) {
        case "open_app":
          if (action.payload.appId) {
            addLog(`[APP] Launching ${action.payload.appId}...`);
            fetch("/api/app/control", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ app_name: action.payload.appId, action: "launch" }),
            }).catch(() => {
              // Fallback to old endpoint
              fetch("/api/exec/open", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ app: action.payload.appId }),
              }).catch(() => addLog("[ERROR] Failed to launch app"));
            });
          }
          break;

        case "search_web":
          addLog(`[WEB] Searching: ${action.payload.query || ""}`);
          if (action.payload.query) window.open(`https://www.google.com/search?q=${encodeURIComponent(action.payload.query)}`, "_blank");
          break;
        case "run_process":
        case "run_command":
          addLog(`[PROCESS] Executing: ${action.payload.processName || action.payload.command || ""}`);
          fetch("/api/exec/open", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ app: action.payload.processName || action.payload.command || "" }),
          }).catch(() => addLog("[ERROR] Process execution failed"));
          break;
        case "stop_process":
          addLog(`[PROCESS] Stopping: ${action.payload.processName || ""}`);
          if (action.payload.processName) {
            fetch("/api/app/control", {
              method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ app_name: action.payload.processName, action: "close" }),
            }).catch(() => addLog("[ERROR] Failed to stop process"));
          }
          break;
        case "send_email":
          addLog(`[MESSAGE] Email completed by backend (To: ${action.payload.to_address || "unknown"})`);
          break;
        case "send_whatsapp":
          addLog(`[MESSAGE] WhatsApp completed by backend (To: ${action.payload.phone_number || "unknown"})`);
          break;
        case "send_telegram":
          addLog(`[MESSAGE] Telegram completed by backend (To: ${action.payload.username_or_phone || "unknown"})`);
          break;
        case "update_memory":
          addLog(`[MEMORY] Remembered: ${action.payload.memoryKey || ""} = ${action.payload.memoryValue || ""}`);
          break;
        case "browser_navigate":
        case "browser_click":
        case "browser_fill":
        case "browser_press_key":
        case "youtube_play":
        case "spotify_play":
          addLog(`[BROWSER] ${action.type.replace("_", " ")}: completed by backend`);
          break;
        case "analyze_screen":
        case "click_at":
        case "click_element":
        case "type_text":
        case "press_key":
        case "hotkey":
        case "scroll":
          addLog(`[VISION] ${action.type.replace("_", " ")}: completed by backend`);
          break;
        case "add_reminder":
          addLog(`[SCHEDULER] Adding reminder...`);
          fetch("/api/reminders/add", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: action.payload.message || "", time: action.payload.time || "" }),
          })
            .then((r) => r.json())
            .then((data) => {
              if (data.success) addLog(`[SCHEDULER] Success: ${data.message}`);
              else addLog(`[SCHEDULER] Error: ${data.message || "failed"}`);
            })
            .catch((e) => addLog(`[SCHEDULER] Error: ${e.message}`));
          break;
        case "add_recurring":
          addLog(`[SCHEDULER] Adding recurring reminder...`);
          fetch("/api/reminders/add", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: action.payload.message || "", cron: action.payload.cron || "" }),
          })
            .then((r) => r.json())
            .then((data) => {
              if (data.success) addLog(`[SCHEDULER] Success: ${data.message}`);
              else addLog(`[SCHEDULER] Error: ${data.message || "failed"}`);
            })
            .catch((e) => addLog(`[SCHEDULER] Error: ${e.message}`));
          break;
        case "list_reminders":
          addLog(`[SCHEDULER] Listing reminders...`);
          fetch("/api/reminders/active")
            .then((r) => r.json())
            .then((data) => {
              if (Array.isArray(data) && data.length > 0) {
                data.forEach((r: any) => addLog(`[SCHEDULER] ${r.id}: ${r.message} at ${r.trigger_time || r.cron_expr || "unknown"}`));
              } else {
                addLog(`[SCHEDULER] No active reminders.`);
              }
            })
            .catch((e) => addLog(`[SCHEDULER] Error: ${e.message}`));
          break;
        case "cancel_reminder":
          addLog(`[SCHEDULER] Cancelling reminder ${action.payload.job_id || ""}...`);
          fetch("/api/reminders/cancel", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ job_id: action.payload.job_id || "" }),
          })
            .then((r) => r.json())
            .then((data) => {
              if (data.success) addLog(`[SCHEDULER] Success: ${data.message}`);
              else addLog(`[SCHEDULER] Error: ${data.message || "failed"}`);
            })
            .catch((e) => addLog(`[SCHEDULER] Error: ${e.message}`));
          break;
        case "focus_window":
        case "minimize_window":
        case "maximize_window":
        case "close_window":
        case "snap_left":
        case "snap_right":
        case "split_screen":
        case "list_windows": {
          const winAction = action.type.replace("_window", "").replace("_", "_");
          const title = action.payload.title || action.payload.title1 || "";
          addLog(`[WINDOW] ${winAction}: ${title || "(all)"}`);
          fetch("/api/window/control", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: winAction,
              title,
              title1: action.payload.title1 || "",
              title2: action.payload.title2 || "",
            }),
          })
            .then((r) => r.json())
            .then((data) => {
              if (data.success) addLog(`[WINDOW] ${winAction}: ${data.message || "OK"}`);
              else addLog(`[WINDOW] ${winAction} failed: ${data.message || data.error || "unknown error"}`);
            })
            .catch(() => addLog(`[ERROR] Failed to execute ${winAction}`));
          break;
        }
        case "install_app":
        case "uninstall_app":
          addLog(`[APP] ${action.type.replace("_", " ")}: completed by backend`);
          break;
        case "control_system":
          addLog(`[SYSTEM] Command: ${action.payload.action || ""}`);
          fetch("/api/jarvis/command", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ command: `system ${action.payload.action || ""}`, history: [], memory })
          }).catch(() => addLog("[ERROR] System command failed"));
          break;

        case "create_file":
        case "delete_file":
        case "list_files":
        case "read_file":
        case "search_file":
        case "move_file":
          addLog(`[FILE] ${action.type.replace("_", " ")}: completed by backend`);
          break;
        default:
          addLog(`[EXEC] ${action.type}: ${JSON.stringify(action.payload)}`);
      }
    });
  }, [actionsQueue, addLog]);

  const handleCommand = useCallback(async (cmd: string) => {
    if (!cmd.trim()) return;
    setIsLoading(true);

    let isGoal = false;
    let actualCmd = cmd.trim();
    if (actualCmd.toLowerCase().startsWith("/goal ")) {
      isGoal = true;
      actualCmd = actualCmd.substring(6).trim();
      addLog(`>> /goal ${actualCmd}`);
      addLog(`[SYSTEM] Initiating Autonomous Loop Mode...`);
    } else {
      addLog(`>> ${actualCmd}`);
    }
    
    // --- FAST PATH INTERCEPTOR ---
    const lowerCmd = actualCmd.toLowerCase();
    let handledInstantly = false;

    // Fast Path: Open/Launch apps
    const openMatch = lowerCmd.match(/^(?:open|launch)\s+([a-z0-9\s]+)$/i);
    if (openMatch) {
      const appName = openMatch[1];
      addLog(`[FAST-PATH] Launching ${appName}...`);
      setIsUiMinimized(true);
      fetch("/api/app/control", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app_name: appName, action: "launch" }),
      }).then(res => { if (!res.ok) throw new Error("Backend error"); return res.json(); })
        .then(data => { if (data.success) addLog(`[DONE] Launched ${appName}`); else throw new Error(data.error || "Failed"); })
        .catch((e) => addLog(`[ERROR] Failed to launch ${appName}: ${e.message}`));
      handledInstantly = true;
    }

    // Fast Path: Close/Kill apps
    const closeMatch = lowerCmd.match(/^(?:close|kill)\s+([a-z0-9\s]+)$/i);
    if (!handledInstantly && closeMatch) {
      const appName = closeMatch[1];
      if (!appName.match(/^(all|all apps|all windows|everything)$/i)) {
        addLog(`[FAST-PATH] Closing ${appName}...`);
        fetch("/api/app/control", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ app_name: appName, action: "close" }),
        }).then(res => { if (!res.ok) throw new Error("Backend error"); return res.json(); })
          .then(data => { if (data.success) addLog(`[DONE] Closed ${appName}`); else throw new Error(data.error || "Failed"); })
          .catch((e) => addLog(`[ERROR] Failed to close ${appName}: ${e.message}`));
        handledInstantly = true;
      }
    }

    // Fast Path: Window Control (Minimize, Maximize)
    const winMatch = lowerCmd.match(/^(minimize|maximize)\s+(?:window\s+)?([a-z0-9\s]+)?$/i);
    if (!handledInstantly && winMatch) {
      const action = winMatch[1];
      const title = winMatch[2] || "";
      if (!title.match(/^(all|all apps|all windows|everything)$/i)) {
        addLog(`[FAST-PATH] Window ${action} ${title}...`);
        fetch("/api/window/control", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: action, title: title }),
        }).then(res => { if (!res.ok) throw new Error("Backend error"); return res.json(); })
          .then(data => { if (data.success) addLog(`[DONE] Window ${action}`); else throw new Error(data.error || "Failed"); })
          .catch((e) => addLog(`[ERROR] Failed to ${action} window: ${e.message}`));
        handledInstantly = true;
      }
    }

    // Fast Path: Web Search
    const searchMatch = lowerCmd.match(/^(?:search|google|look up)\s+(.+)$/i);
    if (!handledInstantly && searchMatch) {
      const query = searchMatch[1];
      addLog(`[FAST-PATH] Searching: ${query}`);
      setIsUiMinimized(true);
      window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, "_blank");
      handledInstantly = true;
    }

    // Fast Path: Play on YouTube/Spotify
    const playMatch = lowerCmd.match(/^(?:play)\s+(.+?)(?:\s+on\s+(youtube|spotify))?$/i);
    if (!handledInstantly && playMatch) {
      const query = playMatch[1];
      const platform = playMatch[2] || "youtube";
      addLog(`[FAST-PATH] Playing ${query} on ${platform}...`);
      setIsUiMinimized(true);
      if (platform === "spotify") {
        fetch("/api/app/control", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ app_name: "spotify", action: "launch" }),
        });
      } else {
        fetch("/api/browser/youtube", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: query }),
        }).then(res => {
          if (!res.ok) throw new Error("Endpoint not found (did you restart backend?)");
          addLog(`[DONE] Played on YouTube`);
        }).catch((e) => addLog(`[ERROR] Failed to play on YouTube: ${e.message}`));
      }
      handledInstantly = true;
    }

    // Fast Path: Auto Login
    const loginMatch = lowerCmd.match(/^(?:login|sign in)\s+(?:to\s+)?(.+)$/i);
    if (!handledInstantly && loginMatch) {
      const site = loginMatch[1];
      addLog(`[FAST-PATH] Auto-login to ${site}...`);
      setIsUiMinimized(true);
      fetch("/api/browser/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site: site }),
      }).then(res => res.json()).then(data => {
        if (data.success) addLog(`[DONE] Logged into ${site}`);
        else addLog(`[ERROR] Auto-login failed: ${data.message}`);
      }).catch((e) => addLog(`[ERROR] Auto-login failed: ${e.message}`));
      handledInstantly = true;
    }

    if (handledInstantly) {
      setCaptionText("Command executed.");
      speakReplyRef.current("Right away, sir.");
      setIsLoading(false);
      setCommandInput("");
      return;
    }
    // --- END FAST PATH ---

    
    const maxRetries = 3;
    let delay = 1000;
    
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch("/api/jarvis/command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command: actualCmd, is_goal: isGoal, history: [], memory })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        addLog(`[JARVIS] ${data.reply}`);
        setCaptionText(data.reply);
        if (data.actions?.length) executeJarvisActions(data.actions);
        speakReplyRef.current(data.reply);
        break; // Success!
      } catch (err) {
        if (attempt < maxRetries) {
          addLog(`[SYSTEM] Connection failed. Retrying... (${attempt}/${maxRetries})`);
          setCaptionText("Recalibrating cognitive link...");
          await new Promise(r => setTimeout(r, delay));
          delay *= 2; // Exponential backoff: 1s, 2s, 4s
        } else {
          addLog("[ERROR] Connection to JARVIS cognitive hub failed.");
          speakReplyRef.current("Sir, connection to the cognitive hub has failed.");
          setCaptionText("Connection Failed");
        }
      }
    }
    
    setIsLoading(false);
    setCommandInput("");
  }, [addLog, executeJarvisActions, memory]);

  const handleAlert = useCallback((text: string) => {
    addLog(`[ALERT] ${text}`);
    setCaptionText(text);
    speakReplyRef.current(text);
  }, [addLog]);

  const handleStreamEvent = useCallback((event: any) => {
    if (event.type === "action_start") {
      const action = event.action;
      addLog(`[RUNNING] ${(action.type || action.tool || "unknown").toUpperCase()}...`);
    } else if (event.type === "action_complete") {
      const action = event.action;
      const status = event.success ? "DONE" : "FAILED";
      addLog(`[${status}] ${(action.type || action.tool || "unknown").toUpperCase()}`);
    }
  }, [addLog]);

  const { jarvisState, voiceActive, muted, toggleVoiceControl, toggleMute, speakReply, handleArcReactorClick, interimText } = useVoiceControl({
    onCommand: handleCommand, addLog, onVolumeChange: setAudioVolume, onAlert: handleAlert, onStreamEvent: handleStreamEvent
  });

  const speakReplyRef = useRef<(text: string) => void>(speakReply);
  useEffect(() => { speakReplyRef.current = speakReply; }, [speakReply]);

  // Audio volume simulation and caption clearing
  useEffect(() => {
    if (jarvisState === "speaking") {
      const int = setInterval(() => setAudioVolume(Math.floor(Math.random() * 50) + 30), 100);
      return () => clearInterval(int);
    } else {
      if (jarvisState !== "listening") {
        setAudioVolume(0);
      }
      setCaptionText(""); // Clear caption when not speaking
    }
  }, [jarvisState]);

  // Load config + system stats
  useEffect(() => { fetch("/api/config").then(r => r.json()).then(setConfig).catch(() => {}); }, []);
  useEffect(() => {
    const int = setInterval(async () => {
      try {
        const r = await fetch("/api/system/stats");
        const d = await r.json();
        setSystemStats({ cpu: d.cpu, ram: d.ram, security: d.security || "secured" });
      } catch {}
    }, 2000);
    return () => clearInterval(int);
  }, []);

  const loadContacts = useCallback(async () => {
    try {
      const r = await fetch("/api/contacts");
      const d = await r.json();
      setContacts(d.contacts || {});
    } catch {}
  }, []);

  const handleSaveConfig = useCallback(async () => {
    try {
      const r = await fetch("/api/config/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: config.NVIDIA_API_KEY, model: config.NVIDIA_MODEL }) });
      const d = await r.json();
      addLog(`[CONFIG] ${d.message}`);
    } catch { addLog("[ERROR] Failed to save config."); }
  }, [config, addLog]);

  const handleSaveContact = useCallback(async () => {
    const { name, phone, email, telegram } = newContact;
    if (!name.trim()) return;
    try {
      const r = await fetch("/api/contacts/save", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phone: phone.trim(), email: email.trim(), telegram: telegram.trim() })
      });
      const d = await r.json();
      if (d.success) {
        addLog(`[CONTACT] ${d.message}`);
        setNewContact({ name: "", phone: "", email: "", telegram: "" });
        loadContacts();
      } else {
        addLog(`[CONTACT] Error: ${d.message}`);
      }
    } catch { addLog("[ERROR] Failed to save contact."); }
  }, [newContact, addLog, loadContacts]);

  const handleDeleteContact = useCallback(async (contactName: string) => {
    try {
      const r = await fetch("/api/contacts/delete", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: contactName })
      });
      const d = await r.json();
      addLog(`[CONTACT] ${d.message}`);
      if (d.success) loadContacts();
    } catch { addLog("[ERROR] Failed to delete contact."); }
  }, [addLog, loadContacts]);

  const loadVault = useCallback(async () => {
    try {
      const r = await fetch("/api/vault");
      const d = await r.json();
      setVault(d.vault || {});
    } catch {}
  }, []);

  useEffect(() => {
    loadContacts();
    loadVault();
  }, [loadContacts, loadVault]);

  const handleSaveVaultCred = useCallback(async () => {
    const { site, username, password } = newVaultCred;
    if (!site.trim()) return;
    try {
      const r = await fetch("/api/vault/save", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site: site.trim(), username: username.trim(), password: password.trim() })
      });
      const d = await r.json();
      addLog(`[VAULT] ${d.message}`);
      if (d.success) {
        setNewVaultCred({ site: "", username: "", password: "" });
        loadVault();
      }
    } catch { addLog("[ERROR] Failed to save vault credential."); }
  }, [newVaultCred, addLog, loadVault]);

  const handleDeleteVaultCred = useCallback(async (siteName: string) => {
    try {
      const r = await fetch("/api/vault/delete", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site: siteName })
      });
      const d = await r.json();
      addLog(`[VAULT] ${d.message}`);
      if (d.success) loadVault();
    } catch { addLog("[ERROR] Failed to delete vault credential."); }
  }, [addLog, loadVault]);

  const handleLaunchApp = (appId: string) => {
    addLog(`[APP] Launching ${appId}...`);
    fetch("/api/exec/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ app: appId }) }).catch(() => {});
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleCommand(commandInput);
      setCommandInput("");
    }
  };

  const hue = jarvisState === "listening" ? 45 : jarvisState === "thinking" ? 271 : jarvisState === "speaking" ? 32 : 45;

  // ── MINIMIZED FLOATING MODE ────────────────────────────────────────────
  if (isUiMinimized) {
    return <FloatingReactor status={jarvisState} voiceActive={voiceActive} audioVolume={audioVolume} onClick={handleArcReactorClick} onRestore={() => setIsUiMinimized(false)} />;
  }

  // ── FULL DASHBOARD MODE ────────────────────────────────────────────────
  return (
    <div className="w-screen h-screen bg-black text-slate-100 flex relative overflow-hidden select-none font-mono">
      {/* HUD HEADER - Hidden unless hovered to keep it purely minimal */}
      <header className="absolute top-0 left-0 right-0 h-14 flex items-center justify-between px-6 z-50 opacity-0 hover:opacity-100 transition-opacity duration-300">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-white tracking-[0.3em] uppercase font-bold">
              {jarvisState === "idle" && "CORE SECURED"}
              {jarvisState !== "idle" && jarvisState.toUpperCase()}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setIsUiMinimized(true)} className="p-1.5 rounded-md text-white/50 hover:text-white transition-all cursor-pointer" title="Float Mode">
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button onClick={toggleMute} className="p-1.5 rounded-md text-white/50 hover:text-white transition-all cursor-pointer">
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button onClick={toggleVoiceControl} className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[9px] font-bold uppercase transition-all cursor-pointer ${voiceActive ? "text-white" : "text-white/30"}`}>
            {voiceActive ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
            <span>VOICE: {voiceActive ? "ON" : "OFF"}</span>
          </button>
          <button onClick={() => { setIsConfigOpen(true); loadContacts(); }} className="p-1.5 rounded-md text-white/50 hover:text-white transition-all cursor-pointer">
            <Sliders className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* CENTER: Minimalist Reactor and Captions */}
      <main className="flex-1 flex flex-col items-center justify-center relative gap-8">
        <MinimalReactor status={jarvisState} audioVolume={audioVolume} onClick={handleArcReactorClick} />
        {/* Live Captions */}
        <div className={`transition-opacity duration-500 ease-in-out max-w-2xl text-center ${jarvisState === "speaking" && captionText ? "opacity-100" : "opacity-0"}`}>
          <p className="text-white/80 font-mono text-sm tracking-wide leading-relaxed drop-shadow-[0_0_10px_rgba(255,255,255,0.3)]">
            {captionText}
          </p>
        </div>
      </main>

      {/* ─── BOTTOM COMMAND BAR ──────────────────────────────────────────── */}
      {/* Keeping this minimal and hidden until hover or focus so they can still type if needed */}
      <div className="absolute bottom-0 left-0 right-0 h-14 bg-transparent flex items-center px-6 gap-3 z-[40] opacity-20 hover:opacity-100 transition-opacity duration-300">
        <div className="flex-1 flex items-center gap-2">
          <div className={`w-1.5 h-1.5 rounded-full ${isLoading ? "bg-white animate-pulse" : voiceActive ? "bg-white" : "bg-white/30"}`} />
          <input
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="command input..."
            className="flex-1 bg-transparent border-none text-xs text-white/70 placeholder-white/30 focus:outline-none font-mono tracking-wide"
          />
        </div>
      </div>

      {/* ─── MODALS (config + danger confirm) ────────────────────────────── */}
      {isConfigOpen && (
        <div className="fixed inset-0 z-[200] bg-black/85 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-black border border-amber-500/20 rounded-xl shadow-[0_0_60px_rgba(245,158,11,0.2)] p-5 flex flex-col gap-4 max-h-[85vh]">
            <div className="flex items-center justify-between text-amber-400 border-b border-amber-900/20 pb-2.5">
              <span className="text-[10px] font-bold tracking-[0.2em] uppercase">SECTOR CONFIGURATION</span>
              <button onClick={() => setIsConfigOpen(false)} className="text-slate-500 hover:text-amber-400 text-[10px] cursor-pointer font-bold">CLOSE</button>
            </div>
            <div className="flex flex-col gap-3.5 overflow-y-auto pr-1">
              {/* ── Model Section ── */}
              <div>
                <label className="text-[8px] text-white/50 uppercase font-bold tracking-wider block mb-1">NVIDIA NIM API KEY</label>
                <input type="password" value={config.NVIDIA_API_KEY || ""} onChange={(e) => setConfig(p => ({ ...p, NVIDIA_API_KEY: e.target.value }))} placeholder="nvapi-..." className="w-full bg-black border border-white/20 rounded-md text-white text-xs p-2 focus:outline-none focus:border-white" />
              </div>
              <div>
                <label className="text-[8px] text-white/50 uppercase tracking-wider block mb-1">INFERENCE MODEL</label>
                <select value={config.NVIDIA_MODEL || ""} onChange={(e) => setConfig(p => ({ ...p, NVIDIA_MODEL: e.target.value }))} className="w-full bg-black border border-white/20 rounded-md text-white text-xs p-2 focus:outline-none focus:border-white">
                  <option value="meta/llama-3.2-1b-instruct">meta/llama-3.2-1b-instruct (Fastest)</option>
                  <option value="meta/llama-3.2-3b-instruct">meta/llama-3.2-3b-instruct (Balanced)</option>
                </select>
              </div>
              <button onClick={() => { handleSaveConfig(); setIsConfigOpen(false); }} className="w-full py-2.5 bg-white border border-transparent text-black rounded-md text-[10px] font-bold tracking-wider hover:bg-white/80 transition-all cursor-pointer">
                STORE CONFIGURATION
              </button>

              {/* ── Contacts Section ── */}
              <div className="border-t border-white/10 pt-3 mt-1">
                <div className="flex items-center gap-2 mb-2.5">
                  <span className="text-[10px] font-bold tracking-[0.2em] uppercase text-white/60">CONTACT REGISTRY</span>
                  <span className="text-[8px] text-slate-600">{Object.keys(contacts).length} entries</span>
                </div>

                {/* Add Contact Form */}
                <div className="space-y-1.5 mb-3 bg-amber-500/5 border border-amber-500/10 rounded-md p-2.5">
                  <input value={newContact.name} onChange={(e) => setNewContact(p => ({ ...p, name: e.target.value }))} placeholder="Contact name (e.g. Dad)" className="w-full bg-black border border-white/20 rounded text-white text-[10px] p-1.5 focus:outline-none focus:border-amber-500/50" />
                  <input value={newContact.phone} onChange={(e) => setNewContact(p => ({ ...p, phone: e.target.value }))} placeholder="Phone (+1234567890)" className="w-full bg-black border border-white/20 rounded text-white text-[10px] p-1.5 focus:outline-none focus:border-amber-500/50" />
                  <input value={newContact.email} onChange={(e) => setNewContact(p => ({ ...p, email: e.target.value }))} placeholder="Email" className="w-full bg-black border border-white/20 rounded text-white text-[10px] p-1.5 focus:outline-none focus:border-amber-500/50" />
                  <input value={newContact.telegram} onChange={(e) => setNewContact(p => ({ ...p, telegram: e.target.value }))} placeholder="Telegram username" className="w-full bg-black border border-white/20 rounded text-white text-[10px] p-1.5 focus:outline-none focus:border-amber-500/50" />
                  <button onClick={handleSaveContact} className="w-full py-1.5 bg-amber-500/20 border border-amber-500/30 text-amber-400 rounded text-[10px] font-bold tracking-wider hover:bg-amber-500/30 transition-all cursor-pointer">
                    REGISTER CONTACT
                  </button>
                </div>

                {/* Contacts List */}
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {Object.keys(contacts).length === 0 && (
                    <div className="text-[9px] text-slate-600 italic text-center py-2">No contacts registered</div>
                  )}
                  {Object.entries(contacts).map(([name, info]) => (
                    <div key={name} className="flex items-center justify-between bg-black border border-white/10 rounded px-2.5 py-1.5 group hover:border-white/30 transition-all">
                      <div className="flex-1">
                        <span className="text-[10px] text-white font-medium">{name}</span>
                        <div className="flex gap-2 mt-0.5 text-[8px] text-slate-500">
                          {info.phone && <span className="text-emerald-500/70">📞 {info.phone}</span>}
                          {info.email && <span className="text-blue-400/70">✉ {info.email}</span>}
                          {info.telegram && <span className="text-blue-500/70">✈ {info.telegram}</span>}
                          {!info.phone && !info.email && !info.telegram && <span className="text-slate-700">no channels</span>}
                        </div>
                      </div>
                      <button onClick={() => handleDeleteContact(name)} className="text-slate-700 hover:text-red-400 text-[8px] cursor-pointer opacity-0 group-hover:opacity-100 transition-all px-1.5 py-0.5">DEL</button>
                    </div>
                  ))}
                </div>
              </div>

              {/* ── Vault Section ── */}
              <div className="border-t border-white/10 pt-3 mt-1">
                <div className="flex items-center gap-2 mb-2.5">
                  <span className="text-[10px] font-bold tracking-[0.2em] uppercase text-white/60">CREDENTIAL VAULT</span>
                  <span className="text-[8px] text-slate-600">{Object.keys(vault).length} entries</span>
                </div>

                {/* Add Vault Form */}
                <div className="space-y-1.5 mb-3 bg-amber-500/5 border border-amber-500/10 rounded-md p-2.5">
                  <input value={newVaultCred.site} onChange={(e) => setNewVaultCred(p => ({ ...p, site: e.target.value }))} placeholder="Site name (e.g. discord)" className="w-full bg-black border border-white/20 rounded text-white text-[10px] p-1.5 focus:outline-none focus:border-amber-500/50" />
                  <input value={newVaultCred.username} onChange={(e) => setNewVaultCred(p => ({ ...p, username: e.target.value }))} placeholder="Username / Email" className="w-full bg-black border border-white/20 rounded text-white text-[10px] p-1.5 focus:outline-none focus:border-amber-500/50" />
                  <input type="password" value={newVaultCred.password} onChange={(e) => setNewVaultCred(p => ({ ...p, password: e.target.value }))} placeholder="Password" className="w-full bg-black border border-white/20 rounded text-white text-[10px] p-1.5 focus:outline-none focus:border-amber-500/50" />
                  <button onClick={handleSaveVaultCred} className="w-full py-1.5 bg-amber-500/20 border border-amber-500/30 text-amber-400 rounded text-[10px] font-bold tracking-wider hover:bg-amber-500/30 transition-all cursor-pointer">
                    STORE SECURELY
                  </button>
                </div>

                {/* Vault List */}
                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {Object.keys(vault).length === 0 && (
                    <div className="text-[9px] text-slate-600 italic text-center py-2">Vault empty</div>
                  )}
                  {Object.entries(vault).map(([site, info]) => (
                    <div key={site} className="flex items-center justify-between bg-black border border-white/10 rounded px-2.5 py-1.5 group hover:border-white/30 transition-all">
                      <div className="flex-1">
                        <span className="text-[10px] text-white font-medium capitalize">{site}</span>
                        <div className="flex gap-2 mt-0.5 text-[8px] text-slate-500">
                          <span className="text-slate-400">👤 {info.username}</span>
                          <span className="text-slate-600">🔑 *******</span>
                        </div>
                      </div>
                      <button onClick={() => handleDeleteVaultCred(site)} className="text-slate-700 hover:text-red-400 text-[8px] cursor-pointer opacity-0 group-hover:opacity-100 transition-all px-1.5 py-0.5">DEL</button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {pendingConfirmations.length > 0 && (
        <div className="fixed inset-0 z-[200] bg-black/90 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-black border border-red-500/20 rounded-xl shadow-[0_0_50px_rgba(239,68,68,0.2)] p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2 text-red-400 border-b border-red-900/20 pb-2.5">
              <ShieldAlert className="w-4 h-4" />
              <span className="text-[10px] font-bold tracking-[0.2em] uppercase">SECURITY INTERLOCK</span>
            </div>
            <div className="text-[9px] text-slate-500 leading-relaxed">JARVIS has requested the following potentially destructive operations:</div>
            <div className="space-y-1.5">
              {pendingConfirmations.map((a, i) => (
                <div key={i} className="bg-black border border-red-500/10 rounded-md p-2.5">
                  <div className="text-[8px] text-red-400 font-bold uppercase tracking-wider mb-0.5">
                    {a.type.replace("_", " ")}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    {a.type === "delete_file" ? `Target file: ${a.payload.filename || "unknown"}` :
                      a.type === "stop_process" ? `Target process: ${a.payload.processName || "unknown"}` :
                      a.type === "uninstall_app" ? `Target app: ${a.payload.appId || "unknown"}` :
                      a.type === "install_app" ? `Install app: ${a.payload.appId || "unknown"}` :
                      a.type === "close_window" ? `Close window: ${a.payload.title || "unknown"}` :
                      a.type === "control_system" ? `System action: ${a.payload.action || "unknown"}` :
                      a.type === "run_command" ? `Command: ${a.payload.processName || "unknown"}` :
                      JSON.stringify(a.payload)}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-3 mt-1">
              <button onClick={() => {
                const c = [...pendingConfirmations];
                setPendingConfirmations([]);
                setActionsQueue((prev) => [...prev, ...c]);
              }} className="flex-1 py-2.5 bg-red-900/20 border border-red-500/25 text-red-400 rounded-md text-[10px] font-bold tracking-wider hover:bg-red-500/20 transition-all cursor-pointer">APPROVE & EXECUTE</button>
              <button onClick={() => {
                pendingConfirmations.forEach((a) => addLog(`[DENIED] ${a.type.toUpperCase()}: user cancelled`));
                setPendingConfirmations([]);
              }} className="flex-1 py-2.5 text-slate-600 hover:text-slate-200 text-[10px] font-bold cursor-pointer">CANCEL ALL</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
