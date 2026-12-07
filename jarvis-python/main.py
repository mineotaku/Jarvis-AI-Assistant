import os
import sys
import asyncio
import json
import secrets
import shutil
import argparse
from pathlib import Path

# Add ffmpeg to PATH before any pydub imports (it caches the binary path at import time)
FFMPEG_PATH = shutil.which('ffmpeg')
if FFMPEG_PATH:
    FFMPEG_DIR = str(Path(FFMPEG_PATH).parent)
    os.environ["PATH"] = FFMPEG_DIR + os.pathsep + os.environ.get("PATH", "")
    print(f"[FFMPEG] Found at: {FFMPEG_DIR}")
else:
    print("[FFMPEG] WARNING: ffmpeg not found on PATH. Audio transcription may fail.")

from fastapi import FastAPI, File, UploadFile, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import uvicorn
import tempfile
import speech_recognition as sr
from pydub import AudioSegment
import numpy as np
import io
import wave

# Load local Whisper model if installed
local_whisper = None
try:
    from faster_whisper import WhisperModel
    local_whisper = WhisperModel(os.getenv("WHISPER_MODEL") or "distil-small.en", device="cpu", compute_type="int8")
    print("[STT] Local faster-whisper model loaded.")
except Exception as e:
    print(f"[STT] Local faster-whisper not available ({e}). Using Google ASR fallback.")

# Add parent to path for imports
sys.path.insert(0, str(Path(__file__).resolve().parent))

from config import BASE_DIR, NVIDIA_API_KEY, NVIDIA_MODEL, NVIDIA_BASE_URL, LLM_PROVIDER
from models import registry
from graph import build_graph
from state import initial_state
from memory.store import init_db
from nodes.dispatcher import dispatch_planners
from nodes.router import router_node
from nodes.aggregator import aggregator_node
from nodes.tool_executor import tool_executor_node
from nodes.responder import responder_node

# ── Bootstrap all planners ──────────────────────────────────────────────
from planners.base import BasePlanner
from planners.code_planner import CodePlanner
from planners.research_planner import ResearchPlanner
from planners.vision_planner import VisionPlanner
from planners.system_planner import SystemPlanner
from planners.file_planner import FilePlanner
from planners.memory_planner import MemoryPlanner
from planners.browser_planner import BrowserPlanner
from planners.automation_planner import AutomationPlanner
from planners.chat_planner import ChatPlanner
from planners.messaging_planner import MessagingPlanner


def build_planners() -> dict[str, BasePlanner]:
    built: dict[str, BasePlanner] = {}
    def _safe_add(key: str, planner_cls, model_key: str):
        try:
            model = registry.get(model_key)
            if model is not None:
                built[key] = planner_cls(model)
        except Exception as e:
            print(f"[JARVIS] Failed to build {key} planner: {e}")
    _safe_add("code", CodePlanner, "coder")
    _safe_add("research", ResearchPlanner, "research")
    _safe_add("vision", VisionPlanner, "planner")
    _safe_add("system", SystemPlanner, "system")
    _safe_add("file", FilePlanner, "file")
    _safe_add("memory", MemoryPlanner, "memory")
    _safe_add("browser", BrowserPlanner, "research")
    _safe_add("automation", AutomationPlanner, "system")
    _safe_add("chat", ChatPlanner, "responder")
    _safe_add("messaging", MessagingPlanner, "planner")
    return built


class CommandRequest(BaseModel):
    command: str
    history: list = []
    memory: dict = {}
    activeContact: str = "Dad"


app = FastAPI(title="JARVIS LangGraph Backend (Multi-Model)", version="2.0.0")

app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
desktop_token = secrets.token_urlsafe(32)
ui_port = os.getenv("PORT", "3000")
ui_origins = [f"http://localhost:{ui_port}", f"http://127.0.0.1:{ui_port}"]

@app.middleware("http")
async def local_client(request, call_next):
    if request.url.path not in {"/api/health", "/api/tts"} and request.method != "OPTIONS":
        if not secrets.compare_digest(request.headers.get("x-jarvis-token", ""), desktop_token):
            return JSONResponse({"detail": "Local client authentication required."}, status_code=403)
    return await call_next(request)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ui_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

planners: dict[str, BasePlanner] = {}
graph = None
conversation_history: list[dict] = []
MAX_HISTORY = 20
main_loop = None
active_websockets: list[WebSocket] = []

