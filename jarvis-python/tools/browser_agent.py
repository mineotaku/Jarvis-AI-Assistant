import os
import sys
import subprocess
import time
import queue
import threading
import urllib.parse
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None
import webbrowser


class BrowserWorker:
    def __init__(self):
        self.q = queue.Queue()
        self._running = True
        self.t = threading.Thread(target=self._run_loop, daemon=True)
        self.t.start()

    def stop(self):
        self._running = False

    def _run_loop(self):
        while self._running:
            try:
                func, args, kwargs, result_queue = self.q.get(timeout=1)
            except queue.Empty:
                continue
            try:
                res = func(*args, **kwargs)
                result_queue.put((True, res))
            except Exception as e:
                result_queue.put((False, e))
            self.q.task_done()

    def run_in_thread(self, func, *args, **kwargs):
        res_q = queue.Queue()
        self.q.put((func, args, kwargs, res_q))
        success, val = res_q.get(timeout=30)
        if success:
            return val
        else:
            raise val


class BrowserAgent:
    def __init__(self):
        self.pw = None
        self.browser = None
        self.context = None
        self.page = None
        self.init_error = None
        self._lock = threading.Lock()
        self.worker = BrowserWorker()

    def start(self):
        with self._lock:
            try:
                return self.worker.run_in_thread(self._start_internal)
            except Exception as e:
                self.init_error = str(e)
                return False

    def _start_internal(self):
        if self.page:
            return True

        if not sync_playwright:
            raise Exception("Playwright module not found or import failed.")

        try:
            self._launch_internal()
            return True
        except Exception as e:
            if "playwright install" in str(e).lower() or "not found" in str(e).lower():
                print("[BROWSER] Playwright browser binaries missing. Auto-installing Chromium...")
                try:
                    env_dir = Path(__file__).resolve().parent.parent.parent / "jarvis_env"
                    playwright_bin = env_dir / "Scripts" / "playwright.exe"
                    if playwright_bin.exists():
                        subprocess.run([str(playwright_bin), "install", "chromium"], capture_output=True, text=True, timeout=90)
                    else:
                        subprocess.run(["playwright", "install", "chromium"], shell=True, capture_output=True, text=True, timeout=90)
                    self._launch_internal()
                    return True
                except Exception as ex:
                    raise Exception(f"Launch error: {e}. Auto-install failed: {ex}")
            raise e

    def _launch_internal(self):
        self.pw = sync_playwright().start()

        user_profile_dir = os.environ.get("LOCALAPPDATA", "")
        default_user_data_dir = os.path.join(user_profile_dir, "Google", "Chrome", "User Data") if user_profile_dir else ""
        fallback_user_data_dir = str(Path(__file__).resolve().parent.parent / "memory" / "chrome_profile")

        # 1. Try to connect to an already running debug-enabled Chrome first
        try:
            self.browser = self.pw.chromium.connect_over_cdp("http://localhost:9222")
            if self.browser.contexts:
                self.context = self.browser.contexts[0]
                self.page = self.context.pages[0] if self.context.pages else self.context.new_page()
                print("[BROWSER] Connected to running Chrome instance via CDP.")
                return
        except Exception:
            pass

        # 2. Try to launch Chrome using the default User Data directory
        if default_user_data_dir and os.path.isdir(default_user_data_dir):
            try:
                self.context = self.pw.chromium.launch_persistent_context(
                    user_data_dir=default_user_data_dir,
                    channel="chrome",
                    headless=False,
                    args=["--start-maximized", "--disable-notifications"],
                    no_viewport=True
                )
                self.page = self.context.pages[0] if self.context.pages else self.context.new_page()
                print("[BROWSER] Launched Chrome using default profile.")
                return
            except Exception as e:
                print(f"[BROWSER] Failed to launch with default profile (possibly in use): {e}")

        # 3. Fallback to the dedicated profile
        print("[BROWSER] Launching fallback Chrome with dedicated profile...")
        self.context = self.pw.chromium.launch_persistent_context(
            user_data_dir=fallback_user_data_dir,
            channel="chrome",
            headless=False,
            args=["--start-maximized", "--disable-notifications"],
            no_viewport=True
        )
        self.page = self.context.pages[0] if self.context.pages else self.context.new_page()

    def stop(self):
        try:
            with self._lock:
                self.worker.run_in_thread(self._stop_internal)
        except Exception:
            pass
        self.worker.stop()

    def _stop_internal(self):
        try:
            if self.context:
                self.context.close()
            if self.browser:
                self.browser.close()
            if self.pw:
                self.pw.stop()
        except Exception:
            pass
        self.pw = None
        self.browser = None
        self.context = None
        self.page = None

    def navigate(self, url):
        try:
            return self.worker.run_in_thread(self._navigate_internal, url)
        except Exception as e:
            return False, f"Navigation failed: {e}"

    def _navigate_internal(self, url):
        if not self._start_internal():
            return False, f"Playwright browser was unable to initialize: {self.init_error}"
        try:
            if not url.startswith("http://") and not url.startswith("https://"):
                url = "https://" + url
            self.page.goto(url, wait_until="load", timeout=20000)
            return True, f"Navigated browser to: {url}"
        except Exception as e:
            return False, f"Navigation failed: {e}"

    def click_element(self, selector):
        try:
            return self.worker.run_in_thread(self._click_element_internal, selector)
        except Exception as e:
            return False, f"Click failed: {e}"

    def _click_element_internal(self, selector):
        if not self.page:
            return False, "Browser not running."
        try:
            self.page.click(selector, timeout=5000)
            return True, f"Clicked element: {selector}"
        except Exception as e:
            return False, f"Click failed: {e}"

    def fill_input(self, selector, text):
        try:
            return self.worker.run_in_thread(self._fill_input_internal, selector, text)
        except Exception as e:
            return False, f"Filling input failed: {e}"

    def _fill_input_internal(self, selector, text):
        if not self.page:
            return False, "Browser not running."
        try:
            self.page.fill(selector, text, timeout=5000)
            return True, f"Filled input {selector} with '{text}'"
        except Exception as e:
            return False, f"Filling input failed: {e}"

    def press_key(self, key):
        try:
            return self.worker.run_in_thread(self._press_key_internal, key)
        except Exception as e:
            return False, f"Keypress failed: {e}"

    def _press_key_internal(self, key):
        if not self.page:
            return False, "Browser not running."
        try:
            self.page.keyboard.press(key)
            return True, f"Pressed browser key: {key}"
        except Exception as e:
            return False, f"Keypress failed: {e}"

    def search_youtube_and_play(self, query):
        try:
            return self.worker.run_in_thread(self._search_youtube_and_play_internal, query)
        except Exception as e:
            return False, f"YouTube automation failed: {e}"

    def _search_youtube_and_play_internal(self, query):
        def ultimate_fallback():
            fallback_url = f"https://www.youtube.com/results?search_query={urllib.parse.quote(query)}"
            if hasattr(os, "startfile"):
                os.startfile(fallback_url)
            else:
                webbrowser.open(fallback_url)
            return True, f"Opened default browser to YouTube search for: '{query}' (Automation unavailable)"

        if not self._start_internal():
            try:
                return ultimate_fallback()
            except Exception as e:
                return False, f"Browser is not initialized: {self.init_error}. Fallback failed: {e}"

        try:
            self.page.goto("https://www.youtube.com", wait_until="load", timeout=20000)
            
            # Handle cookie consent dialog (often blocks input in EU/headless profiles)
            try:
                # Click 'Accept all' or 'Reject all' if visible
                for btn_text in ["Accept all", "Reject all", "I agree"]:
                    btn = self.page.locator(f"button:has-text('{btn_text}')").first
                    if btn.is_visible():
                        btn.click()
                        time.sleep(1)
                        break
            except Exception:
                pass
                
            self.page.wait_for_selector("input[name='search_query']", timeout=10000)
            self.page.fill("input[name='search_query']", query)
            self.page.keyboard.press("Enter")
            self.page.wait_for_selector("ytd-video-renderer", timeout=10000)
            self.page.click("ytd-video-renderer #video-title", timeout=5000)
            time.sleep(2)
            return True, f"Successfully searching YouTube for '{query}' and playing first video."
        except Exception as e:
            try:
                # Fallback: direct URL search
                search_url = f"https://www.youtube.com/results?search_query={urllib.parse.quote(query)}"
                self.page.goto(search_url)
                
                # Handle cookie consent again just in case
                try:
                    for btn_text in ["Accept all", "Reject all", "I agree"]:
                        btn = self.page.locator(f"button:has-text('{btn_text}')").first
                        if btn.is_visible():
                            btn.click()
                            time.sleep(1)
                            break
                except Exception:
                    pass
                    
                self.page.wait_for_selector("ytd-video-renderer", timeout=10000)
                self.page.click("ytd-video-renderer #video-title", timeout=5000)
                return True, f"Played video via search URL fallback for: '{query}'"
            except Exception as ex:
                # Ultimate fallback: open in default OS browser
                try:
                    return ultimate_fallback()
                except Exception as final_e:
                    return False, f"Failed to automate YouTube: {e}. Fallback failed: {ex}. Ultimate fallback failed: {final_e}"

    def search_google(self, query):
        try:
            return self.worker.run_in_thread(self._search_google_internal, query)
        except Exception as e:
            return False, f"Google search failed: {e}"

    def _search_google_internal(self, query):
        if not self._start_internal():
            return False, f"Browser is not initialized: {self.init_error}"
        try:
            self.page.goto(f"https://www.google.com/search?q={urllib.parse.quote(query)}")
            self.page.wait_for_selector("h3", timeout=10000)
            elements = self.page.query_selector_all("div.g")[:3]
            results = []
            for el in elements:
                title_el = el.query_selector("h3")
                link_el = el.query_selector("a")
                snippet_el = el.query_selector("div.VwiC3b")
                
                title = title_el.inner_text() if title_el else ""
                url = link_el.get_attribute("href") if link_el else ""
                snippet = snippet_el.inner_text() if snippet_el else ""
                
                if title:
                    results.append(f"Title: {title}\nLink: {url}\nSnippet: {snippet}\n")
            
            return True, "\n".join(results)
        except Exception as e:
            return False, f"Google search failed: {e}"


# Global instance - lazy init to avoid side effects on import
_browser_instance: BrowserAgent | None = None

def get_browser_agent() -> BrowserAgent:
    global _browser_instance
    if _browser_instance is None:
        _browser_instance = BrowserAgent()
    return _browser_instance

# Backward-compatible alias
browser_agent = get_browser_agent()
