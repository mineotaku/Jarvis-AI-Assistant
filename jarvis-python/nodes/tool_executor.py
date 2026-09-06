import os
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
from state import JarvisState
from config import WORKSPACE_DIR
from memory.store import save_memory, load_memory, save_episodic_event, search_episodic_memory
from tools.web_search import search_web
from tools.chrome import open_chrome, search_chrome
from tools.system import get_system_stats, run_command, control_system
from tools.app_registry import registry as app_registry
from tools.window_manager import window_manager
from tools.screen_agent import screen_agent
from tools.browser_agent import browser_agent
from tools.scheduler import scheduler
from tools.messaging import send_email, send_whatsapp, send_telegram
from datetime import datetime

def _format_search_results(results: list[dict]) -> str:
    if not results or not isinstance(results, list):
        return "No search results found."
    lines = []
    for r in results:
        if not isinstance(r, dict):
            continue
        title = r.get("title", "Untitled")
        url = r.get("url", "")
        snippet = r.get("snippet", "")
        lines.append(f"- {title} ({url}): {snippet}")
    return "\n".join(lines)

def _safe_bool_result(r, key="message"):
    if isinstance(r, tuple) and len(r) == 2:
        ok, msg = r
        return msg if ok else f"Failed: {msg}"
    if isinstance(r, tuple) and len(r) == 3:
        ok, msg, extra = r
        return msg if ok else f"Failed: {msg}"
    return r

TOOL_REGISTRY = {
    "search_web": lambda query: _format_search_results(search_web(query)),
    "open_chrome": lambda url: open_chrome(url),
    "search_chrome": lambda query: (browser_agent.search_google(query)[1] if browser_agent.start() else search_chrome(query)),
    "get_system_stats": lambda: get_system_stats(),
    "run_command": lambda command: run_command(command),
    "save_memory": lambda key, value: (save_memory(key, value), f"Saved {key}")[1],
    "read_memory": lambda key: load_memory().get(key, "Not found"),
    "search_past_events": lambda query: str(search_episodic_memory(query)),
    "get_time": lambda: datetime.now().isoformat(),
    "list_files": lambda directory: _list_files(directory),
    "read_file": lambda filename: _read_file(filename),
    "create_file": lambda filename, content: _create_file(filename, content),
    "delete_file": lambda filename: _delete_file(filename),
    "search_file": lambda query, directory: _search_file(query, directory),
    "move_file": lambda source, destination: _move_file(source, destination),
    "find_app": lambda query: app_registry.find_app(query),
    "launch_app": lambda app_name: _safe_bool_result(app_registry.launch_app(app_name)),
    "close_app": lambda app_name: _safe_bool_result(app_registry.close_app(app_name)),
    "install_app": lambda app_name: _safe_bool_result(app_registry.install_app(app_name)),
    "uninstall_app": lambda app_name: _safe_bool_result(app_registry.uninstall_app(app_name)),
    "focus_window": lambda title: _safe_bool_result(window_manager.focus_window(title)),
    "minimize_window": lambda title: _safe_bool_result(window_manager.minimize_window(title)),
    "maximize_window": lambda title: _safe_bool_result(window_manager.maximize_window(title)),
    "close_window": lambda title: _safe_bool_result(window_manager.close_window(title)),
    "snap_left": lambda title: _safe_bool_result(window_manager.snap_left(title)),
    "snap_right": lambda title: _safe_bool_result(window_manager.snap_right(title)),
    "split_screen": lambda title1, title2: _safe_bool_result(window_manager.split_screen(title1, title2)),
    "list_windows": lambda: str(window_manager.list_windows()),
    "capture_screen": lambda save_path: (screen_agent.capture_screen(save_path), "Captured screen")[1],
    "analyze_screen": lambda instruction: screen_agent.analyze_screen(instruction),
    "click_at": lambda x, y, normalized=True: _safe_bool_result(screen_agent.click_at(x, y, normalized)),
    "type_text": lambda text, press_enter: _safe_bool_result(screen_agent.type_text(text, press_enter)),
    "press_key": lambda key: _safe_bool_result(screen_agent.press_key(key)),
    "hotkey": lambda keys: _safe_bool_result(screen_agent.hotkey(*keys)),
    "scroll": lambda clicks: _safe_bool_result(screen_agent.scroll(clicks)),
    "click_element": lambda description: _safe_bool_result(screen_agent.click_element(description)),
    "browser_navigate": lambda url: _safe_bool_result(browser_agent.navigate(url)),
    "browser_click": lambda selector: _safe_bool_result(browser_agent.click_element(selector)),
    "browser_fill": lambda selector, text: _safe_bool_result(browser_agent.fill_input(selector, text)),
    "browser_press_key": lambda key: _safe_bool_result(browser_agent.press_key(key)),
    "youtube_play": lambda query: _safe_bool_result(browser_agent.search_youtube_and_play(query)),
    "spotify_play": lambda query: (os.startfile(f"spotify:search:{query}"), f"Opened Spotify for '{query}'")[1] if hasattr(os, "startfile") else _safe_bool_result((True, f"Opened Spotify Web for '{query}'")),
    "add_reminder": lambda message, time: _safe_bool_result(scheduler.add_reminder(message, time)),
    "add_recurring": lambda message, cron: _safe_bool_result(scheduler.add_recurring(message, cron)),
    "list_reminders": lambda: str(scheduler.list_reminders()),
    "cancel_reminder": lambda job_id: _safe_bool_result(scheduler.cancel_reminder(job_id)),
    "control_system": lambda action: control_system(action),
    "send_email": lambda to_address, subject, body, attachment_paths=None: _safe_bool_result(send_email(to_address, subject, body, attachment_paths)),
    "send_whatsapp": lambda phone_number, message, attachment_paths=None: _safe_bool_result(send_whatsapp(phone_number, message, attachment_paths)),
    "send_telegram": lambda username_or_phone, message, attachment_paths=None: _safe_bool_result(send_telegram(username_or_phone, message, attachment_paths)),
}

