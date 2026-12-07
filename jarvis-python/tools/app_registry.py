import os
import sys
import glob
import subprocess
import shutil
import json
import difflib
import re
import webbrowser
from urllib.parse import urlsplit
from memory.store import get_app_website, save_app_website
from pathlib import Path

WEB_APPS = {
    "chatgpt": "https://chatgpt.com/", "chat gpt": "https://chatgpt.com/",
    "spotify": "https://open.spotify.com/", "youtube": "https://www.youtube.com/",
    "gmail": "https://mail.google.com/", "discord": "https://discord.com/app",
    "whatsapp": "https://web.whatsapp.com/", "instagram": "https://www.instagram.com/",
    "google docs": "https://docs.google.com/", "figma": "https://www.figma.com/",
    "notion": "https://www.notion.so/", "github": "https://github.com/",
}


def app_key(name):
    return " ".join(name.casefold().split())


def website_url(value):
    value = value.strip()
    if not value or re.search(r"[\s\\\x00-\x1f]", value):
        raise ValueError("Please give the website address.")
    url = value if "://" in value else "https://" + value
    parsed = urlsplit(url)
    if (parsed.scheme not in {"https", "http"} or parsed.username is not None
            or not re.fullmatch(r"(?:[a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+", parsed.hostname or "")):
        raise ValueError("Please give an HTTP or HTTPS website address.")
    return url


