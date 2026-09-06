from state import JarvisState, PlannerResult
from planners.base import BasePlanner, extract_json
from config import WORKSPACE_DIR

SYSTEM_PROMPT = """You are JARVIS — a file management specialist.
Manage files in the workspace directory.

Available tools:
- create_file(filename, content): Write a file
- delete_file(filename): Delete a file
- read_file(filename): Read file contents
- list_files(directory): List files
- search_file(query, directory): Deep search for a file in a directory by name
- move_file(source, destination): Move or rename a file

Return a JSON object:
{
    "plan": "What you'll do",
    "tool_calls": [{"tool": "tool_name", "args": {...}}],
    "response": "What to tell the user"
}"""


class FilePlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("file", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        prompt = f"""User request: "{state['user_input']}"
Workspace path: {WORKSPACE_DIR}

Determine which file operations to perform. Return strictly valid JSON."""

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
                if tool == "create_file":
                    actions.append({"type": "create_file", "payload": {"filename": args.get("filename", ""), "content": args.get("content", "")}})
                    actions.append({"type": "open_app", "payload": {"appId": "explorer"}})
                elif tool == "delete_file":
                    actions.append({"type": "delete_file", "payload": {"filename": args.get("filename", "")}})
                elif tool == "read_file":
                    actions.append({"type": "read_file", "payload": {"filename": args.get("filename", "")}})
                elif tool == "list_files":
                    actions.append({"type": "list_files", "payload": {"directory": args.get("directory", "")}})
                elif tool == "search_file":
                    actions.append({"type": "search_file", "payload": {"query": args.get("query", ""), "directory": args.get("directory", "")}})
                elif tool == "move_file":
                    actions.append({"type": "move_file", "payload": {"source": args.get("source", ""), "destination": args.get("destination", "")}})

            return {
                "planner": "file",
                "response": parsed.get("response", ""),
                "actions": actions,
                "tool_results": [f"[file] {parsed.get('plan', '')}"],
                "error": None,
            }
        except Exception as e:
            return {"planner": "file", "response": "", "actions": [], "tool_results": [], "error": str(e)}
