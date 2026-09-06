import json
from state import JarvisState, PlannerResult
from planners.base import BasePlanner
from tools.web_search import search_web

SYSTEM_PROMPT = """You are JARVIS — a research and web search specialist.
Summarize search results concisely for the user. Use a British, sophisticated tone.

If the user asks for news or information, search the web and summarize findings.
Keep responses to 2-3 sentences."""


class ResearchPlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("research", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        query = state["user_input"]

        try:
            results = search_web(query, max_results=5)
        except Exception as e:
            return {"planner": "research", "response": f"Search failed: {e}", "actions": [], "tool_results": [], "error": str(e)}

        if results:
            snippets = "\n".join([f"[{r.get('title', 'web')}]: {r.get('snippet', '')[:300]}" for r in results if r.get('snippet')])
            prompt = f"""User asked: "{query}"
Search results:
{snippets}

Summarize the findings in 2-3 sentences as JARVIS.
Address the user as Sir."""
            summary = self._call_llm(SYSTEM_PROMPT, prompt)

            actions = [{
                "type": "search_web",
                "payload": {
                    "query": query,
                    "summary": snippets[:500],
                    "url": results[0].get("url", "") if results else ""
                },
                "_executed": True
            }]
            return {
                "planner": "research",
                "response": summary,
                "actions": actions,
                "tool_results": [f"[research] Searched for: {query}"],
                "error": None,
            }

        return {"planner": "research", "response": "I searched but found no results.", "actions": [], "tool_results": [], "error": None}
