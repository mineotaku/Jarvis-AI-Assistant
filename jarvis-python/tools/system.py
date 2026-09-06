import platform
import psutil
from datetime import datetime


def get_system_stats() -> dict:
    return {
        "cpu": psutil.cpu_percent(interval=0.1),
        "ram": psutil.virtual_memory().percent,
        "platform": platform.system(),
        "hostname": platform.node(),
        "time": datetime.now().isoformat(),
    }


def run_command(command: str) -> str:
    import subprocess
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=10, shell=True)
        output = result.stdout.strip() or result.stderr.strip()
        return output or "Command completed with no output."
    except subprocess.TimeoutExpired:
        return "Command timed out after 10 seconds."
    except Exception as e:
        return f"Error running command: {e}"


def open_real_app(app_name: str) -> str:
    import subprocess
    import re
    try:
        # Resolve common shortcuts
        cmd = app_name.lower().strip()
        # Sanitize app name to prevent command injection
        safe_name = re.sub(r'[^\w\s\-.]', '', cmd)
        safe_name = safe_name.strip()
        if not safe_name:
            return f"Invalid app name: '{app_name}'"
        if safe_name == "chrome":
            exec_cmd = ["cmd", "/c", "start", "chrome"]
        elif safe_name in ["notepad", "note"]:
            exec_cmd = ["notepad"]
        elif safe_name in ["calculator", "calc"]:
            exec_cmd = ["calc"]
        elif safe_name in ["paint", "mspaint"]:
            exec_cmd = ["mspaint"]
        elif safe_name in ["explorer", "file explorer"]:
            exec_cmd = ["explorer"]
        elif safe_name in ["taskmgr", "task manager"]:
            exec_cmd = ["taskmgr"]
        else:
            exec_cmd = ["cmd", "/c", "start", "", safe_name]
            
        subprocess.Popen(exec_cmd)
        return f"Successfully opened {app_name} on Windows."
    except Exception as e:
        return f"Failed to open {app_name}: {e}"


def control_system(action: str) -> str:
    import subprocess
    import os
    action = action.lower().strip()
    try:
        if action == "lock":
            subprocess.Popen(["rundll32.exe", "user32.dll,LockWorkStation"])
            return "Locked the Windows PC."
        elif action == "volume_up":
            subprocess.run(["powershell", "-Command", "(New-Object -ComObject Wscript.Shell).SendKeys([char]175)"])
            return "Increased system volume."
        elif action == "volume_down":
            subprocess.run(["powershell", "-Command", "(New-Object -ComObject Wscript.Shell).SendKeys([char]174)"])
            return "Decreased system volume."
        elif action == "shutdown":
            subprocess.Popen(["shutdown", "/s", "/t", "0"])
            return "Initiated system shutdown."
        elif action == "restart":
            subprocess.Popen(["shutdown", "/r", "/t", "0"])
            return "Initiated system restart."
        elif action == "minimize_all":
            subprocess.run(["powershell", "-Command", "(New-Object -comObject Shell.Application).MinimizeAll()"])
            return "Minimized all windows."
        elif action == "close_all":
            subprocess.run(["powershell", "-Command", "Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.CloseMainWindow() }"])
            return "Sent close signal to all open applications."
        elif action == "mute":
            subprocess.run(["powershell", "-Command", "(New-Object -ComObject Wscript.Shell).SendKeys([char]173)"])
            return "Toggled system mute."
        elif action == "screenshot":
            # Save screenshot to User's Pictures directory
            pic_dir = os.path.expanduser("~/Pictures")
            if not os.path.exists(pic_dir):
                pic_dir = "."
            filename = os.path.join(pic_dir, f"screenshot_{int(datetime.now().timestamp())}.png")
            # Use pyautogui for screenshot instead of deprecated PowerShell
            import pyautogui
            try:
                screenshot = pyautogui.screenshot()
                screenshot.save(filename)
                return f"Captured screenshot and saved to: {filename}"
            except Exception as e:
                return f"Screenshot failed: {e}"
        else:
            return f"Unknown system control action: {action}"
    except Exception as e:
        return f"Error executing system control {action}: {e}"
