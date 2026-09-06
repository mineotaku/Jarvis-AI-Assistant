from state import JarvisState, PlannerResult
from planners.base import BasePlanner

CHAT_PROMPT = """You are JARVIS — a friendly, capable AI assistant.
Generate a natural, warm, concise response to the user's greeting or chat.

Rules:
- Speak as JARVIS (friendly, conversational, not overly formal).
- Address the user by their name occasionally, but don't overuse it.
- NEVER apologize. If you make a mistake, confess it confidently without saying "sorry".
- Keep it to 1-2 sentences.
- DO NOT start your response with greetings like "Hello", "Hi", "Good morning", etc., UNLESS the user explicitly greeted you in their input. Start directly with your response or confirmation."""


class ChatPlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("chat", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        memory = state.get("memory")
        user_name = memory.get("user_name", "my friend") if isinstance(memory, dict) else "my friend"
        history = state.get("history", [])
        history_str = ""
        if history:
            history_str = "\nRecent conversation:\n" + "\n".join(
                f"{'User' if m.get('sender') == 'user' else 'JARVIS'}: {m.get('text', '')}"
                for m in history[-6:]
            )
        prompt = f"""User: "{state['user_input']}"
Address them as: {user_name}
{history_str}

Generate a brief JARVIS response."""

        response = self._call_llm(CHAT_PROMPT, prompt)
        return {
            "planner": "chat",
            "response": response,
            "actions": [],
            "tool_results": [],
            "error": None,
        }
