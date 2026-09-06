import webbrowser
import urllib.parse


def open_chrome(url: str = None):
    target = url or "https://google.com"
    webbrowser.open(target)
    return f"Opened browser with URL: {target}"


def search_chrome(query: str):
    url = f"https://google.com/search?q={urllib.parse.quote(query)}"
    webbrowser.open(url)
    return f"Searching for: {query}"
