import json
from state import JarvisState, PlannerResult
from planners.base import BasePlanner, extract_json
from models import registry
from tools.contacts import contacts_registry

class MessagingPlanner(BasePlanner):
    def __init__(self, llm):
        super().__init__("messaging", llm)

    def execute(self, state: JarvisState) -> PlannerResult:
        user_input = state.get("user_input", "")
        history = state.get("history", [])
        active_contact = state.get("active_contact", "")
        
        history_str = ""
        if history:
            history_str = "Conversation Context:\n" + "\n".join(
                f"{'User' if m.get('sender') == 'user' else 'JARVIS'}: {m.get('text', '')}"
                for m in history[-4:]
            ) + "\n"

        prompt = f"""You are JARVIS, an AI assistant responsible for sending emails and messages.
Your task is to analyze the user's request and construct the appropriate tool call to send the message.

Available tools:
1. `send_email(to_address: str, subject: str, body: str, attachment_paths: list[str])`
2. `send_whatsapp(phone_number: str, message: str, attachment_paths: list[str])`
   - Phone number MUST include the country code (e.g. +1234567890).
3. `send_telegram(username_or_phone: str, message: str, attachment_paths: list[str])`

If the user wants to send an email about a specific topic (e.g. "product return"), generate a polite, professional, and fully fleshed-out email body for them.

If the user mentions attaching a file, try to extract the absolute file path if they gave one. If they only gave a filename (like "receipt.pdf"), assume it is in their Downloads folder (e.g. "C:\\Users\\mineo\\Downloads\\receipt.pdf") or Desktop unless specified otherwise.

Output your response strictly as a JSON object matching this schema:
{{
  "response": "What you will say to the user (e.g. 'Sending the email to Amazon now.')",
  "tool_calls": [
    {{
      "name": "send_email | send_whatsapp | send_telegram",
      "arguments": {{
         // tool arguments here
      }}
    }}
  ]
}}

{history_str}
User request: "{user_input}"
Active contact (for reference resolution): {active_contact}
"""
        
        try:
            response = self._call_llm(
                system="You are JARVIS, an AI assistant responsible for sending emails and messages.",
                user=prompt
            )
            parsed = extract_json(response)
            if not parsed:
                return {
                    "planner": "messaging",
                    "response": "I couldn't parse the messaging instructions.",
                    "actions": [],
                    "tool_results": [],
                    "error": "Failed to extract JSON from LLM."
                }
                
            reply_text = parsed.get("response", "Executing messaging task.")
            tool_calls = parsed.get("tool_calls", [])
            actions = []
            results = []
            
            for tc in tool_calls:
                name = tc.get("name") or tc.get("tool")
                args = tc.get("arguments") or tc.get("args", {})
                
                # Contact Resolution
                if name == "send_email":
                    resolved = contacts_registry.resolve_contact(args.get("to_address", ""))
                    if resolved and resolved.get("email"):
                        args["to_address"] = resolved["email"]
                elif name == "send_whatsapp":
                    resolved = contacts_registry.resolve_contact(args.get("phone_number", ""))
                    if resolved and resolved.get("phone"):
                        args["phone_number"] = resolved["phone"]
                elif name == "send_telegram":
                    resolved = contacts_registry.resolve_contact(args.get("username_or_phone", ""))
                    if resolved and resolved.get("telegram"):
                        args["username_or_phone"] = resolved["telegram"]
                    elif resolved and resolved.get("phone"):
                        args["username_or_phone"] = resolved["phone"]
                
                actions.append({
                    "type": name,
                    "payload": args,
                    "_executed": False
                })
                    
            return {
                "planner": "messaging",
                "response": reply_text,
                "actions": actions,
                "tool_results": [],
                "error": None
            }
            
        except Exception as e:
            return {
                "planner": "messaging",
                "response": "An error occurred while processing the messaging task.",
                "actions": [],
                "tool_results": [],
                "error": str(e)
            }
