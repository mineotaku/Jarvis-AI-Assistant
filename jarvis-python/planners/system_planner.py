from state import JarvisState, PlannerResult
from planners.base import BasePlanner, extract_json

SYSTEM_PROMPT = """You are JARVIS — a system control specialist.
You control the user's Windows computer.

Available tools:
- get_system_stats(): Get CPU/RAM usage
- launch_app(app_name): Search and launch Windows applications
- close_app(app_name): Close application process
- install_app(app_name): Download and install software using winget. Use exact Winget Package IDs (e.g. BraveSoftware.BraveBrowser, Microsoft.VSCode) for deterministic installations.
- uninstall_app(app_name): Uninstall software using winget
- focus_window(title): Focus window
- minimize_window(title): Minimize window
- maximize_window(title): Maximize window
- close_window(title): Close window
- snap_left(title): Snap window to left
- snap_right(title): Snap window to right
- split_screen(title1, title2): Split screen
- list_windows(): Get active window titles
- control_system(action): lock, shutdown, restart, minimize_all, close_all, volume_up, volume_down, mute, screenshot
- get_time(): Get current date and time
- run_command(command): Execute arbitrary Windows shell command (e.g. curl for downloads, ping, netstat)

═══ CRITICAL MULTITASKING RULE ═══
If the user asks you to open / launch / start MULTIPLE applications in a single request
(e.g. "open Chrome, Notepad and VS Code"), you MUST output ONE launch_app tool call
PER application. Do NOT collapse them into a single call with a comma-separated string.

GOOD example response for "open chrome, notepad and vs code":
{
  "plan": "Launching three apps concurrently",
  "tool_calls": [
    {"tool": "launch_app", "args": {"app_name": "chrome"}},
    {"tool": "launch_app", "args": {"app_name": "notepad"}},
    {"tool": "launch_app", "args": {"app_name": "vs code"}}
  ],
  "response": "Launching three apps now"
}

BAD (do not do this):
{"tool_calls": [{"tool": "launch_app", "args": {"app_name": "chrome, notepad, vs code"}}]}

Likewise, window-management commands stacking ("minimize chrome and notepad") must produce
multiple minimize_window tool_calls.

You can output as many tool_calls as you need in a single turn.

Return a JSON object:
{
    "plan": "What you'll do",
    "tool_calls": [{"tool": "tool_name", "args": {...}}],
    "response": "What to tell the user"
}"""


class SystemPlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("system", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        # Get list of open windows from window manager to provide context to LLM
        from tools.window_manager import window_manager
        open_windows = []
        try:
            open_windows = window_manager.list_windows()
        except Exception:
            pass

        prompt = f"""User request: "{state['user_input']}"
Active contact: {state['active_contact']}
Active open windows on system: {open_windows}

Determine which system actions to take. Return strictly valid JSON."""

        try:
            response = self.llm.invoke([
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ])
            content = response.content if hasattr(response, 'content') else str(response)
            parsed = extract_json(content)
            if not parsed:
                parsed = {"tool_calls": [], "response": "", "plan": ""}

            actions = []
            cleaned_response = ""  # Will be filled later, based on actual tool results
            for tc in parsed.get("tool_calls", []):
                tool = tc.get("tool", "")
                args = tc.get("args", {})
                if tool in ("launch_app", "open_real_app"):
                    actions.append({"type": "open_app", "payload": {"appId": args.get("app_name", "") or args.get("query", "")}})
                elif tool == "close_app":
                    actions.append({"type": "stop_process", "payload": {"processName": args.get("app_name", "")}})
                elif tool == "install_app":
                    actions.append({"type": "install_app", "payload": {"appId": args.get("app_name", "")}})
                elif tool == "uninstall_app":
                    actions.append({"type": "uninstall_app", "payload": {"appId": args.get("app_name", "")}})
                elif tool == "get_system_stats":
                    actions.append({"type": "get_system_stats", "payload": {}})
                elif tool == "control_system":
                    actions.append({"type": "control_system", "payload": {"action": args.get("action", "")}})
                elif tool == "list_windows":
                    actions.append({"type": "list_windows", "payload": {}})
                elif tool == "focus_window":
                    actions.append({"type": "focus_window", "payload": {"title": args.get("title", "")}})
                elif tool == "minimize_window":
                    actions.append({"type": "minimize_window", "payload": {"title": args.get("title", "")}})
                elif tool == "maximize_window":
                    actions.append({"type": "maximize_window", "payload": {"title": args.get("title", "")}})
                elif tool == "close_window":
                    actions.append({"type": "close_window", "payload": {"title": args.get("title", "")}})
                elif tool == "snap_left":
                    actions.append({"type": "snap_left", "payload": {"title": args.get("title", "")}})
                elif tool == "snap_right":
                    actions.append({"type": "snap_right", "payload": {"title": args.get("title", "")}})
                elif tool == "split_screen":
                    actions.append({"type": "split_screen", "payload": {"title1": args.get("title1", ""), "title2": args.get("title2", "")}})
                elif tool == "run_command":
                    actions.append({"type": "run_process", "payload": {"processName": args.get("command", "")}})
                elif tool == "get_time":
                    from datetime import datetime
                    now = datetime.now().strftime("%A, %B %d, %Y at %I:%M %p")
                    cleaned_response = f"The current time is {now}."
                    actions.append({"type": "get_time", "payload": {}})

            # Do NOT set a "task completed" response before execution.
            # Let the responder generate the response AFTER tool_executor runs.
            return {
                "planner": "system",
                "response": cleaned_response,
                "actions": actions,
                "tool_results": [f"[system] plan: {parsed.get('plan', '')}"],
                "error": None,
            }
        except Exception as e:
            print(f"[SystemPlanner] Error: {e}")
            return {"planner": "system", "response": "", "actions": [], "tool_results": [], "error": str(e)}
