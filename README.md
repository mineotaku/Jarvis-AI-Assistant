# Jarvis Virtual OS

Jarvis is a Windows desktop assistant with a React voice interface, an Express server, and a Python service for desktop tools, contacts, reminders, SQLite memory, and AI planning. Typed commands also work without a microphone.

## Run from source

Use Windows, Node.js 22.12 or later and Python 3.12. From the directory containing `package.json`, run these PowerShell commands.

```powershell
npm ci
py -3.12 -m venv jarvis_env
.\jarvis_env\Scripts\python -m pip install -r jarvis-python/requirements.txt
Copy-Item .env.example .env.local
.\Start-JARVIS-Full.bat
```

On an existing installation, keep the existing `.env.local`. The launcher starts both services, opens the dashboard when both health checks pass, and stops the group on Ctrl+C. The default ports are 3000 for the UI and 8000 for Python. The full-stack launcher uses these defaults. For a floating Electron window, use `npm run dev:electron` instead of the batch launcher.

Try typing **what time is it** first. This shortcut runs locally. Add your NVIDIA key in Settings for model-backed commands and restart Jarvis. The Python service also supports `LLM_PROVIDER=openai` with `OPENAI_API_KEY` and `OPENAI_MODEL`. The Node-only agent uses NVIDIA. Provider access, available models, microphone permissions, browser availability, and messaging account setup affect which integrations work.

## Model defaults

Text routing, coding and planning use NVIDIA Nemotron 3.5 Bolt E4B. Screenshot analysis uses Nemotron 3 Nano Omni because the Bolt endpoint accepts text only. The optional OpenAI provider uses GPT-6 Luna. Older bundled model settings migrate automatically on restart. Custom model IDs and per-role environment overrides are supported.

Optional local English transcription uses Distil-Whisper small.en. Set `WHISPER_MODEL` to a multilingual faster-whisper checkpoint if needed. Local intent routing uses the bundled scikit-learn classifier.

## Voice conversations and app shortcuts

Say **Jarvis** once and listen for the short tone. You can give a command immediately or in the same utterance. Jarvis listens again after each reply, even after a long pause. Say **thank you** or **bye** as a separate utterance to return to wake-word standby.

Try **open Spotify**. If the app is missing, say **open it in the browser**. For an unfamiliar app, Jarvis asks for its website. You can say **example dot com** or type an HTTPS address. After the browser accepts the launch, Jarvis saves the address on this computer and reuses it the next time you ask for that app. To replace it, type **open Spotify in the browser at https://open.spotify.com/**.

## Startup inbox update

Configure `GMAIL_ADDRESS` and `GMAIL_APP_PASSWORD` in your local `.env.local` and restart Jarvis. Each dashboard launch checks Gmail in read-only mode and displays the unread count and up to three recent unread subjects and senders. Type or say **check my inbox** to refresh. Use **search YouTube for [video title]** to open matching results.

## Desktop features

- Contacts are managed in Settings. Messaging tools can send real messages with configured accounts. Windows displays an approval prompt for the dedicated send tools.
- File tools operate inside `workspace/`. Dedicated file and desktop tools replace arbitrary shell commands.
- Voice supports streamed PCM audio and browser speech recognition. FFmpeg is needed for decoding compressed uploads. Local Whisper transcription is optional via `faster-whisper`. Online speech services require connectivity.
- For Playwright browser control, install Chromium with `.\jarvis_env\Scripts\python -m playwright install chromium` when using its bundled browser.
- Local settings are stored in `.env.local`. Keep this file, the generated service token, and personal data private.

## Verify and package

```powershell
npm run lint
npm run build
.\jarvis_env\Scripts\python test_router.py
.\jarvis_env\Scripts\python jarvis-python/_test_pipeline.py
.\jarvis_env\Scripts\python test_services.py
npm run build:electron
```

The installer is generated under `release/`. The packaged UI runs its server using Electron's bundled Node runtime. For its Python features, install Python 3.12 on the target machine, run `resources\Setup-Python.bat` from the installation directory, and restart Jarvis. The installed application keeps its settings and workspace under `%APPDATA%\jarvis-virtual-os`.
Jarvis recognizes focused YouTube playback requests such as "Play the latest video from VJ Siddhu Vlogs on YouTube." It opens a dedicated Microsoft Edge window. Other tabs stay open in their original windows. Channel lookup and playback require internet access.

For local language interpretation, install Ollama and run `ollama pull qwen2.5:0.5b`. Jarvis uses the model on localhost to extract the channel name. If Ollama is unavailable, explicit requests using "latest video from/of/by..." use a local phrase matcher. This workflow supports channel uploads.
