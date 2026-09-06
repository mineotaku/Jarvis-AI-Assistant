from concurrent.futures import ThreadPoolExecutor, as_completed
import copy
from state import JarvisState, PlannerResult
from planners.base import BasePlanner

# Social media / website domains that indicate an intent to browse, not launch a desktop app
SOCIAL_MEDIA_DOMAINS = [
    "instagram", "facebook", "twitter", "x.com", "reddit", "tiktok",
    "linkedin", "whatsapp", "discord", "slack", "telegram", "signal",
    "snapchat", "pinterest", "tumblr", "twitch", "spotify",
    "netflix", "hulu", "disney+", "amazon prime", "hbo",
    "gmail", "outlook", "yahoo mail", "protonmail",
    "github", "gitlab", "bitbucket",
    "stackoverflow", "medium", "substack",
    "wikipedia", "wikihow",
]

KNOWN_OS_APPS = [
    "notepad", "calculator", "calc", "explorer", "file explorer",
    "task manager", "cmd", "command prompt", "powershell",
    "mspaint", "paint", "settings", "control panel",
    "device manager", "registry", "terminator",
    "chrome", "edge", "firefox", "browser",
    # Code editors / IDEs / common dev tools
    "vs code", "vscode", "visual studio code", "code", "atom", "sublime",
    "intellij", "webstorm", "pycharm", "eclipse", "netbeans",
    # Office / productivity
    "word", "excel", "powerpoint", "outlook", "onenote",
    "teams", "zoom", "skype",
    # Media players / other apps
    "vlc", "spotify", "itunes", "discord", "slack", "telegram",
]


def _has_site_domain(text: str) -> bool:
    lower = text.lower()
    for d in SOCIAL_MEDIA_DOMAINS:
        if d in lower:
            return True
    return False


def _has_os_app(text: str) -> bool:
    lower = text.lower()
    for app in KNOWN_OS_APPS:
        if app in lower:
            return True
    return False


def dispatch_planners(state: JarvisState, planners: dict[str, BasePlanner]) -> JarvisState:
    required = state.get("required_planners", [])
    if not required:
        return state

    user_input = state.get("user_input", "")

    # --- Smart conflict resolution for system + browser ---
    # ONLY drop the system planner if BOTH of these are true:
    #   1. The user explicitly references a website / social media domain (not a desktop app)
    #   2. The user did NOT explicitly ask for any known desktop OS app
    #   3. The user didn't use a multi-task connector like "and", "also", "while", or ","
    # This preserves genuinely multi-task requests such as
    # "open VS Code and play a song on YouTube".
    if "system" in required and "browser" in required:
        has_site = _has_site_domain(user_input)
        has_os = _has_os_app(user_input)
        # Heuristic: a multi-task connector suggests two separate intentions
        multi_intent_markers = (" and ", " also ", " while ", " meanwhile ", " at the same time ", ", then ", " plus ")
        has_multi_intent = any(m in user_input.lower() for m in multi_intent_markers)
        if has_site and not has_os and not has_multi_intent:
            required = [p for p in required if p != "system"]

    results: list[PlannerResult] = []

    with ThreadPoolExecutor(max_workers=min(len(required), 4)) as pool:
        future_map = {}
        for name in required:
            planner = planners.get(name)
            if planner:
                # Pass a shallow copy of state to prevent concurrent mutation
                state_copy = copy.copy(state)
                future = pool.submit(planner.execute, state_copy)
                future_map[future] = name
            else:
                results.append({
                    "planner": name,
                    "response": "",
                    "actions": [],
                    "tool_results": [],
                    "error": f"Planner '{name}' not found",
                })

        for future in as_completed(future_map):
            name = future_map[future]
            try:
                result = future.result()
                results.append(result)
            except Exception as e:
                results.append({
                    "planner": name,
                    "response": "",
                    "actions": [],
                    "tool_results": [],
                    "error": str(e),
                })

    state["planner_results"] = results
    return state