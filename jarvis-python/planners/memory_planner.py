from state import JarvisState, PlannerResult
from planners.base import BasePlanner, extract_json
from memory.store import save_memory, load_memory, search_episodic_memory

SYSTEM_PROMPT = """You are JARVIS — a memory and preference management specialist.
Save and recall user preferences, memories, personal information, and PAST SYSTEM EVENTS.

Available tools:
- save_memory(key, value): Save a key-value preference
- read_memory(key): Read a preference
- search_past_events(query): Search the database for past actions JARVIS took (e.g. past searches, launched apps, reminders, played songs).

Return a JSON object:
{
    "plan": "What you'll do",
    "tool_calls": [{"tool": "tool_name", "args": {...}}],
    "response": "What to tell the user"
}"""


class MemoryPlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("memory", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        prompt = f"""User request: "{state['user_input']}"
Current memory: {state['memory']}

Determine what to save or recall. Return strictly valid JSON."""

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
            retrieved_info = []
            for tc in parsed.get("tool_calls", []):
                args = tc.get("args", {})
                if tc.get("tool") == "save_memory":
                    actions.append({"type": "update_memory", "payload": {"memoryKey": args.get("key", ""), "memoryValue": args.get("value", "")}})
                elif tc.get("tool") == "search_past_events":
                    q = args.get("query", "")
                    # Log as a pending action instead of eagerly executing
                    actions.append({"type": "search_past_events", "payload": {"query": q}})
                        
            response_text = parsed.get("response", "")
            if retrieved_info and not response_text:
                response_text = "Here is what I found: " + " ".join(retrieved_info)
            elif not response_text:
                response_text = "I have updated your memory."

            return {
                "planner": "memory",
                "response": response_text,
                "actions": actions,
                "tool_results": [f"[memory] {parsed.get('plan', '')}"],
                "error": None,
            }
        except Exception as e:
            return {"planner": "memory", "response": "", "actions": [], "tool_results": [], "error": str(e)}
