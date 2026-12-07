import re
import json
from functools import lru_cache
from pathlib import Path
import joblib
from state import JarvisState
from models import registry

# ── Simple commands that skip LLM entirely ─────────────────────────────
SIMPLE_COMMANDS = {
    "time": "system",
    "date": "system",
    "hello": "chat",
    "standby": "system",
    "sleep": "system",
    "goodbye": "chat",
    "thanks": "chat",
    "status": "system",
    "diagnostics": "system",
    "help": "chat",
}

# Social media and well-known website domains that should always route to browser
SOCIAL_MEDIA_DOMAINS = [
    "instagram", "facebook", "twitter", "x.com", "reddit", "tiktok",
    "linkedin", "whatsapp", "discord", "slack", "telegram", "signal",
    "snapchat", "pinterest", "tumblr", "twitch", "spotify",
    "netflix", "hulu", "disney+", "amazon prime", "hbo",
    "gmail", "outlook", "yahoo mail", "protonmail",
    "github", "gitlab", "bitbucket",
    "stackoverflow", "medium", "substack",
    "wikipedia", "wikihow",
    "news", "maps", "translate", "youtube"
]

# Known desktop OS apps that the system planner should handle (not browser)
KNOWN_OS_APPS = [
    "notepad", "calculator", "calc", "explorer", "file explorer",
    "task manager", "cmd", "command prompt", "powershell",
    "mspaint", "paint", "settings", "control panel",
    "device manager", "registry editor", "terminal",
    "chrome", "edge", "firefox", "brave",
]

# Removed KEYWORD_RULES to enforce LLM-only routing and prevent parallel overlap.


def _has_social_media_domain(text: str) -> bool:
    """Check if input references a known social media / website domain."""
    lower = text.lower()
    for domain in SOCIAL_MEDIA_DOMAINS:
        if domain in lower:
            return True
    return False


def _has_known_os_app(text: str) -> bool:
    """Check if input references a known desktop OS app."""
    lower = text.lower()
    for app in KNOWN_OS_APPS:
        if app in lower:
            return True
    return False


def _looks_like_deletion(text: str) -> bool:
    """Check if the input sounds like a destructive file/process deletion command."""
    lower = text.lower()
    deletion_patterns = ["delete", "remove", "uninstall", "wipe", "purge", "clear all"]
    for pat in deletion_patterns:
        if pat in lower:
            return True
    return False


@lru_cache(maxsize=1)
def load_classifier(model_path):
    return joblib.load(str(model_path))


