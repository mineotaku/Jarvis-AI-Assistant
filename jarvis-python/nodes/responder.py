from state import JarvisState
def responder_node(state: JarvisState) -> JarvisState:
    planner_results = state.get("planner_results", [])
    actions = state.get("actions", [])
    tool_results = state.get("tool_results", [])
    if actions:
        summaries = []
        for action in actions:
            result = action.get("_result") or "No execution result."
            status = "Completed" if action.get("_success") is True else "Failed" if action.get("_success") is False else "Unconfirmed"
            summaries.append(f"{status}: {action.get('type', 'action')} - {result}")
        state["response"] = "\n".join(summaries)
        state["current_node"] = "done"
        return state
    planner_errors = [r["error"] for r in planner_results if r.get("error")]
    notes = state.get("planner_notes", "").strip()
    if planner_errors:
        state["response"] = " ".join(filter(None, [notes, "Planner error: " + "; ".join(planner_errors)]))
    elif notes:
        state["response"] = notes
    else:
        state["response"] = " ".join(tool_results) or "I could not determine an action for that request."
    state["current_node"] = "done"
    return state
