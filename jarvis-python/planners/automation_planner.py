import re
from state import JarvisState, PlannerResult
from planners.base import BasePlanner, extract_json
from datetime import datetime, timedelta

def _normalize_time_arg(time_str: str, current_time_str: str) -> str:
    """Convert relative/natural time strings to ISO format the scheduler accepts."""
    if not time_str:
        return ""
    s = time_str.strip().lower()
    
    # Already ISO? Pass through
    try:
        datetime.fromisoformat(s)
        return time_str
    except ValueError:
        pass
    
    now = datetime.now()
    
    # "in X minutes/hours/days/seconds" — allow text numbers
    m = re.match(r"(?:in\s+)?(\w+)\s+(second|sec|minute|min|hour|hr|day|week|wk)s?", s)
    if m:
        word_to_num = {"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,
                       "seven":7,"eight":8,"nine":9,"ten":10,"eleven":11,"twelve":12,
                       "thirteen":13,"fourteen":14,"fifteen":15,"sixteen":16,
                       "seventeen":17,"eighteen":18,"nineteen":19,"twenty":20,
                       "thirty":30,"forty":40,"fifty":50,"sixty":60,
                       "an":1,"a":1,"couple":2,"few":3,"several":3}
        val = word_to_num.get(m.group(1), None)
        if val is None and m.group(1).isdigit():
            val = int(m.group(1))
        if val is None:
            return time_str  # give up, let scheduler fail with the original
        unit = m.group(2)
        if unit.startswith("sec"):
            delta = timedelta(seconds=val)
        elif unit.startswith("min"):
            delta = timedelta(minutes=val)
        elif unit.startswith("hour") or unit.startswith("hr"):
            delta = timedelta(hours=val)
        elif unit.startswith("day"):
            delta = timedelta(days=val)
        elif unit.startswith("wk") or unit.startswith("week"):
            delta = timedelta(weeks=val)
        else:
            delta = timedelta(seconds=0)
        return (now + delta).isoformat()
    
    # "tomorrow at HH:MM"
    m = re.match(r"tomorrow\s+at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?", s)
    if m:
        try:
            hour = int(m.group(1))
            minute = int(m.group(2)) if m.group(2) else 0
            ampm = m.group(3)
            if ampm == "pm" and hour < 12:
                hour += 12
            if ampm == "am" and hour == 12:
                hour = 0
            tomorrow = now + timedelta(days=1)
            target = tomorrow.replace(hour=hour, minute=minute, second=0, microsecond=0)
            return target.isoformat()
        except:
            pass
    
    return time_str

SYSTEM_PROMPT = """You are JARVIS — an automation and scheduling specialist.
You help the user schedule reminders, routines, and recurring cron jobs.

Current date and time: {current_time}

Available tools:
- add_reminder(message, time): Schedule a one-shot reminder at a specific ISO format datetime string (e.g. "2026-07-18T22:30:00"). Calculate the exact target datetime based on current time and the relative offset requested (e.g. "in 5 minutes").
- add_recurring(message, cron): Schedule a recurring cron job reminder. The cron expression has 5 fields: minute, hour, day, month, day_of_week (e.g. "0 9 * * *" for daily at 9am).
- list_reminders(): List all scheduled active reminders.
- cancel_reminder(job_id): Cancel a reminder by its ID.

Return a JSON object:
{{
    "plan": "What you'll do",
    "tool_calls": [{{"tool": "tool_name", "args": {{...}}}}],
    "response": "What to tell the user"
}}"""


class AutomationPlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("automation", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        current_time = datetime.now().isoformat()
        sys_prompt = SYSTEM_PROMPT.format(current_time=current_time)

        prompt = f"""User request: "{state['user_input']}"
Active contact: {state['active_contact']}

Determine the scheduling and reminder operations to perform. Return strictly valid JSON."""

        try:
            response = self.llm.invoke([
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": prompt},
            ])
            content = response.content if hasattr(response, 'content') else str(response)
            parsed = extract_json(content)
            if not parsed or not parsed.get("tool_calls"):
                # Heuristic fallback: try to extract reminder intent from raw user input
                user_input = state["user_input"].lower()
                if "remind" in user_input:
                    # "remind me to <message> in <time>"
                    m = re.search(r"remind(?:er)?\s+(?:me\s+)?(?:to\s+)?(.+?)\s+in\s+(\d+)\s*(minute|min|hour|hr|day|second|sec)s?", user_input)
                    if m:
                        parsed = {
                            "tool_calls": [{
                                "tool": "add_reminder",
                                "args": {"message": m.group(1).strip(), "time": f"in {m.group(2)} {m.group(3)}s"}
                            }],
                            "plan": "Scheduled reminder via regex fallback",
                            "response": ""
                        }
                    else:
                        parsed = {"tool_calls": [], "response": "", "plan": ""}
                else:
                    parsed = {"tool_calls": [], "response": "", "plan": ""}

            actions = []
            for tc in parsed.get("tool_calls", []):
                tool = tc.get("tool", "")
                args = tc.get("args", {})
                if tool == "add_reminder":
                    raw_time = args.get("time", "")
                    normalized_time = _normalize_time_arg(raw_time, current_time)
                    actions.append({
                        "type": "add_reminder",
                        "payload": {
                            "message": args.get("message", ""),
                            "time": normalized_time
                        }
                    })
                elif tool == "add_recurring":
                    actions.append({
                        "type": "add_recurring",
                        "payload": {
                            "message": args.get("message", ""),
                            "cron": args.get("cron", "")
                        }
                    })
                elif tool == "list_reminders":
                    actions.append({
                        "type": "list_reminders",
                        "payload": {}
                    })
                elif tool == "cancel_reminder":
                    actions.append({
                        "type": "cancel_reminder",
                        "payload": {
                            "job_id": args.get("job_id", "")
                        }
                    })

            return {
                "planner": "automation",
                "response": parsed.get("response", ""),
                "actions": actions,
                "tool_results": [f"[automation] {parsed.get('plan', '')}"],
                "error": None,
            }
        except Exception as e:
            return {"planner": "automation", "response": "", "actions": [], "tool_results": [], "error": str(e)}
