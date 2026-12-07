import sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parent))

from state import initial_state
from nodes.aggregator import aggregator_node
from nodes.responder import responder_node
from nodes.tool_executor import tool_executor_node

print("=" * 70)
print("END-TO-END PIPELINE TEST: Premature Confirmation Bug Fix")
print("=" * 70)
print()

# ── Test 1: open notepad with SystemPlanner producing an action ──
# Note: simulate that actual execution succeeded with a "Successfully launched
# notepad" message. This proves the responder uses the actual tool result,
# not the planner's stale "task completed" prediction.

state = initial_state()
state["user_input"] = "open notepad"
state["intent_category"] = "system"
state["required_planners"] = ["system"]
state["planner_results"] = [
    {
        "planner": "system",
        "response": "",  # Empty (planner no longer pre-claims completion)
        "actions": [{"type": "open_app", "payload": {"appId": "notepad"}}],
        "tool_results": ["[system] plan: launch notepad"],
        "error": None,
    }
]
aggregator_node(state)
print("After aggregator:")
print("  state['response']:", repr(state["response"]))
print("  state['planner_notes']:", repr(state["planner_notes"]))
print("  state['actions']:", state["actions"])
print("  Expected: state['response'] == '' (no premature 'completed' message)")
assert state["response"] == "", f"FAIL: response should be empty, got {state['response']!r}"
print("  PASS: no premature response set")
print()

with patch.dict("nodes.tool_executor.TOOL_REGISTRY", {"launch_app": lambda **kwargs: "Successfully launched notepad"}):
    tool_executor_node(state)
print("After tool_executor:")
print("  state['tool_results']:", state["tool_results"])
# Check the action is marked executed
assert state["actions"][0].get("_executed") is True, "FAIL: action not marked executed"
assert state["actions"][0].get("_result"), "FAIL: action has no _result"
print("  PASS: action marked _executed with _result")
print()

responder_node(state)
print("After responder:")
print("  state['response']:", repr(state["response"]))
print()
# The responder should now reference actual execution, NOT pre-claim completion
assert "Task completed" not in state["response"] or state["response"] == "", "FAIL: responder used stale fallback"
print("  PASS: responder did not use stale 'Task completed' fallback")
print()

# ── Test 2: chat command (no actions) ──
state2 = initial_state()
state2["user_input"] = "hello jarvis"
state2["intent_category"] = "chat"
state2["required_planners"] = ["chat"]
state2["planner_results"] = [
    {"planner": "chat", "response": "Good day, Sir. How may I assist?", "actions": [], "tool_results": [], "error": None}
]
aggregator_node(state2)
print("Test 2 - chat with planner response:")
print("  planner_notes:", repr(state2["planner_notes"]))
# For chat (no actions), the planner response is still useful as planner_notes
tool_executor_node(state2)  # no actions to execute
responder_node(state2)
assert state2["response"] == state2["planner_notes"]
print("  Final response:", repr(state2["response"]))
print()

# ── Test 3: error scenario - tool_executor fails ──
state3 = initial_state()
state3["user_input"] = "open nonexistentapp"
state3["intent_category"] = "system"
state3["required_planners"] = ["system"]
state3["planner_results"] = [
    {
        "planner": "system",
        "response": "",
        "actions": [{"type": "open_app", "payload": {"appId": "nonexistentapp123"}},
                     {"type": "delete_file", "payload": {"filename": "important.txt"}}],
        "tool_results": ["[system] plan: launch nonexistentapp"],
        "error": None,
    }
]
aggregator_node(state3)
with patch("nodes.tool_executor._execute_single_action", return_value=(False, "", "Action failed")):
    tool_executor_node(state3)
print("Test 3 - error scenario:")
print("  tool_results:", state3["tool_results"])
# Verify the delete_file actually executed (or attempted to)
print("  actions state:")
for a in state3["actions"]:
    print(f"    {a.get('type')}: _executed={a.get('_executed')}, _result={a.get('_result')!r}")
responder_node(state3)
print("  Final response:", repr(state3["response"]))
print("  Expected: response should NOT say 'task completed' since app failed to launch")
assert state3["response"].count("Failed:") == 2, "FAIL: responder claimed task completed despite errors"
print("  PASS: responder did not falsely claim task completion")
print()

print("=" * 70)
print("ALL END-TO-END TESTS PASSED")
print("=" * 70)
