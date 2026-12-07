import { backendFetch } from "../config";
import { getTool } from "./toolRegistry";

type Shortcut = { routed: boolean; reply?: string; pendingApp?: string };

async function openInBrowser(app: string, website?: string): Promise<Shortcut> {
  const response = await backendFetch("/api/app/control", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app_name: app, action: "browser", website })
  });
  const result = await response.json();
  return { routed: true, reply: result.message || "Browser launch failed.", pendingApp: result.pendingApp };
}

export async function quickRoute(command: string, pendingApp?: string): Promise<Shortcut> {
  const lower = command.toLowerCase();

  const phrase = command.trim().replace(/^(?:(?:can|could|would) you\s+)(?:please\s+)?/i, "").replace(/[.!?]+$/, "");
  if (/youtube/i.test(phrase) && /\b(latest|newest|most recent|lates)\b/i.test(phrase) && /\b(play|watch)\b/i.test(phrase)) {
    const response = await backendFetch("/api/media/latest", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: phrase }), signal: AbortSignal.timeout(200000)
    });
    return { routed: true, reply: (await response.json()).message };
  }
  const browser = phrase.match(/^(?:please\s+)?(?:open|launch|start)\s+(.+?)\s+(?:in|through|using|via|on)\s+(?:(?:the|my|a|your)\s+)?(?:web\s+)?browser(?:\s+(?:at|using)\s+(\S+))?$/i);
  if (browser) {
    const app = /^(?:it|that|this|the app)$/i.test(browser[1]) ? pendingApp : browser[1];
    if (!app) return { routed: true, reply: "Which app should I open in your browser?" };
    return openInBrowser(app, browser[2]);
  }
  if (pendingApp) {
    if (/^(?:yes(?:,? please)?|sure|please do|use (?:the |my )?browser)$/i.test(phrase)) return openInBrowser(pendingApp);
    if (/^(?:no(?: thanks)?|cancel|never mind|nevermind)$/i.test(phrase)) return { routed: true, reply: "Okay." };
    const address = phrase.replace(/^(?:use|open|at)\s+/i, "").replace(/\s+dot\s+/gi, ".");
    if (/^(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?:[/:?#]\S*)?$/i.test(address)) return openInBrowser(pendingApp, address);
  }

  if (/^(?:time|what time is it|current time|time now)[?.!]?$/i.test(command.trim())) {
    return { routed: true, reply: new Date().toLocaleTimeString() };
  }

  if (/^(?:date|today.s date|what is the date)[?.!]?$/i.test(command.trim())) {
    return { routed: true, reply: new Date().toLocaleDateString(undefined, { dateStyle: "long" }) };
  }
  if (/^(?:help|hello|hi)[?.!]?$/i.test(command.trim())) {
    return { routed: true, reply: "Try asking the time, opening an app, or searching the web. Configure a model in Settings for general requests." };
  }
  if (/^(?:check|read|summarize|show)(?: my| the)? (?:emails?|mails?|inbox)(?: updates?)?$/i.test(phrase)) {
    const response = await backendFetch("/api/mail/briefing", { signal: AbortSignal.timeout(45000) });
    const briefing = await response.json();
    return { routed: true, reply: [briefing.message || "Inbox check unavailable.", ...(briefing.latest || [])].join(" ") };
  }

  const video = phrase.match(/^(?:search|find)(?: on)? youtube for (.+)$/i)
    || phrase.match(/^(?:search(?: for)?|find) (.+?) on youtube$/i);
  if (video) {
    const result = await getTool("browser_youtube")!.execute({ query: video[1] });
    return { routed: true, reply: result.message };
  }
  const search = command.trim().match(/^(?:search|google|look up)\s+(.+)$/i);
  if (search) {
    const result = await getTool("open_url")!.execute({ url: "https://www.google.com/search?q=" + encodeURIComponent(search[1]) });
    return { routed: true, reply: result.message };
  }

  // Open app: "open X" or "launch X" fast path
  const openMatch = phrase.match(/^(?:please\s+)?(?:open|launch|start)\s+([\p{L}\p{N}][\p{L}\p{N} &+_.-]*)$/iu);
  if (openMatch && !/\band\s+(?:open|launch|search|play|send|create)\b/i.test(openMatch[1])) {
    const app = openMatch[1].trim().replace(/"/g, "").replace(/\.$/, "");
    const tool = getTool("app_launch");
    if (tool) { const r = await tool.execute({ app_name: app }); return { routed: true, reply: r.message, pendingApp: r.pendingApp }; }
  }

  // Close app: "close X" or "kill X"
  const closeMatch = lower.match(/^(?:close|kill)\s+(.+)$/);
  if (closeMatch) {
    const app = closeMatch[1].trim().replace(/"/g, "").replace(/\.$/, "");
    const tool = getTool("app_close");
    if (tool) { const r = await tool.execute({ app_name: app }); return { routed: true, reply: r.message }; }
  }

  // Open URL
  const urlMatch = lower.match(/^(?:open|go\s+to)\s+(https?:\/\/\S+)/);
  if (urlMatch) {
    const tool = getTool("open_url");
    if (tool) { const r = await tool.execute({ url: urlMatch[1] }); return { routed: true, reply: r.message }; }
  }

  return { routed: false };
}