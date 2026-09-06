import { getTool } from "./toolRegistry";

export async function quickRoute(command: string): Promise<{ routed: boolean; reply?: string }> {
  const lower = command.toLowerCase();

  // Time request
  if (/\b(what\s+time|current\s+time|time\s+now)\b/.test(lower)) {
    const tool = getTool("shell_exec");
    if (tool) {
      const result = await tool.execute({ command: "powershell -Command \"Get-Date -Format 'yyyy-MM-dd HH:mm:ss'\"" });
      return { routed: true, reply: `The current time is ${result.data?.trim() || result.message}, sir.` };
    }
  }

  // Lock
  if (/\b(lock|secure)\s+(system|computer|pc|machine|workstation)\b/.test(lower) || lower === "lock") {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "lock" }); return { routed: true, reply: r.message }; }
  }

  // Shutdown
  if (/\b(?:shut\s*down|shutdown)\b/.test(lower) && !lower.includes("cancel")) {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "shutdown" }); return { routed: true, reply: r.message }; }
  }

  // Sleep
  if (/\b(?:sleep|hibernate|suspend)\b/.test(lower) && !lower.includes("cancel")) {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "sleep" }); return { routed: true, reply: r.message }; }
  }

  // Switch User
  if (/\b(?:switch\s*user|log\s*off|sign\s*out)\b/.test(lower)) {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "switch_user" }); return { routed: true, reply: r.message }; }
  }

  // Restart
  if (/\b(?:restart|reboot)\b/.test(lower) && !lower.includes("cancel") && !lower.includes("app")) {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "restart" }); return { routed: true, reply: r.message }; }
  }

  // Mute / volume
  if (/\b(mute|unmute)\b/.test(lower)) {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "mute" }); return { routed: true, reply: r.message }; }
  }
  if (/\bvolume\s*up\b/.test(lower)) {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "volume_up" }); return { routed: true, reply: r.message }; }
  }
  if (/\bvolume\s*down\b/.test(lower)) {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "volume_down" }); return { routed: true, reply: r.message }; }
  }

  // Minimize all
  if (/\b(minim[i|i]se\s*all|show\s*desktop)\b/.test(lower)) {
    const tool = getTool("system_control");
    if (tool) { const r = await tool.execute({ action: "minimize_all" }); return { routed: true, reply: r.message }; }
  }

  // Open app: "open X" or "launch X" fast path
  const openMatch = lower.match(/^(?:open|launch|start|run)\s+(.+)$/);
  if (openMatch) {
    const app = openMatch[1].trim().replace(/"/g, "").replace(/\.$/, "");
    const tool = getTool("app_launch");
    if (tool) { const r = await tool.execute({ app_name: app }); return { routed: true, reply: r.message }; }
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