def broadcast_alert(message: str):
    if main_loop is None: return
    for ws in list(active_websockets):
        try:
            asyncio.run_coroutine_threadsafe(ws.send_json({"type": "alert", "text": message}), main_loop)
        except Exception as e:
            print(f"[WS] Broadcast error: {e}")


@app.on_event("startup")
async def startup():
    global planners, graph, main_loop
    (BASE_DIR / ".jarvis-token").write_text(desktop_token, encoding="ascii")
    main_loop = asyncio.get_running_loop()
    init_db()
    try:
        from tools.scheduler import scheduler
        if scheduler.scheduler is None:
            print("[JARVIS] WARNING: Scheduler not initialized — reminders will fail. Install apscheduler.")
        else:
            print("[JARVIS] Scheduler initialized successfully.")
    except Exception as e:
        print(f"[JARVIS] Scheduler import failed: {e}")
    try:
        planners = build_planners()
        graph = build_graph(planners)
        models_info = registry.get_available()
        print(f"[JARVIS] Multi-Model system initialized.")
        print(f"[JARVIS] Models: {json.dumps(models_info, indent=2)}")
    except RuntimeError as e:
        print(f"[JARVIS] WARNING: {e}")
        print("[JARVIS] Running in offline mode with rule-based fallback.")


@app.get("/api/mail/briefing")
def mail_briefing():
    from tools.messaging import inbox_briefing
    return inbox_briefing()


@app.get("/api/health")
async def health():
    return {
        "status": "online",
        "version": "2.0.0",
        "llm_configured": len(planners) > 0,
        "llm_provider": LLM_PROVIDER,
        "models": registry.get_available(),
    }


@app.get("/api/config")
async def get_config():
    return {
        "NVIDIA_API_KEY": NVIDIA_API_KEY[:8] + "..." if NVIDIA_API_KEY else "",
        "NVIDIA_MODEL": NVIDIA_MODEL,
        "LLM_PROVIDER": LLM_PROVIDER,
    }


@app.get("/api/models")
async def list_models():
    return registry.get_available()


@app.get("/api/test_alert")
async def test_alert(msg: str = "Test alert from backend!"):
    broadcast_alert(msg)
    return {"status": "sent"}

@app.get("/api/tts")
async def text_to_speech(text: str, voice: str = "en-US-AriaNeural"):
    import edge_tts
    communicate = edge_tts.Communicate(text, voice)
    async def audio_generator():
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                yield chunk["data"]
    return StreamingResponse(audio_generator(), media_type="audio/mpeg")


@app.post("/api/jarvis/command")
async def jarvis_command(req: CommandRequest):
    global conversation_history
    from memory.store import load_memory
    memory = load_memory()

    # Build history from the database
    from memory.store import get_recent_history
    history = get_recent_history(MAX_HISTORY)

    state = initial_state(
        user_input=req.command,
        history=history,
        memory=memory,
        active_contact=req.activeContact,
    )

    if graph is not None and planners:
        try:
            # Run through LangGraph pipeline: Router → Dispatcher → Aggregator → Tool Executor → Responder
            state = await asyncio.to_thread(graph.invoke, state, {"configurable": {"thread_id": "jarvis_main"}})

            reply = state.get("response", "Task completed.")
            actions = state.get("actions", [])
            # Mark actions executed by backend so frontend does not re-run them
            for action in actions:
                action["_executed"] = True
        except Exception as e:
            print(f"[JARVIS] Graph error: {e}")
            raise HTTPException(502, "Command interrupted. Check the desktop before trying again.") from e
    else:
        result = await fallback_parallel(req.command, memory, req.activeContact)
        reply = result.get("reply", "Task completed.")
        actions = result.get("actions", [])

    # Save to conversation history
    from memory.store import save_conversation
    save_conversation("user", req.command)
    save_conversation("assistant", reply)

    # Log interaction to episodic memory
    from memory.store import save_episodic_event
    try:
        intent_cat = state.get("intent_category", "unknown") if 'state' in locals() else "unknown"
        save_episodic_event(
            event_type=f"interaction_{intent_cat[:30]}",
            query=req.command,
            action=json.dumps(actions),
            reason=reply
        )
    except Exception as e:
        print(f"[JARVIS] Failed to log episodic interaction: {e}")

    return {"reply": reply, "actions": actions}


