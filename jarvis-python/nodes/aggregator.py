from state import JarvisState

PLACEHOLDER_MARKERS = [
    "to be determined",
    "to be determined after",
    "placeholder",
    "tbd",
]

# Social media / website domain names that indicate a browser intent
# When an open_app action overlaps with a browser navigate for one of these,
# the open_app should be removed (it's a web app, not a desktop app).
WEB_SITE_NAMES = [
    "instagram", "facebook", "twitter", "x.com", "reddit", "tiktok",
    "linkedin", "whatsapp", "discord", "slack", "telegram", "signal",
    "snapchat", "pinterest", "tumblr", "twitch", "spotify",
    "netflix", "hulu", "disney+", "amazon prime", "hbo",
    "gmail", "outlook", "yahoo mail", "protonmail",
    "github", "gitlab", "bitbucket",
    "stackoverflow", "medium", "substack",
    "wikipedia", "wikihow",
    "youtube", "maps",
]


def _is_placeholder(content: str) -> bool:
    lower = content.strip().lower()
    return any(marker in lower for marker in PLACEHOLDER_MARKERS) or not content.strip()


def _chain_actions(actions: list[dict]) -> list[dict]:
    """Sequential chaining: auto-fill create_file content from search_web results."""
    search_summary = ""
    for action in actions:
        if action.get("type") == "search_web":
            summary = action.get("payload", {}).get("summary", "")
            if summary:
                search_summary = summary

    if search_summary:
        for action in actions:
            if action.get("type") == "create_file":
                payload = action.get("payload", {})
                content = payload.get("content", "")
                if _is_placeholder(content):
                    payload["content"] = search_summary

    return actions


def _resolve_action_conflicts(actions: list[dict]) -> list[dict]:
    """Detect and resolve conflicting actions from parallel planners.

    Scenario: SystemPlanner tries open_app("instagram") while BrowserPlanner
    tries browser_navigate("https://instagram.com"). Both are for the same intent
    but the system one would do dangerous fuzzy matching. Keep browser, discard system.

    Also: if any open_app action references a known web service name AND a
    corresponding browser_navigate exists for the same domain, prefer browser
    and discard the open_app. If an open_app references a web service but no
    browser_navigate exists, we still drop the open_app to prevent unsafe
    fuzzy matching to a wrong desktop app (e.g. instagram -> telegram)."""
    if not actions:
        return actions

    open_app_entries = []   # list of (index, app_id_lower)
    browser_navigate_urls = []  # list of (index, url_lower)
    messaging_entries = set()

    for i, action in enumerate(actions):
        a_type = action.get("type", "")
        if a_type == "open_app":
            app_id = action.get("payload", {}).get("appId", "").lower()
            if app_id:
                open_app_entries.append((i, app_id))
        elif a_type == "browser_navigate":
            url = action.get("payload", {}).get("url", "").lower()
            browser_navigate_urls.append((i, url))
        elif a_type in ["send_telegram", "send_whatsapp"]:
            messaging_entries.add(a_type)

    # Build set of web-site names found in browser_navigate URLs
    browser_url_sites = set()
    for _, url in browser_navigate_urls:
        for site in WEB_SITE_NAMES:
            if site in url:
                browser_url_sites.add(site)

    # Decide which open_app actions to remove
    indices_to_remove = set()
    for idx, app_id in open_app_entries:
        for site in WEB_SITE_NAMES:
            if site in app_id:
                # Drop open_app for any web service name — these should always
                # be handled by the browser planner via browser_navigate,
                # never by fuzzy matching to a desktop app (e.g. "instagram" -> "telegram").
                indices_to_remove.add(idx)
                break
                
    if "send_telegram" in messaging_entries:
        for idx, url in browser_navigate_urls:
            if "telegram" in url:
                indices_to_remove.add(idx)
                
    if "send_whatsapp" in messaging_entries:
        for idx, url in browser_navigate_urls:
            if "whatsapp" in url:
                indices_to_remove.add(idx)

    if indices_to_remove:
        return [a for i, a in enumerate(actions) if i not in indices_to_remove]

    return actions


def aggregator_node(state: JarvisState) -> JarvisState:
    results = state.get("planner_results", [])
    if not results:
        state["actions"] = []
        state["response"] = ""
        state["planner_notes"] = ""
        return state

    all_actions: list[dict] = []
    all_tool_results: list[str] = []
    response_parts: list[str] = []
    errors: list[str] = []
    seen_actions = set()

    for result in results:
        if result.get("error"):
            errors.append(f"[{result['planner']}] {result['error']}")
            continue
        if result.get("response"):
            response_parts.append(result["response"])
        for action in result.get("actions", []):
            # Build a stable action key for deduplication.
            # For open_app the appId is the primary signature; if multiple open_app actions
            # share the SAME appId, deduplicate. Different appIds must each be preserved
            # (this is how JARVIS handles "open VS Code and Chrome" → two actions).
            payload = action.get("payload", {}) or {}
            primary = (
                payload.get("appId")
                or payload.get("filename")
                or payload.get("query")
                or payload.get("url")
                or payload.get("title")
                or (f"{payload.get('title1','')}||{payload.get('title2','')}" if payload.get("title1") or payload.get("title2") else None)
                or payload.get("message")
                or payload.get("processName")
                or payload.get("action")
                or payload.get("memoryKey")
                or ""
            )
            action_key = f"{action.get('type')}:{str(primary).lower()}"
            if action_key not in seen_actions:
                seen_actions.add(action_key)
                all_actions.append(action)
        for tr in result.get("tool_results", []):
            all_tool_results.append(tr)

    # Resolve conflicting actions across planners (smart: only drop web-named open_apps
    # that have a matching browser_navigate; preserve other open_apps like VS Code)
    all_actions = _resolve_action_conflicts(all_actions)

    # Sequential chaining: fill create_file from search_web results
    all_actions = _chain_actions(all_actions)

    state["actions"] = all_actions
    state["tool_results"] = all_tool_results

    # Store planner responses as "planner_notes" for the responder to reference,
    # but do NOT set state["response"] — the responder must generate the
    # final response AFTER tool_executor has actually run the actions.
    planner_notes = " | ".join(response_parts) if response_parts else ""
    state["planner_notes"] = planner_notes
    state["response"] = ""  # Will be filled by responder after tool execution

    if errors:
        state["response"] = "I'm experiencing some temporary cognitive latency. Please bear with me while I recalibrate."
    state["error"] = "; ".join(errors) if errors else None
    return state