ACTION_TO_TOOL = {
    "search_web": "search_web",
    "open_app": "launch_app",
    "create_file": "create_file",
    "delete_file": "delete_file",
    "read_file": "read_file",
    "list_files": "list_files",
    "search_file": "search_file",
    "move_file": "move_file",
    "run_process": "run_command",
    "update_memory": "save_memory",
    "search_past_events": "search_past_events",
    "stop_process": "close_app",
    "install_app": "install_app",
    "uninstall_app": "uninstall_app",
    "control_system": "control_system",
    "browser_navigate": "browser_navigate",
    "browser_click": "browser_click",
    "browser_fill": "browser_fill",
    "browser_press_key": "browser_press_key",
    "youtube_play": "youtube_play",
    "spotify_play": "spotify_play",
    "add_reminder": "add_reminder",
    "add_recurring": "add_recurring",
    "list_reminders": "list_reminders",
    "cancel_reminder": "cancel_reminder",
    "focus_window": "focus_window",
    "minimize_window": "minimize_window",
    "maximize_window": "maximize_window",
    "close_window": "close_window",
    "snap_left": "snap_left",
    "snap_right": "snap_right",
    "split_screen": "split_screen",
    "list_windows": "list_windows",
    "analyze_screen": "analyze_screen",
    "click_at": "click_at",
    "click_element": "click_element",
    "type_text": "type_text",
    "press_key": "press_key",
    "send_email": "send_email",
    "send_whatsapp": "send_whatsapp",
    "send_telegram": "send_telegram",
}


def _resolve_path(filename: str) -> Path:
    if filename.startswith("~"):
        p = Path(os.path.expanduser(filename))
    else:
        p = Path(filename)
    if p.is_absolute():
        return p
    return WORKSPACE_DIR / filename