def router_node(state: JarvisState) -> JarvisState:
    user_input = state["user_input"].strip().lower()
    original_input = state["user_input"].strip()

    # 1. Check simple commands first (zero LLM)
    if user_input in SIMPLE_COMMANDS or user_input.rstrip(".!? ") in SIMPLE_COMMANDS:
        cmd = user_input.rstrip(".!? ")
        if cmd in SIMPLE_COMMANDS:
            state["intent_category"] = SIMPLE_COMMANDS[cmd]
            state["required_planners"] = [SIMPLE_COMMANDS[cmd]]
            return state

    # 2. Use fast local scikit-learn intent classifier if available
    
    local_model_success = False
    model_path = Path(__file__).resolve().parent.parent / "brain" / "model.joblib"
    
    matched_planners = set()
    
    if model_path.exists():
        try:
            # Load the pipeline
            clf = load_classifier(model_path)
            
            # Predict intent
            predicted_intent = clf.predict([original_input])[0]
            probs = clf.predict_proba([original_input])[0]
            conf = max(probs)
            
            if conf > 0.5:
                # Map the custom intents to JARVIS planners
                intent_mapping = {
                    "workflow_automation": ["system", "browser", "automation"],
                    "human_escalation": ["chat", "messaging"],
                    "knowledge_retrieval": ["research", "browser"],
                    "exception_handling": ["code", "system"],
                    "document_processing": ["file"],
                    "api_integration": ["code"],
                    "reporting": ["file", "research"],
                    "analytics": ["code", "research"]
                }
                
                planners = intent_mapping.get(predicted_intent, ["chat"])
                for p in planners:
                    matched_planners.add(p)
                    
                local_model_success = True
                print(f"[Router] Local Intent Classifier: '{predicted_intent}' (Conf: {conf:.2f}) -> {planners}")
        except Exception as e:
            print(f"[Router] Local Intent Classifier failed: {e}")

    # 3. Regex Fallbacks (only if local classifier failed or wasn't found)
    if not local_model_success:
        if _has_known_os_app(user_input):
            matched_planners.add("system")

        is_system_command = bool(re.search(r'\b(?:install|uninstall|download|close|kill|terminate|stop|quit|minimize|maximize|snap)\b', user_input))
        is_messaging_command = bool(re.search(r'\b(send\s+(a\s+)?(message|email|whatsapp|telegram)|email|whatsapp|telegram)\b', user_input))
        is_memory_command = bool(re.search(r'\b(remember|recall|did i|when did i|what did i|last time|history)\b', user_input))
        has_web_domain = _has_social_media_domain(user_input)

        if is_memory_command:
            matched_planners.add("memory")
        if is_system_command:
            matched_planners.add("system")
        if has_web_domain:
            matched_planners.add("browser")
        if is_messaging_command:
            matched_planners.add("messaging")
            if "vision" in matched_planners or "browser" in matched_planners:
                matched_planners.discard("system")

    # 4. Fallback to LLM if neither local classifier nor regexes caught it
    if not matched_planners or matched_planners == {"chat"}:
            history = state.get("history", [])
            history_str = ""
            if history:
                history_str = "Recent conversation context:\n" + "\n".join(
                    f"{'User' if m.get('sender') == 'user' else 'JARVIS'}: {m.get('text', '')}"
                    for m in history[-4:]
                ) + "\n"

            llm = registry.get("router")
            prompt = f"""Classify this user request into the relevant categories from the list below.
     If the user asks for MULTIPLE independent tasks (e.g. "open VS Code and play a song on YouTube"),
     return MULTIPLE categories in the JSON array — one per distinct task.
     If the request is truly a single task, return one category.
    Return ONLY a JSON array of strings, no other text.

    Categories:
    - "code" — writing, generating, or editing code/scripts/files
    - "research" — searching the web, looking up information, news, facts
    - "vision" — analyzing the screen, clicking UI elements, visual tasks
    - "system" — controlling the OS, launching/closing desktop apps, system settings, window management (minimize, maximize, focus, snap, etc.)
    - "file" — reading, deleting, listing workspace files
    - "memory" — saving or recalling user preferences/memories
    - "browser" — navigating web pages, YouTube, browser automation, media playback, visiting websites, social media
    - "automation" — workflows, macros, scheduled reminders
    - "messaging" — sending emails, WhatsApp, or Telegram messages, attaching files, communications
    - "chat" — general conversation, greetings, simple requests

    {history_str}
    User request: "{original_input}"

    JSON array:"""
            try:
                response = llm.invoke([
                    {"role": "system", "content": "You are a request router. Always respond with ONLY a valid JSON array of category strings. No other text."},
                    {"role": "user", "content": prompt},
                ])
            except Exception:
                try:
                    response = llm.invoke([{"role": "user", "content": prompt}])
                except Exception as e:
                    print(f"[Router] LLM routing error: {e}. Falling back to 'chat'.")
                    matched_planners.add("chat")
                    response = None
            if response is not None:
                content = response.content if hasattr(response, "content") else str(response)
                decoder = json.JSONDecoder()
                start = content.find('[')
                if start != -1:
                    try:
                        parsed, _ = decoder.raw_decode(content, start)
                        if isinstance(parsed, list):
                            matched_planners.update(parsed)
                    except json.JSONDecodeError:
                        end = content.rfind(']')
                        if end > start:
                            try:
                                parsed = json.loads(content[start:end + 1])
                                if isinstance(parsed, list):
                                    matched_planners.update(parsed)
                            except json.JSONDecodeError:
                                pass

    # 5. Normalize planner names
    planner_map = {
        "code": "code", "coding": "code",
        "research": "research", "web_search": "research",
        "vision": "vision", "screen": "vision",
        "system": "system", "app_control": "system",
        "file": "file",
        "memory": "memory",
        "browser": "browser",
        "automation": "automation",
        "messaging": "messaging",
        "email": "messaging",
        "whatsapp": "messaging",
        "telegram": "messaging",
        "chat": "chat",
    }

    resolved = set()
    for p in matched_planners:
        normalized = planner_map.get(p, p)
        resolved.add(normalized)

    if not resolved:
        resolved.add("chat")

    state["intent_category"] = ",".join(sorted(resolved)) if len(resolved) > 1 else list(resolved)[0]
    state["required_planners"] = list(resolved)
    return state