class ReminderRequest(BaseModel):
    message: str
    time: str = ""       # ISO or "in N minutes" — for one-shot
    cron: str = ""       # cron expression — for recurring (mutually exclusive with time)

@app.post("/api/reminders/add")
async def add_reminder_endpoint(req: ReminderRequest):
    from tools.scheduler import scheduler
    try:
        if req.cron:
            ok, msg = scheduler.add_recurring(req.message, req.cron)
        elif req.time:
            ok, msg = scheduler.add_reminder(req.message, req.time)
        else:
            return {"success": False, "message": "Either 'time' (one-shot) or 'cron' (recurring) is required."}
        return {"success": ok, "message": msg}
    except Exception as e:
        return {"success": False, "message": f"Error: {e}"}


class CancelReminderRequest(BaseModel):
    job_id: str

@app.post("/api/reminders/cancel")
async def cancel_reminder_endpoint(req: CancelReminderRequest):
    from tools.scheduler import scheduler
    try:
        ok, msg = scheduler.cancel_reminder(req.job_id)
        return {"success": ok, "message": msg}
    except Exception as e:
        return {"success": False, "message": f"Error: {e}"}


class WindowActionRequest(BaseModel):
    action: str          # "focus" | "minimize" | "maximize" | "close" | "snap_left" | "snap_right"
    title: str = ""      # window title query
    title1: str = ""     # for split_screen
    title2: str = ""     # for split_screen


@app.post("/api/window/control")
async def window_control(req: WindowActionRequest):
    """Synchronous window-management endpoint — bypasses LangGraph so the frontend
    can request minimize/focus/etc. actions directly and reliably."""
    from tools.window_manager import window_manager
    try:
        action = (req.action or "").lower().strip()
        if action in ("focus", "focus_window"):
            ok, msg = window_manager.focus_window(req.title)
        elif action in ("minimize", "minimize_window"):
            ok, msg = window_manager.minimize_window(req.title)
        elif action in ("maximize", "maximize_window"):
            ok, msg = window_manager.maximize_window(req.title)
        elif action in ("close", "close_window"):
            ok, msg = window_manager.close_window(req.title)
        elif action in ("snap_left",):
            ok, msg = window_manager.snap_left(req.title)
        elif action in ("snap_right",):
            ok, msg = window_manager.snap_right(req.title)
        elif action in ("split", "split_screen"):
            ok, msg = window_manager.split_screen(req.title1, req.title2)
        elif action in ("list", "list_windows"):
            windows = window_manager.list_windows()
            return {"success": True, "message": "Listed windows", "windows": windows}
        else:
            return {"success": False, "message": f"Unknown window action: {action}"}
        return {"success": ok, "message": msg}
    except Exception as e:
        return {"success": False, "message": f"Window control error: {e}"}


class AppActionRequest(BaseModel):
    app_name: str
    action: str = "launch"
    website: str = ""


@app.post("/api/app/control")
async def app_control(req: AppActionRequest):
    """Direct app launch/close endpoint that bypasses LangGraph for reliable,
    immediate execution when the frontend knows exactly what it wants."""
    from tools.app_registry import registry as app_registry
    try:
        action = (req.action or "launch").lower().strip()
        pending = False
        if action == "browser":
            ok, msg, pending = app_registry.open_website(req.app_name, req.website)
        elif action == "close":
            ok, msg = app_registry.close_app(req.app_name)
        elif action == "find":
            match = app_registry.find_app(req.app_name)
            ok, msg = (True, match[1]) if match else (False, "Application not found.")
        else:
            ok, msg, pending = app_registry.launch_app(req.app_name)
        return {"success": bool(ok), "message": msg, "pendingApp": req.app_name if pending else None}
    except Exception as e:
        return {"success": False, "message": f"App control error: {e}"}


async def fallback_parallel(command: str, memory: dict, active_contact: str) -> dict:
    state = initial_state(
        user_input=command,
        history=[],
        memory=memory,
        active_contact=active_contact,
    )

    # Route intent
    state = router_node(state)

    if not state.get("required_planners"):
        return {"reply": f"I'm at your disposal. What are your instructions?", "actions": []}

    # Dispatch planners in parallel (synchronous, uses ThreadPoolExecutor)
    state = dispatch_planners(state, planners)

    # Aggregate results
    state = aggregator_node(state)

    # Run tool execution (so actions actually happen)
    state = tool_executor_node(state)

    # Generate response from real execution results
    state = responder_node(state)

    return {"reply": state.get("response", "Task completed."), "actions": state.get("actions", [])}


