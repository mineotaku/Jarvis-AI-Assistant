import ctypes
import json
import sys


def confirm_desktop_action(action: str, details: dict) -> bool:
    if sys.platform != "win32":
        return False
    prompt = f"Allow {action}?\n\n{json.dumps(details, indent=2, ensure_ascii=False)}"
    # Yes/No, warning icon, No selected by default.
    return ctypes.windll.user32.MessageBoxW(None, prompt, "Jarvis action approval", 0x134) == 6
