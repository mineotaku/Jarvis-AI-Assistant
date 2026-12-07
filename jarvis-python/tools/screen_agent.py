import os
import re
import time
import base64
import io
import pyautogui
from PIL import ImageGrab
import requests

# Adjust PyAutoGUI settings for safe automation
pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.1

class ScreenAgent:
    def __init__(self, model_name: str = None):
        from config import VISION_MODEL, OPENAI_MODEL, OPENAI_API_KEY, LLM_PROVIDER, NVIDIA_BASE_URL
        self.openai = LLM_PROVIDER == "openai"
        self.api_key = OPENAI_API_KEY if self.openai else os.getenv("NVIDIA_API_KEY", "")
        self.model = model_name or (OPENAI_MODEL if self.openai else VISION_MODEL)
        self.base_url = ("https://api.openai.com" if self.openai else NVIDIA_BASE_URL.rstrip("/")) + "/v1/chat/completions"

    def capture_screen(self, save_path=None):
        """Captures full screen and optionally saves to disk"""
        try:
            screenshot = ImageGrab.grab()
            if save_path:
                screenshot.save(save_path)
            return screenshot
        except Exception as e:
            print(f"[SCREEN] Capture failed: {e}")
            return None

    def analyze_screen(self, instruction):
        """Captures screen, converts to base64, and asks NVIDIA NIM vision model to analyze it"""
        if not self.api_key:
            return "Vision analysis unavailable: configure the selected provider API key."

        screenshot = self.capture_screen()
        if not screenshot:
            return "Failed to grab screen snapshot."

        # Scale image down for faster transmission and API token bounds
        screenshot.thumbnail((1024, 768))
        buffered = io.BytesIO()
        screenshot.save(buffered, format="JPEG", quality=80)
        img_base64 = base64.b64encode(buffered.getvalue()).decode('utf-8')

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json"
        }

        payload = {
            "model": self.model,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": f"You are JARVIS. Analyze this Windows screen capture and help fulfill this request: '{instruction}'. If asked to find an element, return its approximate center coordinates (x, y) relative to the screen width (0-1000) and height (0-1000), formatted as COORDINATES: [x, y]. Keep your analysis concise."},
                        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{img_base64}"}}
                    ]
                }
            ],
            **({"max_completion_tokens": 2048} if self.openai else {"max_tokens": 2048, "temperature": 0.2})
        }

        try:
            res = requests.post(self.base_url, headers=headers, json=payload, timeout=15)
            if res.ok:
                data = res.json()
                return data["choices"][0]["message"]["content"]
            return f"Vision API error (Status {res.status_code}): {res.text}"
        except Exception as e:
            return f"Vision API request failed: {e}"

    # --- Low Level Input Automations ---
    def click_at(self, x, y, normalized=True):
        """Clicks at screen percentage coordinates (0-1000 scale) or direct pixels"""
        try:
            width, height = pyautogui.size()
            if normalized:
                px_x = int((x / 1000.0) * width)
                px_y = int((y / 1000.0) * height)
            else:
                px_x = int(x)
                px_y = int(y)

            px_x = max(0, min(px_x, width - 1))
            px_y = max(0, min(px_y, height - 1))

            pyautogui.moveTo(px_x, px_y, duration=0.3)
            pyautogui.click()
            return True, f"Clicked at coordinates ({px_x}, {px_y})"
        except Exception as e:
            return False, f"Click failed: {e}"

    def type_text(self, text, press_enter=False):
        """Types text using clipboard paste (fast & reliable) with pyautogui fallback"""
        try:
            try:
                import win32clipboard
                import win32con
            except ImportError:
                raise Exception("win32clipboard not available")
            
            # Copy text to clipboard
            win32clipboard.OpenClipboard()
            try:
                win32clipboard.EmptyClipboard()
                win32clipboard.SetClipboardText(text, win32con.CF_UNICODETEXT)
            finally:
                win32clipboard.CloseClipboard()
            
            # Paste text using Ctrl+V
            time.sleep(0.1)
            pyautogui.hotkey('ctrl', 'v')
            time.sleep(0.1)
            
            if press_enter:
                pyautogui.press('enter')
            return True, f"Pasted text via clipboard: '{text[:30]}...'"
        except Exception:
            # Fallback to character-by-character typing
            try:
                pyautogui.write(text, interval=0.01)
                if press_enter:
                    pyautogui.press('enter')
                return True, f"Typed text (fallback): '{text[:30]}...'"
            except Exception as ex:
                return False, f"Typing failed: {ex}"

    def press_key(self, key):
        """Presses a single key (e.g. 'enter', 'tab', 'backspace')"""
        try:
            pyautogui.press(key)
            return True, f"Pressed key: {key}"
        except Exception as e:
            return False, f"Keypress failed: {e}"

    def hotkey(self, *keys):
        """Presses a hotkey combination (e.g. 'ctrl', 'c')"""
        try:
            pyautogui.hotkey(*keys)
            return True, f"Pressed hotkey combo: {keys}"
        except Exception as e:
            return False, f"Hotkey failed: {e}"

    def scroll(self, clicks):
        """Scrolls up (positive) or down (negative)"""
        try:
            pyautogui.scroll(clicks)
            return True, f"Scrolled screen by {clicks} clicks"
        except Exception as e:
            return False, f"Scroll failed: {e}"

    # --- High Level Screen Vision Automation Loop ---
    def click_element(self, description):
        """Finds element on screen using Vision LLM and clicks it"""
        analysis = self.analyze_screen(f"Find the clickable center coordinates for: {description}")
        
        # Parse coordinates - support multiple formats
        match = re.search(r"(?:COORDINATES:?\s*)?[\[\(]\s*(\d+)\s*,\s*(\d+)\s*[\]\)]", str(analysis))
        if match:
            x, y = int(match.group(1)), int(match.group(2))
            res, msg = self.click_at(x, y)
            return res, f"Vision found element at ({x}, {y}). {msg}"
        # Try alternate "X: Y:" format
        match_alt = re.search(r"[Xx]:\s*(\d+)\s*[,Yy]:\s*(\d+)", str(analysis))
        if match_alt:
            x, y = int(match_alt.group(1)), int(match_alt.group(2))
            res, msg = self.click_at(x, y)
            return res, f"Vision found element at ({x}, {y}). {msg}"
        return False, f"Vision was unable to locate element. Response was: {analysis}"

# Global instance
screen_agent = ScreenAgent()