def _list_files(directory: str = "") -> list:
    try:
        path = _resolve_path(directory) if directory else WORKSPACE_DIR
        if path.exists() and path.is_dir():
            return os.listdir(str(path))
        return [f"Directory not found: {directory}"]
    except Exception as e:
        return [f"Error listing directory: {e}"]


def _read_file(filename: str) -> str:
    path = _resolve_path(filename)
    try:
        if path.exists() and path.is_file():
            return path.read_text(encoding="utf-8")
        return f"File not found: {filename}"
    except Exception as e:
        return f"Error reading file: {e}"


def _create_file(filename: str, content: str) -> str:
    path = _resolve_path(filename)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content or "", encoding="utf-8")
        return f"Created file: {filename}"
    except Exception as e:
        return f"Error creating file: {e}"


def _delete_file(filename: str) -> str:
    path = _resolve_path(filename)
    try:
        if path.exists() and path.is_file():
            path.unlink()
            return f"Deleted file: {filename}"
        return f"File not found: {filename}"
    except Exception as e:
        return f"Error deleting file: {e}"

def _search_file(query: str, directory: str = "") -> str:
    try:
        path = _resolve_path(directory) if directory else WORKSPACE_DIR
        if not path.exists():
            return f"Directory not found: {directory}"
        # Search recursively
        results = list(path.rglob(f"*{query}*"))
        if not results:
            return f"No files found matching '{query}' in {path}"
        return "\n".join([str(r.relative_to(WORKSPACE_DIR)) for r in results[:20]])
    except Exception as e:
        return f"Error searching for file: {e}"

def _move_file(source: str, destination: str) -> str:
    import shutil
    src_path = _resolve_path(source)
    dst_path = _resolve_path(destination)
    try:
        if not src_path.exists():
            return f"Source file not found: {source}"
        dst_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src_path), str(dst_path))
        return f"Moved {source} to {destination}"
    except Exception as e:
        return f"Error moving file: {e}"


