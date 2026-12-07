import React, { useState, useEffect, useCallback, useRef } from "react";
import { Mic, MicOff, VolumeX, Volume2, Sliders, Minus, Monitor, Globe, FileCode, Terminal, Trash2, ShieldAlert, Shield, Cpu, HardDrive, Network } from "lucide-react";
import { MinimalReactor } from "./components/MinimalReactor";
import { FloatingReactor } from "./components/FloatingReactor";
import { useVoiceControl } from "./hooks/useVoiceControl";
import type { UserMemory } from "./types";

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
  const [systemStats, setSystemStats] = useState<{ cpu: number; ram: number } | null>(null);
  const [config, setConfig] = useState({ keyConfigured: false, NVIDIA_API_KEY: "", NVIDIA_MODEL: "" });
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const pendingApp = useRef<string | null>(null);
  const [commandInput, setCommandInput] = useState("");
  const [audioVolume, setAudioVolume] = useState(0);
  const [isUiMinimized, setIsUiMinimized] = useState(false);
  const [briefing, setBriefing] = useState<{ message: string; latest?: string[] } | null>(null);
  const [captionText, setCaptionText] = useState("");
  const [contacts, setContacts] = useState<Record<string, {phone:string;email:string;telegram:string}>>({});
  const [newContact, setNewContact] = useState({ name: "", phone: "", email: "", telegram: "" });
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

  const executeJarvisActions = useCallback((actions: {type: string; _result?: string; _success?: boolean}[]) => {
    for (const action of actions) {
      const label = action._success === true ? "DONE" : action._success === false ? "ERROR" : "INFO";
      addLog("[" + label + "] " + action.type + (action._result ? " - " + action._result : ""));
    }
  }, [addLog]);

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
    
    try {
      const response = await fetch("/api/jarvis/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: actualCmd, pendingApp: pendingApp.current, is_goal: isGoal, memory })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.reply || data.error || "Command failed.");
      pendingApp.current = data.pendingApp || null;
      addLog("[JARVIS] " + data.reply);
      setCaptionText(data.reply);
      if (data.actions?.length) executeJarvisActions(data.actions);
      speakReplyRef.current(data.reply);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Command status unknown.";
      addLog("[ERROR] " + message);
      setCaptionText(message);
      speakReplyRef.current(message);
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
    onSessionEnd: () => { pendingApp.current = null; }, onCommand: handleCommand, addLog, onVolumeChange: setAudioVolume, onAlert: handleAlert, onStreamEvent: handleStreamEvent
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

    }
  }, [jarvisState]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/mail/briefing", { signal: controller.signal })
      .then(response => response.json())
      .then(data => { if (!controller.signal.aborted) setBriefing(data); })
      .catch(() => { if (!controller.signal.aborted) setBriefing({ message: "Inbox check unavailable." }); });
    return () => controller.abort();
  }, []);

  // Load config + system stats
  useEffect(() => { fetch("/api/config").then(r => r.json()).then(setConfig).catch(() => {}); }, []);
  useEffect(() => {
    const int = setInterval(async () => {
      try {
        const r = await fetch("/api/system/stats");
        const d = await r.json();
        setSystemStats({ cpu: d.cpu, ram: d.ram });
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
      const r = await fetch("/api/config/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: config.NVIDIA_API_KEY?.trim() || undefined, model: config.NVIDIA_MODEL }) });
      const d = await r.json();
      if (d.success) { setConfig(p => ({ ...p, NVIDIA_API_KEY: "", keyConfigured: d.keyConfigured })); setIsConfigOpen(false); }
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

  useEffect(() => { loadContacts(); }, [loadContacts]);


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
      <header className="absolute top-0 left-0 right-0 h-14 flex items-center justify-between px-6 z-50 opacity-80 hover:opacity-100 transition-opacity duration-300">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-white tracking-[0.3em] uppercase font-bold">
              {jarvisState === "idle" && "READY"}
              {jarvisState !== "idle" && jarvisState.toUpperCase()}
              {systemStats && <span className="ml-3 text-slate-400">CPU {systemStats.cpu}% / RAM {systemStats.ram}%</span>}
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

      {briefing && <aside aria-label="Startup inbox update" className="absolute top-16 right-4 z-40 max-w-xs rounded border border-white/15 bg-black/90 p-3 text-xs text-slate-300">
        <button aria-label="Dismiss inbox update" onClick={() => setBriefing(null)} className="float-right ml-3">?</button>
        <strong>Inbox update</strong>
        <p>{briefing.message}</p>
        {briefing.latest?.map((heading, index) => <p key={index} className="mt-1 break-words">{heading}</p>)}
      </aside>}
      {/* CENTER: Minimalist Reactor and Captions */}
      <main className="flex-1 flex flex-col items-center justify-center relative gap-8">
        <MinimalReactor status={jarvisState} audioVolume={audioVolume} onClick={handleArcReactorClick} />
        {/* Live Captions */}
        <div className={`transition-opacity duration-500 ease-in-out max-w-2xl text-center ${captionText ? "opacity-100" : "opacity-0"}`}>
          <p aria-live="polite" className="text-white/80 font-mono text-sm tracking-wide leading-relaxed drop-shadow-[0_0_10px_rgba(255,255,255,0.3)]">
            {captionText}
          </p>
        </div>
      </main>

      {/* ─── BOTTOM COMMAND BAR ──────────────────────────────────────────── */}
      {/* Keeping this minimal and hidden until hover or focus so they can still type if needed */}
      <div className="absolute bottom-0 left-0 right-0 h-14 bg-transparent flex items-center px-6 gap-3 z-[40] opacity-80 hover:opacity-100 transition-opacity duration-300">
        <div className="flex-1 flex items-center gap-2">
          <div className={`w-1.5 h-1.5 rounded-full ${isLoading ? "bg-white animate-pulse" : voiceActive ? "bg-white" : "bg-white/30"}`} />
          <input
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label="Jarvis command" placeholder="Type a command and press Enter"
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
                <input type="password" value={config.NVIDIA_API_KEY || ""} onChange={(e) => setConfig(p => ({ ...p, NVIDIA_API_KEY: e.target.value }))} placeholder={config.keyConfigured ? "Key saved. Enter a replacement to change it." : "nvapi-..."} className="w-full bg-black border border-white/20 rounded-md text-white text-xs p-2 focus:outline-none focus:border-white" />
              </div>
              <div>
                <label className="text-[8px] text-white/50 uppercase tracking-wider block mb-1">INFERENCE MODEL</label>
                <input aria-label="Inference model" value={config.NVIDIA_MODEL || ""} onChange={e => setConfig(p => ({ ...p, NVIDIA_MODEL: e.target.value }))} className="w-full bg-black border border-white/20 rounded-md text-white text-xs p-2" />
              </div>
              <button onClick={handleSaveConfig} className="w-full py-2.5 bg-white border border-transparent text-black rounded-md text-[10px] font-bold tracking-wider hover:bg-white/80 transition-all cursor-pointer">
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

            </div>
          </div>
        </div>
      )}

    </div>
  );
}
