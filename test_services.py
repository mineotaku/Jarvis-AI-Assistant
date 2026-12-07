"""Exercise the built dashboard and Python service with disposable local data."""
import json
import os
from contextlib import ExitStack
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def request(origin, path, body=None, headers=None):
    payload = json.dumps(body).encode() if body is not None else None
    req = Request(origin + path, data=payload, headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urlopen(req, timeout=4) as response:
            return response.status, response.read()
    except HTTPError as exc:
        return exc.code, exc.read()


def stop(proc):
    if proc.poll() is None:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
        else:
            proc.terminate()
        proc.wait(timeout=10)


def check_voice(browser, ui, engine):
    page = browser.new_page()
    commands = []
    try:
        page.add_init_script("""
          window.replies = [];
          window.Audio = class {
            constructor(url) { this.url = url; }
            async play() {
              window.replies.push(new URL(this.url).searchParams.get('text'));
              this.onplay?.(); setTimeout(() => this.onended?.(), 5);
            }
            pause() {}
          };
        """)
        if engine == "browser":
            page.route("**/api/health", lambda route: route.abort())
            page.add_init_script("""
              window.SpeechRecognition = class {
                start() { window.say = text => this.onresult({ resultIndex: 0,
                    results: [{0: {transcript: text}, isFinal: true}] }); }
                abort() { this.onend?.(); }
              };
            """)
        else:
            page.add_init_script("""
              localStorage.setItem("jarvis_engine_mode", "websocket");
              const NativeSocket = window.WebSocket;
              window.WebSocket = class extends EventTarget {
                static OPEN = 1;
                constructor(url) {
                  super();
                  if (!url.endsWith("/api/voice/stream")) return new NativeSocket(url);
                  this.readyState = 1;
                  window.say = text => this.onmessage?.({data: JSON.stringify(
                    text.toLowerCase() === 'jarvis' ? {type:'wake', text} : {type:'command', text})});
                  setTimeout(() => this.onopen?.(), 0);
                }
                send() {}
                close() { this.readyState = 3; }
              };
              navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
            """)
        page.on("request", lambda req: commands.append(req.post_data_json["command"])
                if req.url.endswith("/api/jarvis/command") else None)
        page.goto(ui)
        page.wait_for_function("typeof window.say === 'function'")
        page.evaluate("say('Jarvis')")
        page.get_by_text("LISTENING", exact=False).first.wait_for()
        assert page.evaluate("window.replies.length") == 0
        page.evaluate("say('what time is it')")
        page.wait_for_function("window.replies.length === 1 && document.querySelector('header').innerText.includes('LISTENING')")
        page.clock.install()
        page.clock.fast_forward(25000)
        page.evaluate("say('date')")
        page.wait_for_function("window.replies.length === 2 && document.querySelector('header').innerText.includes('LISTENING')")
        for phrase in ["thank you", "bye"]:
            page.evaluate("(text) => say(text)", phrase)
            page.wait_for_function("document.querySelector('header').innerText.includes('READY')")
            page.evaluate("say('date')")
            if phrase == "thank you":
                page.evaluate("say('Jarvis')")
                page.wait_for_function("document.querySelector('header').innerText.includes('LISTENING')")
        assert commands == ["what time is it", "date"], commands
        print(f"{engine} conversation transitions passed.")
    finally:
        page.close()


def main():
    node = shutil.which("node") or str(Path(sys.executable).with_name("node.exe"))
    node = subprocess.check_output([node, "-p", "process.execPath"], text=True).strip()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp, ExitStack() as stack:
        py_port, ui_port = free_port(), free_port()
        while ui_port == py_port:
            ui_port = free_port()
        python_url = f"http://127.0.0.1:{py_port}"
        ui = f"http://127.0.0.1:{ui_port}"
        env = dict(os.environ, PYTHON_BACKEND_URL=python_url, PORT=str(ui_port),
                   JARVIS_DATA_DIR=temp, JARVIS_DIST_DIR=str(ROOT / "dist"), NODE_ENV="production",
                   GMAIL_ADDRESS="", GMAIL_APP_PASSWORD="", NVIDIA_API_KEY="", OPENAI_API_KEY="", HF_API_TOKEN="", PYTHONUTF8="1")
        scripts = ROOT / "jarvis-python"
        dist = ROOT / "dist"
        if "--packaged" in sys.argv:
            bundle = ROOT / "release" / "win-unpacked"
            node = str(bundle / "JARVIS Virtual OS.exe")
            scripts = bundle / "resources" / "jarvis-python"
            dist = bundle / "resources" / "app.asar" / "dist"
            env.update(ELECTRON_RUN_AS_NODE="1", JARVIS_DIST_DIR=str(dist))
        for cmd, origin in [([sys.executable, str(scripts / "main.py"), "--port", str(py_port)], python_url),
                            ([node, str(dist / "server.cjs")], ui)]:
            proc = subprocess.Popen(cmd, cwd=temp, env=env)
            stack.callback(stop, proc)
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline and proc.poll() is None:
                try:
                    if request(origin, "/api/health")[0] == 200:
                        break
                except (URLError, TimeoutError):
                    pass
                time.sleep(0.2)
            else:
                raise RuntimeError(f"Service failed to start: {origin}")
        assert request(ui, "/")[0] == 200
        assert request(python_url, "/api/contacts")[0] == 403
        assert request(ui, "/api/config/save", {"key": "fake-local-test-key"}, {"Origin": "https://example.com"})[0] == 403
        assert request(ui, "/api/config/save", {"key": "fake-local-test-key"})[0] == 200
        defaults = json.loads((scripts / "model-defaults.json").read_text())
        assert request(ui, "/api/config/save", {"model": defaults["legacyText"][0]})[0] == 200
        assert json.loads(request(ui, "/api/config")[1])["NVIDIA_MODEL"] == defaults["text"]
        assert request(ui, "/api/config/save", {"model": "local-test-model"})[0] == 200
        status, config = request(ui, "/api/config")
        assert status == 200 and json.loads(config)["keyConfigured"] and b"fake-local-test-key" not in config
        assert 'NVIDIA_API_KEY="fake-local-test-key"' in (Path(temp) / ".env.local").read_text()
        assert json.loads(request(ui, "/api/contacts/save", {"name": "Test"})[1])["success"]
        assert "test" in json.loads(request(ui, "/api/contacts")[1])["contacts"]
        assert json.loads(request(ui, "/api/contacts/delete", {"name": "test"})[1])["success"]
        filename = "operation-proof.txt"
        proof = Path(temp) / "workspace" / filename
        assert not proof.exists()
        assert request(ui, "/api/files/save", {"filename": filename, "content": "Jarvis test"})[0] == 200
        assert proof.read_text() == "Jarvis test"
        assert any(f["name"] == filename and f["content"] == "Jarvis test" for f in json.loads(request(ui, "/api/files")[1]))
        assert request(ui, "/api/files/delete", {"filename": filename})[0] == 200 and not proof.exists()
        assert request(ui, "/api/files/delete", {"filename": filename})[0] == 404
        print("Workspace file creation, contents, listing and deletion verified on disk.")
        created = json.loads(request(ui, "/api/reminders/add", {"message": "Temporary integration reminder", "time": "in 10 minutes"})[1])
        assert created["success"], created
        reminder = next(r for r in json.loads(request(ui, "/api/reminders/active")[1]) if r["message"] == "Temporary integration reminder")
        assert json.loads(request(ui, "/api/reminders/cancel", {"job_id": reminder["id"]})[1])["success"]
        assert reminder["id"] not in {r["id"] for r in json.loads(request(ui, "/api/reminders/active")[1])}
        print("Reminder creation, listing and cancellation passed.")
        def command(text, pending=None):
            return json.loads(request(ui, "/api/jarvis/command", {"command": text, "pendingApp": pending})[1])
        assert "GMAIL_ADDRESS" in command("check my inbox")["reply"]
        if "--desktop" in sys.argv:
            import psutil
            def charmap_pids():
                return {p.pid for p in psutil.process_iter(["name"]) if (p.info["name"] or "").lower() == "charmap.exe"}
            assert not charmap_pids(), "Character Map already open; leave the user's window untouched."
            opened = command("open Character Map")
            deadline = time.monotonic() + 8
            while not charmap_pids() and time.monotonic() < deadline:
                time.sleep(.1)
            owned = charmap_pids()
            assert len(owned) == 1, opened
            try:
                assert charmap_pids() == owned
                closed = command("close Character Map")
                deadline = time.monotonic() + 5
                while charmap_pids() and time.monotonic() < deadline:
                    time.sleep(.1)
                assert not charmap_pids(), closed
                print("Character Map process appeared and exited via Jarvis commands.")
            finally:
                for pid in owned & charmap_pids():
                    psutil.Process(pid).terminate()
            video = command("search YouTube for NASA Artemis I launch highlights")
            assert "YouTube opened with search" in video["reply"], video
            print("YouTube results launch requested for NASA Artemis I launch highlights.")
        missing = command("open Qzxvplmfixture")
        assert missing["pendingApp"] == "Qzxvplmfixture", missing
        followup = command("open it through the browser", missing["pendingApp"])
        assert "website" in followup["reply"] and followup["pendingApp"] == missing["pendingApp"]
        assert command("no thanks", followup["pendingApp"])["reply"] == "Okay."
        assert 0 <= json.loads(request(ui, "/api/system/stats")[1])["cpu"] <= 100
        assert json.loads(request(ui, "/api/jarvis/command", {"command": "what time is it"})[1])["reply"]
        if "--browser" in sys.argv:
            from playwright.sync_api import sync_playwright
            with sync_playwright() as automation:
                browser = automation.chromium.launch(channel="msedge", headless=True)
                try:
                    page = browser.new_page()
                    page.goto(ui)
                    for visit in range(2):
                        if visit:
                            page.reload()
                        page.get_by_role("complementary", name="Startup inbox update").get_by_text("Set GMAIL_ADDRESS", exact=False).wait_for()
                    print("Startup inbox status displayed on both dashboard loads.")
                    field = page.get_by_role("textbox", name="Jarvis command")
                    field.fill("what time is it")
                    with page.expect_response(lambda response: response.url.endswith("/api/jarvis/command")) as result:
                        field.press("Enter")
                    reply = result.value.json()["reply"]
                    page.get_by_text(reply, exact=True).first.wait_for(state="visible")
                    print("Edge displayed the typed command result.")
                    if "--voice" in sys.argv:
                        for engine in ("browser", "websocket"):
                            check_voice(browser, ui, engine)
                finally:
                    browser.close()
        print("Both services passed the local integration checks.")


if __name__ == "__main__":
    main()