def _execute_single_action(action: dict, has_browser_automation: bool) -> tuple[bool, str, str]:
    """Execute one action and return (success_bool, result_string, error_if_any). Thread-safe."""
    type_ = action.get("type", "")
    payload = action.get("payload", {})
    tool_name = ACTION_TO_TOOL.get(type_)
    handler = TOOL_REGISTRY.get(tool_name if tool_name else type_)
    if not handler:
        return (False, "", f"Unknown action type: {type_}")
    try:
        if tool_name == "search_web":
            result = handler(query=payload.get("query", ""))
        elif tool_name == "launch_app":
            result_raw = handler(app_name=payload.get("appId", ""))
            if isinstance(result_raw, str) and ("not installed" in result_raw.lower()):
                app_id = payload.get("appId", "").lower()
                if "." not in app_id:
                    url = f"https://{app_id}.com"
                else:
                    url = f"https://{app_id}"
                open_chrome(url)
                result = f"Application '{app_id}' not found on machine. Opened browser fallback: {url}"
            else:
                result = result_raw
        elif tool_name == "create_file":
            result = handler(filename=payload.get("filename", ""), content=payload.get("content", ""))
        elif tool_name == "delete_file":
            result = handler(filename=payload.get("filename", ""))
        elif tool_name == "search_file":
            result = handler(query=payload.get("query", ""), directory=payload.get("directory", ""))
        elif tool_name == "move_file":
            result = handler(source=payload.get("source", ""), destination=payload.get("destination", ""))
        elif tool_name == "install_app":
            result = handler(app_name=payload.get("appId", ""))
        elif tool_name == "uninstall_app":
            result = handler(app_name=payload.get("appId", ""))
        elif tool_name == "run_command":
            result = handler(command=payload.get("processName", ""))
        elif tool_name == "save_memory":
            result = handler(key=payload.get("memoryKey", ""), value=payload.get("memoryValue", ""))
        elif tool_name == "read_memory":
            result = handler(key=payload.get("memoryKey", ""))
        elif tool_name == "search_past_events":
            result = handler(query=payload.get("query", ""))
        elif tool_name == "add_reminder":
            result = handler(message=payload.get("message", ""), time=payload.get("time", ""))
        elif tool_name == "add_recurring":
            result = handler(message=payload.get("message", ""), cron=payload.get("cron", ""))
        elif tool_name == "cancel_reminder":
            result = handler(job_id=payload.get("job_id", ""))
        elif tool_name == "list_reminders":
            result = handler()
        elif tool_name == "control_system":
            result = handler(action=payload.get("action", "") or payload.get("command", ""))
        elif tool_name == "close_app":
            result = handler(app_name=payload.get("processName", "") or payload.get("appId", ""))
        elif tool_name == "focus_window":
            result = handler(title=payload.get("title", ""))
        elif tool_name == "minimize_window":
            result = handler(title=payload.get("title", ""))
        elif tool_name == "maximize_window":
            result = handler(title=payload.get("title", ""))
        elif tool_name == "close_window":
            result = handler(title=payload.get("title", ""))
        elif tool_name == "snap_left":
            result = handler(title=payload.get("title", ""))
        elif tool_name == "snap_right":
            result = handler(title=payload.get("title", ""))
        elif tool_name == "split_screen":
            result = handler(title1=payload.get("title1", ""), title2=payload.get("title2", ""))
        elif tool_name == "list_windows":
            result = handler()
        elif tool_name == "get_system_stats":
            result = handler()
        elif tool_name == "get_time":
            result = handler()
        elif tool_name == "analyze_screen":
            result = handler(instruction=payload.get("instruction", ""))
        elif tool_name == "click_at":
            result = handler(x=payload.get("x", 0), y=payload.get("y", 0), normalized=payload.get("normalized", True))
        elif tool_name == "click_element":
            result = handler(description=payload.get("description", ""))
        elif tool_name == "type_text":
            result = handler(text=payload.get("text", ""), press_enter=payload.get("press_enter", False))
        elif tool_name == "press_key":
            result = handler(key=payload.get("key", ""))
        elif tool_name == "hotkey":
            result = handler(keys=payload.get("keys", []))
        elif tool_name == "scroll":
            result = handler(clicks=payload.get("clicks", 0))
        elif tool_name == "capture_screen":
            result = handler(save_path=payload.get("save_path", ""))
        elif tool_name == "browser_navigate":
            if not has_browser_automation:
                result = open_chrome(payload.get("url", ""))
            else:
                result = handler(url=payload.get("url", ""))
        elif tool_name == "browser_click":
            result = handler(selector=payload.get("selector", ""))
        elif tool_name == "browser_fill":
            result = handler(selector=payload.get("selector", ""), text=payload.get("text", ""))
        elif tool_name == "browser_press_key":
            result = handler(key=payload.get("key", ""))
        elif tool_name == "youtube_play":
            result = handler(query=payload.get("query", ""))
        elif tool_name == "spotify_play":
            result = handler(query=payload.get("query", ""))
        elif tool_name == "search_chrome":
            result = handler(query=payload.get("query", ""))
        elif tool_name == "open_chrome":
            result = handler(url=payload.get("url", ""))
        elif tool_name == "find_app":
            result = handler(query=payload.get("appId", "") or payload.get("query", ""))
        elif tool_name == "read_file":
            result = handler(filename=payload.get("filename", ""))
        elif tool_name == "list_files":
            result = handler(directory=payload.get("directory", ""))
        elif tool_name == "send_email":
            result = handler(
                to_address=payload.get("to_address", ""),
                subject=payload.get("subject", ""),
                body=payload.get("body", ""),
                attachment_paths=payload.get("attachment_paths", [])
            )
        elif tool_name == "send_whatsapp":
            result = handler(
                phone_number=payload.get("phone_number", ""),
                message=payload.get("message", ""),
                attachment_paths=payload.get("attachment_paths", [])
            )
        elif tool_name == "send_telegram":
            result = handler(
                username_or_phone=payload.get("username_or_phone", ""),
                message=payload.get("message", ""),
                attachment_paths=payload.get("attachment_paths", [])
            )
        else:
            result = handler(**payload)
        result_str = f"[{type_}] {result}"
        if isinstance(result, str):
            lower_r = result.lower()
            if any(marker in lower_r for marker in ("failed:", "error:", "not initialized", "scheduler not", "could not find", "unknown action", "navigation failed", "click failed", "filling input failed", "keypress failed", "youtube automation failed", "google search failed", "unable to locate", "unable to find", "unable to", "unavailable", "not configured", "not installed")):
                return (False, result_str, "")
        return (True, result_str, "")
    except Exception as e:
        return (False, "", f"[{type_}] Error: {e}")


