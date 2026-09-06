from state import JarvisState, PlannerResult
from planners.base import BasePlanner, extract_json

SYSTEM_PROMPT = """You are JARVIS — a screen vision and automation specialist.
You analyze the Windows screen and perform actions like clicking, typing, and keyboard input on the screen.

Available tools:
- analyze_screen(instruction): Captures and analyzes the screen to describe it or answer questions.
- click_element(description): Finds an element on the screen by description and clicks it.
- click_at(x, y): Clicks at normalized coordinates x, y (0-1000 scale).
- type_text(text, press_enter): Types text at the current cursor position.
- press_key(key): Presses a keyboard key (e.g. 'enter', 'tab', 'backspace').
- scroll(clicks): Scrolls up (positive clicks) or down (negative clicks).

Return a JSON object:
{
    "plan": "What you'll do",
    "tool_calls": [{"tool": "tool_name", "args": {...}}],
    "response": "What to tell the user"
}"""


class VisionPlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("vision", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        prompt = f"""User request: "{state['user_input']}"
Active contact: {state['active_contact']}

Determine the vision and screen operations to perform. Return strictly valid JSON."""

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
                if tool == "analyze_screen":
                    actions.append({
                        "type": "analyze_screen",
                        "payload": {"instruction": args.get("instruction", "")}
                    })
                elif tool == "click_element":
                    actions.append({
                        "type": "click_element",
                        "payload": {"description": args.get("description", "")}
                    })
                elif tool == "click_at":
                    actions.append({
                        "type": "click_at",
                        "payload": {"x": args.get("x", 0), "y": args.get("y", 0)}
                    })
                elif tool == "type_text":
                    actions.append({
                        "type": "type_text",
                        "payload": {"text": args.get("text", ""), "press_enter": args.get("press_enter", False)}
                    })
                elif tool == "press_key":
                    actions.append({
                        "type": "press_key",
                        "payload": {"key": args.get("key", "")}
                    })
                elif tool == "scroll":
                    actions.append({
                        "type": "scroll",
                        "payload": {"clicks": args.get("clicks", 0)}
                    })

            return {
                "planner": "vision",
                "response": parsed.get("response", ""),
                "actions": actions,
                "tool_results": [f"[vision] {parsed.get('plan', '')}"],
                "error": None,
            }
        except Exception as e:
            return {"planner": "vision", "response": "", "actions": [], "tool_results": [], "error": str(e)}
