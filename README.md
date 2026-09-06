# JARVIS Virtual OS

An AI-powered virtual desktop environment built with React, Node.js, and Python. Features an intelligent assistant (JARVIS) driven by NVIDIA NIM API, complete with a desktop GUI, voice control, file management, messaging, and real-time system diagnostics.

---

## Features

- 🖥️ **Virtual Desktop** — Draggable, resizable windows, taskbar navigation, and native window management (minimize, maximize, focus)
- 🤖 **AI Assistant** — Natural-language command processing via NVIDIA NIM (LLaMA 3.3 70B)
- 🎤 **Voice Control** — Dual-engine architecture (WebSocket PCM + browser Web Speech STT fallback) for resilient speech recognition
- 📁 **File Explorer** — Create, read, and delete files in a sandboxed workspace
- 💬 **Messaging App** — Simulated contact messaging with AI-generated replies
- 🔍 **Web Search** — DuckDuckGo-powered search results surfaced inline
- 📊 **System Diagnostics** — Real-time CPU, memory, and disk usage via `psutil`
- 🧠 **Persistent Memory** — SQLite-backed preference and conversation storage
- 🌐 **Browser Widget** — Open URLs and search the web from within the OS

## Prerequisites

- **Node.js** 18+
- **Python** 3.10+
- **ffmpeg** (optional — required for voice transcription)

## Setup

### 1. Install frontend dependencies

```bash
npm install
```

### 2. Set up Python backend

```bash
cd jarvis-python
python -m venv jarvis_env
# Windows
jarvis_env\Scripts\activate
# macOS / Linux
source jarvis_env/bin/activate

pip install -r requirements.txt
```

### 3. Configure environment variables

Copy the example env file and add your API key:

```bash
cp .env.example .env.local
```

Edit `.env.local` and set your `NVIDIA_API_KEY`. Get one free at [build.nvidia.com](https://build.nvidia.com/).

## Running

### Frontend only (Node.js dev server)

```bash
npm run dev
```

### Full stack (Frontend + Python AI backend)

Use the included launcher script (Windows):

```bash
Start-JARVIS-Full.bat
```

Or start each process manually:

```bash
# Terminal 1 — Python backend
cd jarvis-python
python main.py --port 8000

# Terminal 2 — Frontend dev server
npm run dev
```

## Environment Variables

| Variable | Description | Default |
|---|---|---|
| `NVIDIA_API_KEY` | NVIDIA NIM API key (required for AI) | — |
| `NVIDIA_MODEL` | Model identifier | `meta/llama-3.3-70b-instruct` |
| `NVIDIA_BASE_URL` | NVIDIA API base URL | `https://integrate.api.nvidia.com` |
| `LLM_PROVIDER` | `nvidia` or `openai` | `nvidia` |
| `OPENAI_API_KEY` | OpenAI API key (if using OpenAI) | — |
| `OPENAI_MODEL` | OpenAI model identifier | `gpt-4o-mini` |
| `PYTHON_BACKEND_URL` | Python backend URL for Node proxy | `http://localhost:8000` |
| `PORT` | Frontend dev server port | `3000` |

## Project Structure

```
jarvis-virtual-os/
├── src/                  # React frontend (Vite + TypeScript)
├── server/               # Node.js Express backend
├── jarvis-python/        # Python LangGraph AI backend
│   ├── main.py           # FastAPI entry point
│   ├── config.py         # Environment and path configuration
│   ├── graph.py          # LangGraph workflow definition
│   ├── nodes/            # LangGraph node implementations
│   ├── memory/           # SQLite memory store
│   └── tools/            # Tool implementations (web search, system, etc.)
├── workspace/            # Sandboxed file workspace
├── index.html            # Vite HTML entry point
└── .env.example          # Environment variable template
```

## License

MIT