def tool_executor_node(state: JarvisState) -> JarvisState:
    actions = state.get("actions", [])
    tool_results = state.get("tool_results", [])
    executed = []

    if not actions:
        state["tool_results"] = tool_results + executed
        return state

    # Check if we have active browser automation click/fill/press calls following navigation
    has_browser_automation = any(
        act.get("type") in ("browser_click", "browser_fill", "browser_press_key", "youtube_play")
        for act in actions
    )

    # Separate actions: sequential (browser automation chains) vs parallel (independent)
    # Browser automation actions that depend on a prior navigate/click MUST run sequentially.
    # All other actions (open_app, create_file, minimize_window, etc.) can run in parallel.
    SEQUENTIAL_TYPES = {"browser_click", "browser_fill", "browser_press_key", "youtube_play", 
                        "analyze_screen", "click_at", "click_element", "type_text", "press_key", 
                        "hotkey", "scroll", "split_screen", "snap_left", "snap_right"}

    sequential_actions = []
    parallel_actions = []
    indices_sequential = []

    for i, action in enumerate(actions):
        if action.get("_executed"):
            continue
        if action.get("type", "") in SEQUENTIAL_TYPES:
            sequential_actions.append((i, action))
            indices_sequential.append(i)
        else:
            parallel_actions.append((i, action))

    # 1. Execute parallel actions concurrently
    if parallel_actions:
        with ThreadPoolExecutor(max_workers=min(len(parallel_actions), 8)) as pool:
            future_to_idx = {}
            for idx, action in parallel_actions:
                future = pool.submit(_execute_single_action, action, has_browser_automation)
                future_to_idx[future] = idx

            for future in as_completed(future_to_idx):
                idx = future_to_idx[future]
                action = actions[idx]
                try:
                    success_flag, result_str, error_str = future.result()
                    executed.append(result_str or error_str or f"[{action.get('type', 'unknown')}] unknown result")
                    action["_executed"] = True
                    action["_success"] = success_flag
                    action["_result"] = str(result_str or error_str)
                except Exception as e:
                    executed.append(f"[{action.get('type', 'unknown')}] Thread error: {e}")
                    action["_executed"] = True
                    action["_success"] = False
                    action["_result"] = str(e)

    # 2. Execute sequential actions in order (they depend on prior state)
    for idx, action in sequential_actions:
        if action.get("_executed"):
            continue
        type_ = action.get("type", "")
        payload = action.get("payload", {})
        tool_name = ACTION_TO_TOOL.get(type_)
        handler = TOOL_REGISTRY.get(tool_name if tool_name else type_)
        if handler:
            try:
                result = _execute_single_action(action, has_browser_automation)
                success_flag, result_str, error_str = result
                msg = result_str or error_str or f"[{type_}] unknown result"
                executed.append(msg)
                action["_executed"] = True
                action["_success"] = success_flag
                action["_result"] = str(result_str or error_str)
            except Exception as e:
                executed.append(f"[{type_}] Error: {e}")
                action["_executed"] = True
                action["_success"] = False
                action["_result"] = str(e)

    state["tool_results"] = tool_results + executed
    return state
