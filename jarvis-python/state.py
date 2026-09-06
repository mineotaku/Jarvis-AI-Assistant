from typing import TypedDict, Optional


class ToolCall(TypedDict):
    tool: str
    args: dict


class PlannerResult(TypedDict, total=False):
    planner: str
    response: str
    actions: list[dict]
    tool_results: list[str]
    error: Optional[str]


class JarvisState(TypedDict):
    user_input: str
    history: list
    memory: dict
    active_contact: str

    intent_category: str
    required_planners: list[str]
    planner_results: list[PlannerResult]

    plan: Optional[str]
    tool_calls: list[ToolCall]
    tool_results: list[str]
    current_node: str
    response: str
    actions: list[dict]
    error: Optional[str]
    planner_notes: str


def initial_state(user_input: str = "", history: list = None, memory: dict = None, active_contact: str = "Dad") -> JarvisState:
    return {
        "user_input": user_input,
        "history": history or [],
        "memory": memory or {},
        "active_contact": active_contact,
        "intent_category": "",
        "required_planners": [],
        "planner_results": [],
        "plan": None,
        "tool_calls": [],
        "tool_results": [],
        "current_node": "router",
        "response": "",
        "actions": [],
        "error": None,
        "planner_notes": "",
    }
