from state import JarvisState, PlannerResult
from planners.base import BasePlanner, extract_json

SYSTEM_PROMPT = """You are JARVIS — a browser automation specialist.
You control a Chromium browser to navigate websites, search, and play media.

Available tools:
- browser_navigate(url): Open a URL
- youtube_play(query): Search and play YouTube video
- spotify_play(query): Search and play audio/music on Spotify

CRITICAL RULE FOR MEDIA PLAYBACK:
If the user explicitly mentions "YouTube" or "video", use `youtube_play`.
If the user explicitly mentions "Spotify" or "audio", use `spotify_play`.
If the user just says "play [song name]" without specifying a platform, DO NOT ask clarifying questions. Default to using `spotify_play` for music and `youtube_play` for general videos. You must intelligently guess the best platform and execute the tool immediately rather than frustrating the user with questions.
Return a JSON object:
{
    "plan": "What you'll do",
    "tool_calls": [{"tool": "tool_name", "args": {...}}],
    "response": "What to tell the user"
}"""


class BrowserPlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("browser", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        history = state.get("history", [])
        history_str = ""
        if history:
            history_str = "Recent conversation:\n" + "\n".join(
                f"{'User' if m.get('sender') == 'user' else 'JARVIS'}: {m.get('text', '')}"
                for m in history[-4:]
            ) + "\n"

        prompt = f"""{history_str}User request: "{state['user_input']}"
Active contact: {state['active_contact']}

Determine which browser actions to perform. Return strictly valid JSON."""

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
            for tc in parsed.get("tool_calls", []):
                tool = tc.get("tool", "")
                args = tc.get("args", {})
                if tool == "browser_navigate":
                    actions.append({"type": "browser_navigate", "payload": {"url": args.get("url", "")}})
                elif tool == "youtube_play":
                    actions.append({"type": "youtube_play", "payload": {"query": args.get("query", "")}})
                elif tool == "spotify_play":
                    actions.append({"type": "spotify_play", "payload": {"query": args.get("query", "")}})
                elif tool == "browser_click":
                    actions.append({"type": "browser_click", "payload": {"selector": args.get("selector", "")}})
                elif tool == "browser_fill":
                    actions.append({"type": "browser_fill", "payload": {"selector": args.get("selector", ""), "text": args.get("text", "")}})
                elif tool == "browser_press_key":
                    actions.append({"type": "browser_press_key", "payload": {"key": args.get("key", "")}})
                else:
                    actions.append({"type": "browser_navigate", "payload": {"url": f"https://www.google.com/search?q={args.get('query', '')}"}})

            return {
                "planner": "browser",
                "response": parsed.get("response", ""),
                "actions": actions,
                "tool_results": [f"[browser] {parsed.get('plan', '')}"],
                "error": None,
            }
        except Exception as e:
            return {"planner": "browser", "response": "", "actions": [], "tool_results": [], "error": str(e)}