@app.post("/api/transcribe")
async def transcribe_audio(file: UploadFile = File(...)):
    # ... (unchanged from original)
    tmp_path = None
    wav_path = None
    try:
        contents = await file.read()
        ext = Path(file.filename or "audio.webm").suffix or ".webm"
        with tempfile.NamedTemporaryFile(delete=False, suffix=ext) as tmp:
            tmp.write(contents)
            tmp_path = tmp.name
        audio = AudioSegment.from_file(tmp_path)
        audio = audio.set_frame_rate(16000).set_channels(1).set_sample_width(2)
        audio = audio.apply_gain(12 - audio.dBFS if audio.dBFS > -60 else 0)
        wav_path = tmp_path + ".wav"
        audio.export(wav_path, format="wav")
        recognizer = sr.Recognizer()
        recognizer.energy_threshold = 300
        with sr.AudioFile(wav_path) as source:
            audio_data = recognizer.record(source)
        text = recognizer.recognize_google(audio_data)
        return {"text": text, "success": True}
    except sr.UnknownValueError:
        return {"text": "", "success": False, "error": "Could not understand audio"}
    except sr.RequestError as e:
        return {"text": "", "success": False, "error": f"STT request failed: {e}"}
    except Exception as e:
        return {"text": "", "success": False, "error": str(e)}
    finally:
        if tmp_path:
            try: os.unlink(tmp_path)
            except OSError: pass
        if wav_path:
            try: os.unlink(wav_path)
            except OSError: pass


