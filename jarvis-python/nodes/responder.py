from state import JarvisState
from memory.store import save_conversation
from models import registry

RESPONDER_PROMPT = """You are JARVIS — a friendly, capable AI assistant.

User input: "{user_input}"
Your intent category: {intent_category}
Planner's notes: {planner_notes}
Actual execution results: {tool_results}
Memory: {memory}
{history}

Generate a natural, concise spoken response (1-3 sentences).
Rules:
- Speak as JARVIS (friendly, capable, conversational, not overly formal).
- Address the user as {user_name}, but don't overuse it in every single sentence.
- NEVER apologize (no "I'm sorry", "Apologies", etc.). If there is an error or mistake, simply state the fact confidently and ask what to do next.
- NEVER start your response with ANY greetings (e.g., "Hello", "Hi", "Good morning", "Good evening"). Skip all greetings and start DIRECTLY with your response or confirmation.
- If Planner's notes contain a clarifying question (e.g. "Would you prefer YouTube or Spotify?"), YOU MUST ASK THAT QUESTION directly to the user. Do NOT treat it as an error.
- Otherwise, report what ACTUALLY happened (use the execution results). Do not output simulative data.
- DO NOT claim completion unless the execution results explicitly contain a [SUCCESS] marker for that action.
- If any action shows [FAILED] in its result, ACKNOWLEDGE the failure clearly to the user (e.g. "I wasn't able to schedule that, Sir.") and ask what to do next.
- If the action result string contains "Error:", "Failed", "not initialized", or "Scheduler not", treat it as a failure — not a success."""


def responder_node(state: JarvisState) -> JarvisState:
    user_input = state.get("user_input", "")
    planner_results = state.get("planner_results", [])
    actions = state.get("actions", [])
    tool_results = state.get("tool_results", [])
    memory = state.get("memory", {})
    intent = state.get("intent_category", "")
    import random
    user_name = memory.get("user_name", random.choice([
        "Dreamer", "Builder", "Creator", "Explorer", "Innovator", "Otaku", 
        "Nerd", "Techie", "Tinkerer", "Visionary", "Hustler", 
        "Learner", "Maker", "Engineer-at-heart", "Inventor", "Programmer", 
        "AI enthusiast", "Problem solver", "Curious soul", "Go-getter", 
        "Challenger", "Thinker", "Experimenter", "Future billionaire", 
        "Jarvis creator", "Human with big dreams"
    ]))
    history = state.get("history", [])
    planner_notes = state.get("planner_notes", "")

    # Build history string for the prompt
    history_str = ""
    if history:
        history_str = "Recent conversation:\n" + "\n".join(
            f"{'User' if m.get('sender') == 'user' else 'JARVIS'}: {m.get('text', '')}"
            for m in history[-6:]
        )

    # Check for errors in planner results that weren't caught by tool_executor
    planner_errors = []
    for r in planner_results:
        if r.get("error"):
            planner_errors.append(f"[{r['planner']}] {r['error']}")

    # If aggregator already set an error response (all planners errored), use it
    error_response = state.get("response", "")
    if error_response and planner_errors and not tool_results:
        final_response = error_response
    else:
        # Build tool_results string from actual execution
        tool_results_str = "None (no actions executed)"
        if tool_results:
            executed = [r for r in tool_results if r.startswith("[")]
            if executed:
                tool_results_str = "\n".join(executed)
            else:
                tool_results_str = "\n".join(tool_results)

        # Build actions summary
        action_summary = ""
        if actions:
            completed_ok = [a for a in actions if a.get("_executed") and a.get("_success", True)]
            failed = [a for a in actions if a.get("_executed") and not a.get("_success", True)]
            pending = [a for a in actions if not a.get("_executed")]
            
            parts = []
            for a in completed_ok:
                parts.append(f"[SUCCESS] {a.get('type')} = {a.get('_result', 'completed')}")
            for a in failed:
                parts.append(f"[FAILED] {a.get('type')} = {a.get('_result', 'error')}")
            for a in pending:
                parts.append(f"[PENDING] {a.get('type')}")
            action_summary = " | ".join(parts) if parts else "none"

        prompt = RESPONDER_PROMPT.format(
            user_input=user_input,
            intent_category=intent,
            planner_notes=planner_notes or "No plan recorded",
            tool_results=action_summary,
            memory=memory,
            user_name=user_name,
            history=history_str,
        )

        try:
            llm = registry.get("responder")
            response = llm.invoke([
                {"role": "system", "content": "You are JARVIS, a friendly and capable AI assistant. Be concise. NEVER use greetings like Hello, Hi, or Good morning."},
                {"role": "user", "content": prompt},
            ])
            final_response = response.content if hasattr(response, 'content') else str(response)
        except Exception:
            # Fallback: construct response from actual execution results
            if tool_results:
                # Categorize each result line
                successes = []
                failures = []
                for r in tool_results:
                    if not r.startswith("["):
                        continue
                    if "Error:" in r or "Failed" in r or "not initialized" in r:
                        failures.append(r)
                    else:
                        successes.append(r)
                
                parts = []
                if successes:
                    parts.append("Done. " + " ".join(s.split(' ', 1)[1] if ' ' in s else s for s in successes))
                if failures:
                    parts.append("I ran into issues: " + " ".join(f for f in failures))
                
                if failures and not successes:
                    final_response = f"I wasn't able to complete that, {user_name}. " + " ".join(parts)
                elif successes and failures:
                    final_response = f"Partially done, {user_name}. " + " ".join(parts)
                else:
                    final_response = f"Done, {user_name}. " + " ".join(parts)
            elif planner_errors:
                final_response = f"I encountered an issue with that request, {user_name}. The planners were unable to process it fully."
            else:
                final_response = f"At your service, {user_name}."

    state["response"] = final_response

    # Save conversation history
    try:
        save_conversation("user", user_input)
        save_conversation("assistant", final_response)
    except Exception:
        pass

    state["current_node"] = "done"
    return state