from state import JarvisState, PlannerResult
from planners.base import BasePlanner, extract_json

SYSTEM_PROMPT = """You are JARVIS — a code-specialized AI assistant.
Generate or edit code files based on the user's request.

Available tools:
- create_file(filename, content): Write a file to the workspace
- delete_file(filename): Delete a file
- read_file(filename): Read file contents
- list_files(directory): List files in a directory
- run_command(command): Run a terminal command

Return a JSON object:
{
    "plan": "What you'll do",
    "tool_calls": [{"tool": "tool_name", "args": {...}}],
    "response": "What to tell the user"
}

If no tools are needed, return empty tool_calls array.
Be concise. Generate complete, working code."""


class CodePlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("code", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        prompt = f"""User request: "{state['user_input']}"
Memory: {state['memory']}
Active contact: {state['active_contact']}

Generate the appropriate code/script based on the request."""
        try:
            response = self.llm.invoke([
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ])
            content = response.content if hasattr(response, 'content') else str(response)
            parsed = extract_json(content)
            if not parsed:
                parsed = {"tool_calls": [], "response": "I'll generate that for you.", "plan": ""}

            actions = []
            for tc in parsed.get("tool_calls", []):
                if tc.get("tool") == "create_file":
                    actions.append({"type": "create_file", "payload": {"filename": tc.get("args", {}).get("filename", ""), "content": tc.get("args", {}).get("content", "")}})
                    actions.append({"type": "open_app", "payload": {"appId": "explorer"}})
                elif tc.get("tool") == "delete_file":
                    actions.append({"type": "delete_file", "payload": {"filename": tc.get("args", {}).get("filename", "")}})
                elif tc.get("tool") == "run_command":
                    full_command = tc.get("args", {}).get("command", "")
                    actions.append({"type": "run_process", "payload": {"processName": full_command}})

            return {
                "planner": "code",
                "response": parsed.get("response", ""),
                "actions": actions,
                "tool_results": [f"[code] {parsed.get('plan', '')}"],
                "error": None,
            }
        except Exception as e:
            return {"planner": "code", "response": "", "actions": [], "tool_results": [], "error": str(e)}