def pcm_to_wav(pcm_data: bytes) -> bytes:
    wav_buf = io.BytesIO()
    with wave.open(wav_buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(pcm_data)
    return wav_buf.getvalue()


def transcribe_pcm(pcm_data: bytes) -> str:
    if len(pcm_data) < 3200:
        return ""
    if local_whisper is not None:
        try:
            samples = np.frombuffer(pcm_data, dtype=np.int16).astype(np.float32) / 32768.0
            segments, info = local_whisper.transcribe(samples, beam_size=5)
            text = " ".join([seg.text for seg in segments])
            return text.strip()
        except Exception as e:
            print(f"[WS-STT] Local Whisper error: {e}")
    wav_bytes = pcm_to_wav(pcm_data)
    recognizer = sr.Recognizer()
    try:
        with sr.AudioFile(io.BytesIO(wav_bytes)) as source:
            audio = recognizer.record(source)
        return recognizer.recognize_google(audio)
    except Exception:
        return ""


WAKE_WORDS = ["hey jarvis", "jarvis", "hey there", "wake up"]


@app.websocket("/api/voice/stream")
async def voice_stream_endpoint(websocket: WebSocket):
    if websocket.headers.get("origin") not in ui_origins:
        await websocket.close(code=1008)
        return
    await websocket.accept()
    active_websockets.append(websocket)
    voice_state = "idle"
    pcm_buffer = bytes()
    is_speaking = False
    silence_seconds = 0.0
    _VAD_THRESHOLD_BASE = 500
    vad_threshold = _VAD_THRESHOLD_BASE
    ENDPOINT_SILENCE_LIMIT = 0.8
    preroll_buffer = []
    MAX_PREROLL_CHUNKS = 8
    calibration_samples = []
    CALIBRATION_CHUNKS = 40
    calibrated = False

    try:
        while True:
            data = await websocket.receive()
            if "text" in data:
                text_msg = json.loads(data["text"])
                msg_type = text_msg.get("type")
                if msg_type == "state_change":
                    voice_state = text_msg.get("state", "idle")
                continue
            if "bytes" not in data:
                continue
            chunk = data["bytes"]
            if not chunk:
                continue
            if voice_state in ("speaking", "thinking"):
                pcm_buffer = bytes()
                preroll_buffer = []
                is_speaking = False
                silence_seconds = 0.0
                continue
            audio_samples = np.frombuffer(chunk, dtype=np.int16)
            if len(audio_samples) == 0:
                continue
            rms = np.sqrt(np.mean(audio_samples.astype(np.float32) ** 2))
            chunk_duration = len(chunk) / 32000.0

            # Adaptive VAD: calibrate noise floor during first N chunks, then set threshold as 3× ambient
            if not calibrated and not is_speaking:
                calibration_samples.append(rms)
                if len(calibration_samples) >= CALIBRATION_CHUNKS:
                    ambient_rms = sum(calibration_samples) / len(calibration_samples)
                    vad_threshold = max(_VAD_THRESHOLD_BASE, ambient_rms * 3.0)
                    vad_threshold = min(vad_threshold, 3000.0)
                    calibrated = True
                    print(f"[VAD] Calibrated — ambient RMS: {ambient_rms:.1f}, threshold: {vad_threshold:.1f}")

            if rms > vad_threshold:
                if not is_speaking:
                    is_speaking = True
                    pcm_buffer = b"".join(preroll_buffer)
                    await websocket.send_json({"type": "vad", "status": "speech_start"})
                silence_seconds = 0.0
            else:
                if is_speaking:
                    silence_seconds += chunk_duration
            if is_speaking:
                pcm_buffer += chunk
            else:
                preroll_buffer.append(chunk)
                if len(preroll_buffer) > MAX_PREROLL_CHUNKS:
                    preroll_buffer.pop(0)
            if is_speaking and silence_seconds >= ENDPOINT_SILENCE_LIMIT:
                is_speaking = False
                silence_seconds = 0.0
                await websocket.send_json({"type": "vad", "status": "speech_end"})
                transcript = await asyncio.to_thread(transcribe_pcm, pcm_buffer)
                pcm_buffer = bytes()
                if transcript.strip():
                    if voice_state == "idle":
                        lower_t = transcript.lower()
                        is_wake = any(w in lower_t for w in WAKE_WORDS)
                        if is_wake:
                            command_part = ""
                            for w in WAKE_WORDS:
                                idx = lower_t.find(w)
                                if idx != -1:
                                    command_part = transcript[idx + len(w):].strip(",. ").strip()
                                    break
                            await websocket.send_json({"type": "wake", "text": transcript, "command": command_part})
                            voice_state = "listening"
                    else:
                        await websocket.send_json({"type": "command", "text": transcript})
                else:
                    if voice_state != "idle":
                        await websocket.send_json({"type": "command", "text": ""})
    except WebSocketDisconnect:
        pass
    except Exception as e:
        print(f"[WS-VOICE] Socket error: {e}")
    finally:
        if websocket in active_websockets:
            active_websockets.remove(websocket)


@app.get("/api/reminders/active")
async def active_reminders():
    from tools.scheduler import scheduler
    return scheduler.list_reminders()


class ContactRequest(BaseModel):
    name: str
    phone: str = ""
    email: str = ""
    telegram: str = ""


@app.get("/api/contacts")
async def get_contacts():
    from tools.contacts import contacts_registry
    return {"contacts": contacts_registry.contacts}


@app.post("/api/contacts/save")
async def save_contact(req: ContactRequest):
    from tools.contacts import contacts_registry
    try:
        if not req.name or not req.name.strip():
            return {"success": False, "message": "Contact name is required."}
        contacts_registry.add_contact(
            name=req.name.strip(),
            phone=req.phone.strip(),
            email=req.email.strip(),
            telegram=req.telegram.strip()
        )
        return {"success": True, "message": f"Contact '{req.name.strip()}' saved."}
    except Exception as e:
        return {"success": False, "message": f"Error saving contact: {e}"}


@app.post("/api/contacts/delete")
async def delete_contact(req: dict):
    from tools.contacts import contacts_registry
    try:
        name = (req.get("name") or "").strip().lower()
        if not name:
            return {"success": False, "message": "Contact name is required."}
        if name not in contacts_registry.contacts:
            return {"success": False, "message": f"Contact '{name}' not found."}
        del contacts_registry.contacts[name]
        contacts_registry._save_contacts()
        return {"success": True, "message": f"Contact '{name}' deleted."}
    except Exception as e:
        return {"success": False, "message": f"Error deleting contact: {e}"}



@app.post("/api/media/latest")
def latest_media(request: CommandRequest):
    from tools.latest_video import play_latest
    try:
        return {"message": play_latest(request.command)}
    except Exception as exc:
        return {"message": f"Could not confirm YouTube playback. {str(exc)[:220]}"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    print(f"[JARVIS] Starting Multi-Model backend on port {args.port}...")
    from tools.scheduler import set_broadcast_callback
    set_broadcast_callback(broadcast_alert)
    uvicorn.run(app, host="127.0.0.1", port=args.port)