class AppRegistry:
    def __init__(self):
        self.apps = {}
        self.build_index()

    def build_index(self):
        """Scans common Windows application install locations and start menu shortcuts"""
        self.apps = {}

        # 1. Start Menu locations
        start_menus = [
            Path(os.environ.get("ProgramData", "C:/ProgramData")) / "Microsoft/Windows/Start Menu/Programs",
            Path(os.environ.get("APPDATA", "")) / "Microsoft/Windows/Start Menu/Programs"
        ]

        for menu in start_menus:
            if menu.exists():
                for lnk in menu.rglob("*.lnk"):
                    name = lnk.stem.lower()
                    # Resolve shortcut target
                    self.apps[name] = str(lnk)

        # 2. Desktop shortcuts
        desktop = Path(os.path.expanduser("~/Desktop"))
        if desktop.exists():
            for lnk in desktop.glob("*.lnk"):
                name = lnk.stem.lower()
                self.apps[name] = str(lnk)

        # 3. Registry App Paths
        try:
            ps_cmd = [
                "powershell", "-NoProfile", "-Command",
                "Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*' | Select-Object -Property PSChildName, '(default)' | ConvertTo-Json"
            ]
            res = subprocess.run(ps_cmd, capture_output=True, text=True, timeout=5)
            if res.returncode == 0 and res.stdout.strip():
                try:
                    data = json.loads(res.stdout)
                    if isinstance(data, dict):
                        data = [data]
                    for entry in data:
                        raw_name = entry.get("PSChildName")
                        path = entry.get("(default)")
                        if raw_name and path:
                            name = raw_name.replace(".exe", "").lower()
                            path = path.strip('"')
                            if os.path.exists(path):
                                self.apps[name] = path
                except Exception:
                    pass
        except Exception:
            pass

        if sys.platform == "win32":
            try:
                listing = subprocess.run(
                    ["powershell", "-NoProfile", "-Command",
                     "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress"],
                    capture_output=True, encoding="utf-8-sig", timeout=8, check=True,
                )
                entries = json.loads(listing.stdout)
                for entry in entries if isinstance(entries, list) else [entries]:
                    if entry.get("Name") and entry.get("AppID"):
                        self.apps.setdefault(app_key(entry["Name"]), "shell:AppsFolder\\" + entry["AppID"])
            except (OSError, ValueError, subprocess.SubprocessError):
                pass

        # 4. Hardcoded known executables
        hardcoded_execs = {
            "character map": str(Path(os.environ.get("SystemRoot", "C:/Windows")) / "System32" / "charmap.exe"),
            "notepad": "C:/Windows/notepad.exe",
            "calc": "C:/Windows/System32/calc.exe",
            "cmd": "C:/Windows/System32/cmd.exe",
            "powershell": "C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",
            "explorer": "C:/Windows/explorer.exe",
            "chrome": "C:/Program Files/Google/Chrome/Application/chrome.exe",
            "edge": "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
            "mspaint": "C:/Windows/System32/mspaint.exe",
        }
        for name, path in hardcoded_execs.items():
            if os.path.exists(path):
                self.apps[name] = path

    def find_app(self, query):
        """Finds app using fuzzy matching with high cutoff. Returns (name, path) or None.

        Uses a high cutoff (0.8) to prevent false positives like 'instagram' -> 'telegram'.
        If no close match is found, returns None (caller should fallback to browser)."""
        query = query.lower().strip()
        if not query:
            return None

        # Direct match (exact key match)
        if query in self.apps:
            return query, self.apps[query]

        # Exact substring match — only match if query is fully contained in app name
        # or app name is fully decided by query (NOT both ways to avoid false matches)
        for name, path in self.apps.items():
            # Query fully contained in app name (e.g., "chrome" in "google chrome")
            if query in name:
                return name, path
            # App name fully contained in query (e.g., "calc" in "open calculator")
            if len(name) >= 4 and name in query:
                return name, path

        # Fuzzy match with HIGH cutoff to prevent false positives
        matches = difflib.get_close_matches(query, list(self.apps.keys()), n=1, cutoff=0.8)
        if matches:
            matched_name = matches[0]
            return matched_name, self.apps[matched_name]

        return None

    def open_website(self, name, address=""):
        key = app_key(name)
        saved = get_app_website(key)
        address = address or saved or WEB_APPS.get(key)
        if not address:
            return False, f"Which website should I use for {name}?", True
        try:
            url = website_url(address)
        except ValueError as error:
            return False, str(error), True
        if not webbrowser.open(url, new=2):
            return False, f"The browser could not open {url}.", False
        if saved != url:
            save_app_website(key, url)
        return True, f"Opened {name} in your browser.", False

    def launch_app(self, query):
        """Launches an app by name. Falls back to browser if app not found.

        Returns (success: bool, message: str, fallback_browser: bool)."""
        if get_app_website(app_key(query)):
            return self.open_website(query)
        # 1. Check if the window is already running and visible/minimized
        from tools.window_manager import window_manager
        focused, msg = window_manager.focus_window(query)
        if focused:
            return True, f"Application '{query}' is already open; focused existing window.", False

        # 2. Otherwise, search for the app locally and launch it
        result = self.find_app(query)
        if not result:
            # SAFETY: Do not fuzzy-match to a random unrelated app.
            # Instead, return a message suggesting the app is not installed.
            return False, f"I couldn't find {query} on this computer. Would you like to open it in your browser?", True

        name, path = result
        try:
            if path.startswith("shell:AppsFolder"):
                subprocess.Popen(["explorer.exe", path])
            elif sys.platform == "win32":
                os.startfile(path)
            else:
                subprocess.Popen([path], cwd=str(Path(path).parent))
            return True, f"Launched {name}", False
        except OSError as exc:
            return False, f"Failed to launch {name}: {exc}", False

    def close_app(self, query):
        """Kills process by strictly matching executable or app name."""
        query = query.lower().strip()
        # Find matching app path to get its executable filename
        result = self.find_app(query)
        
        proc_name = query
        if not proc_name.endswith(".exe"):
            proc_name += ".exe"
            
        process_base = query
        
        if result and result[1].lower().endswith(".exe"):
            proc_name = os.path.basename(result[1])
            process_base = proc_name.replace(".exe", "")

        try:
            # 1. Try to kill exact process name via taskkill
            res = subprocess.run(["taskkill", "/F", "/IM", proc_name], capture_output=True, text=True)
            if res.returncode == 0:
                return True, f"Successfully closed application process: {proc_name}"

            return False, f"Process {proc_name} is not currently running or could not be found."
        except Exception as e:
            return False, f"Error closing application: {e}"
            
    def install_app(self, app_name):
        """Install software via winget."""
        try:
            res = subprocess.run(["winget", "install", "--exact", "--id", app_name, "--accept-package-agreements", "--accept-source-agreements"], capture_output=True, text=True)
            if res.returncode == 0:
                return True, f"Successfully installed {app_name} via winget."
            
            # Fallback without exact ID
            res = subprocess.run(["winget", "install", app_name, "--accept-package-agreements", "--accept-source-agreements"], capture_output=True, text=True)
            if res.returncode == 0:
                return True, f"Successfully installed {app_name} via winget search."
            
            return False, f"Failed to install {app_name}. Winget output: {res.stderr or res.stdout}"
        except Exception as e:
            return False, f"Winget installation failed (is winget installed?): {e}"
            
    def uninstall_app(self, app_name):
        """Uninstall software via winget."""
        try:
            res = subprocess.run(["winget", "uninstall", app_name], capture_output=True, text=True)
            if res.returncode == 0:
                return True, f"Successfully uninstalled {app_name} via winget."
            return False, f"Failed to uninstall {app_name}. Winget output: {res.stderr or res.stdout}"
        except Exception as e:
            return False, f"Winget uninstallation failed: {e}"

# Global instance
registry = AppRegistry()