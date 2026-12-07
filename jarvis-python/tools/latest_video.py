"""Resolve a channel's newest upload and play it in a dedicated Edge window."""
import json
import os
import re
import subprocess
import time
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from playwright.sync_api import sync_playwright



def interpret(command):
    prompt = ('Extract the YouTube channel name from the request. Return JSON with a single '
              'string field "channel". Return an empty channel if ambiguous. Request: ' + command)
    body = dict(model="qwen2.5:0.5b", prompt=prompt, stream=False, format="json",
                options={"temperature": 0})
    req = Request("http://127.0.0.1:11434/api/generate", data=json.dumps(body).encode(),
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=90) as response:
        channel = json.loads(json.load(response)["response"]).get("channel")
    if not isinstance(channel, str) or not 1 <= len(channel.strip()) <= 100:
        raise ValueError("Please specify the YouTube channel name.")
    return channel.strip()


def play_latest(command):
    try:
        channel = interpret(command)
    except (OSError, ValueError, KeyError):
        match = re.search(r"(?:video|upload|viedeo)s?\s+(?:of|from|by)\s+(.+?)(?:\s+on youtube|\s+and (?:play|watch)|[.!?]*$)", command, re.I)
        if not match:
            raise ValueError("Please say play the latest video from the channel name on YouTube.")
        channel = match.group(1).strip()
    profile = Path(os.environ["LOCALAPPDATA"]) / "Jarvis" / "youtube-edge"
    port_file = profile / "DevToolsActivePort"
    edge = next((Path(os.environ[k]) / "Microsoft/Edge/Application/msedge.exe"
                 for k in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")
                 if k in os.environ and (Path(os.environ[k]) / "Microsoft/Edge/Application/msedge.exe").exists()), None)
    if edge is None:
        raise RuntimeError("Microsoft Edge is required.")
    with sync_playwright() as pw:
        def connect():
            try:
                port = int(port_file.read_text().splitlines()[0])
                return pw.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=1500)
            except Exception:
                return None
        browser = connect()
        if browser is None:
            subprocess.Popen([str(edge), f"--user-data-dir={profile}", "--remote-debugging-port=0",
                              "--start-maximized", "--no-first-run", "about:blank"])
            for _ in range(40):
                time.sleep(.25)
                browser = connect()
                if browser:
                    break
        if browser is None:
            raise RuntimeError("Could not connect to the Jarvis Edge window.")
        context = browser.contexts[0]
        page = next((tab for tab in context.pages if tab.url == "about:blank" or tab.url.startswith("https://www.youtube.com/")), None) or context.new_page()
        page.bring_to_front()
        page.goto("https://www.youtube.com/results?" + urlencode({"search_query": channel, "sp": "EgIQAg=="}), wait_until="domcontentloaded")
        cards = page.locator("ytd-channel-renderer")
        cards.first.wait_for()
        normalize = lambda s: re.sub(r"[^\w]", "", s.casefold())
        matches = [card for card in cards.all() if normalize(card.locator("#channel-title").inner_text()) == normalize(channel)]
        if len(matches) > 1:
            verified = [card for card in matches if card.locator("[aria-label*='Verified' i], .badge-style-type-verified").count()]
            if len(verified) == 1:
                matches = verified
        if len(matches) != 1:
            raise ValueError(f"Could not identify a unique channel named {channel}.")
        link = matches[0].locator("a#main-link").get_attribute("href") or ""
        if not re.fullmatch(r"/(?:@[\w.%-]+|channel/[\w-]+)", link):
            raise ValueError("Channel address unavailable.")
        page.goto("https://www.youtube.com" + link + "/videos", wait_until="domcontentloaded")
        latest = page.get_by_text("Latest", exact=True).first
        latest.click(timeout=10000)
        upload = page.locator("ytd-rich-item-renderer a[href*='/watch?'][title], yt-lockup-view-model a[href*='/watch?'][aria-label], a.yt-lockup-metadata-view-model__title").first
        title = upload.inner_text()
        upload.click()
        page.wait_for_url("**/watch?**", wait_until="domcontentloaded")
        page.wait_for_function("document.querySelector('video')?.readyState >= 2", timeout=20000)
        page.locator("video").first.evaluate("(v) => v.play().catch(() => {})")
        page.wait_for_function("document.querySelector('video')?.currentTime > 0 && !document.querySelector('video').paused && !document.querySelector('.ad-showing')", timeout=20000)
        return f"Playing {title} from {channel}."
