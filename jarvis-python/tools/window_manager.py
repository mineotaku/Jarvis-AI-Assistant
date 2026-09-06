import time
import pyautogui

try:
    import pygetwindow as gw
except ImportError:
    gw = None

class WindowManager:
    def __init__(self):
        pass

    def list_windows(self):
        """Returns list of active window titles"""
        if not gw:
            return []
        try:
            return [w.title for w in gw.getAllWindows() if w.title and w.visible]
        except Exception:
            return []

    def find_window(self, query):
        """Find window by title using strict matching priorities.

        Smart app-name detection: users often say "minimize Chrome" but the actual
        window title is "Some Tab - Google Chrome". So we boost matching for known
        app display names whose window titles typically contain the app name as a
        SUFFIX or SUBSTRING."""
        if not gw:
            return None
        query = query.lower().strip()
        if not query:
            return None
        try:
            windows = gw.getAllWindows()
            visible_windows = [w for w in windows if w.title and w.visible]

            # Build a query list that ALSO includes common english variants
            query_variants = {query}
            # Common app-name expansions — when user says "chrome" they likely mean Chrome browser windows
            app_expansions = {
                "chrome": ["google chrome", "chrome"],
                "google chrome": ["google chrome", "chrome"],
                "edge": ["microsoft edge", "edge"],
                "firefox": ["mozilla firefox", "firefox"],
                "brave": ["brave"],
                "vscode": ["visual studio code", "vs code", "code"],
                "vs code": ["visual studio code", "vs code", "code"],
                "code": ["visual studio code", "vs code", "code"],
                "notepad": ["notepad"],
                "explorer": ["file explorer", "windows explorer", "explorer"],
                "file explorer": ["file explorer", "windows explorer"],
                "cmd": ["command prompt", "cmd"],
                "command prompt": ["command prompt"],
                "powershell": ["powershell"],
                "terminal": ["windows terminal", "powershell", "command prompt"],
                "word": ["word", "microsoft word"],
                "excel": ["excel", "microsoft excel"],
                "discord": ["discord"],
                "spotify": ["spotify"],
                "telegram": ["telegram"],
                "vs code insiders": ["visual studio code - insiders", "vs code insiders"],
            }
            if query in app_expansions:
                for v in app_expansions[query]:
                    query_variants.add(v)

            # Priority 1: Exact match on any variant
            for q in query_variants:
                for w in visible_windows:
                    if w.title.lower().strip() == q:
                        return w

            # Priority 2: Window title starts with any variant
            for q in query_variants:
                for w in visible_windows:
                    if w.title.lower().startswith(q):
                        return w

            # Priority 3: Window title ENDS with any variant (handles "Some Tab - Google Chrome")
            for q in query_variants:
                for w in visible_windows:
                    if w.title.lower().endswith(q):
                        return w

            # Priority 4: Word boundary match on any variant
            import re
            for q in query_variants:
                for w in visible_windows:
                    try:
                        if re.search(r'\b' + re.escape(q) + r'\b', w.title.lower()):
                            return w
                    except re.error:
                        continue

            # Priority 5: Loose substring match on any variant
            for q in query_variants:
                for w in visible_windows:
                    if q in w.title.lower():
                        return w

            return None
        except Exception:
            return None

    def focus_window(self, title_query):
        """Brings a window to the front"""
        w = self.find_window(title_query)
        if not w:
            return False, f"Could not find window matching: '{title_query}'"
        try:
            if hasattr(w, 'isMinimized') and w.isMinimized:
                w.restore()
            if hasattr(w, 'activate'):
                w.activate()
            return True, f"Focused window: '{w.title}'"
        except Exception as e:
            return False, f"Failed to focus window: {e}"

    def minimize_window(self, title_query):
        w = self.find_window(title_query)
        if not w:
            return False, f"Could not find window matching: '{title_query}'"
        try:
            w.minimize()
            return True, f"Minimized window: '{w.title}'"
        except Exception as e:
            return False, f"Failed to minimize window: {e}"

    def maximize_window(self, title_query):
        w = self.find_window(title_query)
        if not w:
            return False, f"Could not find window matching: '{title_query}'"
        try:
            w.maximize()
            return True, f"Maximized window: '{w.title}'"
        except Exception as e:
            return False, f"Failed to maximize window: {e}"

    def close_window(self, title_query):
        w = self.find_window(title_query)
        if not w:
            return False, f"Could not find window matching: '{title_query}'"
        try:
            w.close()
            return True, f"Closed window: '{w.title}'"
        except Exception as e:
            return False, f"Failed to close window: {e}"

    def snap_left(self, title_query):
        """Snaps window to the left half of the screen"""
        w = self.find_window(title_query)
        if not w:
            return False, f"Could not find window matching: '{title_query}'"
        try:
            if hasattr(w, 'isMinimized') and w.isMinimized:
                w.restore()
            if hasattr(w, 'activate'):
                w.activate()
            time.sleep(0.1)
            pyautogui.hotkey('win', 'left')
            return True, f"Snapped window '{w.title}' to the left"
        except Exception as e:
            return False, f"Failed to snap window left: {e}"

    def snap_right(self, title_query):
        """Snaps window to the right half of the screen"""
        w = self.find_window(title_query)
        if not w:
            return False, f"Could not find window matching: '{title_query}'"
        try:
            if hasattr(w, 'isMinimized') and w.isMinimized:
                w.restore()
            if hasattr(w, 'activate'):
                w.activate()
            time.sleep(0.1)
            pyautogui.hotkey('win', 'right')
            return True, f"Snapped window '{w.title}' to the right"
        except Exception as e:
            return False, f"Failed to snap window right: {e}"

    def split_screen(self, title_query1, title_query2):
        """Snaps window 1 left and window 2 right to create split screen"""
        res1, msg1 = self.snap_left(title_query1)
        if not res1:
            return False, msg1
        time.sleep(0.5)
        # Snap right window 2
        res2, msg2 = self.snap_right(title_query2)
        if not res2:
            return False, f"Window 1 snapped left, but window 2 right snap failed: {msg2}"
        return True, f"Successfully split screen between '{title_query1}' and '{title_query2}'"

# Global instance
window_manager = WindowManager()
