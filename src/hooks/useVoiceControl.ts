import { useState, useEffect, useRef, useCallback } from "react";

/* ═══════════════════════════════════════════════════════════════════════
 *  JARVIS Voice Control (Hybrid Engine)
 *
 *  Architecture:
 *    1. On mount: probes Python backend /api/health to decide engine mode.
 *       - Python reachable  → WebSocket PCM streaming (AudioWorklet → /api/voice/stream)
 *       - Python unreachable → Browser native SpeechRecognition fallback
 *    2. TTS: Streams edge-tts audio from Python /api/tts; falls back to
 *       browser speechSynthesis when Python is offline.
 *    3. All backend URLs are resolved from /api/config (cached once per mount).
 * ═══════════════════════════════════════════════════════════════════════ */

interface VoiceControlOptions {
  onCommand: (command: string) => void;
  addLog: (msg: string) => void;
  onVolumeChange?: (volume: number) => void;
  onAlert?: (msg: string) => void;
  onStreamEvent?: (event: any) => void;
  onPythonOnline?: (online: boolean) => void;
}

type JarvisState = "idle" | "listening" | "thinking" | "speaking";

const WAKE_WORDS = ["hey jarvis", "jarvis", "hey there", "wake up"];
const SILENCE_TIMEOUT_MS = 1000;
const CONVERSATION_TIMEOUT_MS = 20000;
const TTS_SAFETY_TIMEOUT_MS = 15000;
const STANDBY_CAPTION_MS = 3000;
const PYTHON_HEALTH_POLL_MS = 30000;
const PYTHON_HEALTH_TIMEOUT_MS = 2000;

const WORKLET_PROCESSOR_CODE = `
class PCMProcessor extends AudioWorkletProcessor {
  process(inputs, outputs, parameters) {
    const input = inputs[0];
    if (input && input[0]) {
      const channelData = input[0];
      const pcmData = new Int16Array(channelData.length);
      for (let i = 0; i < channelData.length; i++) {
        const s = Math.max(-1, Math.min(1, channelData[i]));
        pcmData[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      this.port.postMessage(pcmData.buffer, [pcmData.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm-processor', PCMProcessor);
`;

function loadLastEngineMode(): "websocket" | "browser" | null {
  try { return localStorage.getItem("jarvis_engine_mode") as any; } catch { return null; }
}
function saveLastEngineMode(mode: "websocket" | "browser") {
  try { localStorage.setItem("jarvis_engine_mode", mode); } catch {}
}

async function probePythonBackend(backendUrl: string): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PYTHON_HEALTH_TIMEOUT_MS);
    const res = await fetch(`${backendUrl}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

export function useVoiceControl({ onCommand, addLog, onVolumeChange, onAlert, onStreamEvent, onPythonOnline }: VoiceControlOptions) {
  const [jarvisState, setJarvisState] = useState<JarvisState>("idle");
  const [voiceActive, setVoiceActive] = useState(true);
  const [muted, setMuted] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [pythonOnline, setPythonOnline] = useState(false);
  const [backendUrl, setBackendUrl] = useState("http://127.0.0.1:8000");

  const stateRef = useRef<JarvisState>("idle");
  const voiceActiveRef = useRef(voiceActive);
  const mutedRef = useRef(muted);
  const onCommandRef = useRef(onCommand);
  const onVolumeRef = useRef(onVolumeChange);
  const onAlertRef = useRef(onAlert);
  const onStreamEventRef = useRef(onStreamEvent);
  const onPythonOnlineRef = useRef(onPythonOnline);
  const backendUrlRef = useRef(backendUrl);
  const pythonOnlineRef = useRef(false);

  // Timers
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ttsSafetyRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const standbyFadeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const healthPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Guards
  const commandFiredRef = useRef(false);
  const sessionActiveRef = useRef(false);
  const lastDispatchRef = useRef("");
  const volumeRafRef = useRef<number>(0);
  const volumeIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previousModeRef = useRef<"websocket" | "browser" | null>(null);

  // Speech Engines State — resolved by probing Python backend (not userAgent)
  const [useWebSocketMode, setUseWebSocketMode] = useState(() => loadLastEngineMode() === "websocket");

  const useWebSocketModeRef = useRef(useWebSocketMode);
  useEffect(() => { useWebSocketModeRef.current = useWebSocketMode; }, [useWebSocketMode]);

  // Audio refs for WebSocket mode
  const streamRef = useRef<MediaStream | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Recognition ref for Browser mode
  const recognitionRef = useRef<any>(null);
  const engineRunningRef = useRef(false);

  useEffect(() => { stateRef.current = jarvisState; }, [jarvisState]);
  useEffect(() => { voiceActiveRef.current = voiceActive; }, [voiceActive]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => { onCommandRef.current = onCommand; }, [onCommand]);
  useEffect(() => { onVolumeRef.current = onVolumeChange; }, [onVolumeChange]);
  useEffect(() => { onAlertRef.current = onAlert; }, [onAlert]);
  useEffect(() => { onStreamEventRef.current = onStreamEvent; }, [onStreamEvent]);
  useEffect(() => { onPythonOnlineRef.current = onPythonOnline; }, [onPythonOnline]);
  useEffect(() => { backendUrlRef.current = backendUrl; }, [backendUrl]);
  useEffect(() => { pythonOnlineRef.current = pythonOnline; }, [pythonOnline]);

  // Preload voices to fix Chromium empty getVoices() bug
  useEffect(() => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
      window.speechSynthesis.getVoices();
    }
  }, []);

  // Resolve backend URL from /api/config (cached once)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/config");
        if (cancelled) return;
        const d = await res.json();
        const raw = d.PYTHON_BACKEND_URL || "http://127.0.0.1:8000";
        const url = raw.replace("localhost", "127.0.0.1").replace(/\/+$/, "");
        setBackendUrl(url);
      } catch {
        setBackendUrl("http://127.0.0.1:8000");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Probe Python backend and decide engine mode
  useEffect(() => {
    let cancelled = false;
    let lastResult = false;

    const probe = async () => {
      const url = backendUrlRef.current;
      const online = await probePythonBackend(url);
      if (cancelled) return;
      if (online !== lastResult) {
        lastResult = online;
        setPythonOnline(online);
        if (onPythonOnlineRef.current) onPythonOnlineRef.current(online);
      }
      if (online && !useWebSocketModeRef.current) {
        addLog("[VOICE] Python backend detected. Activating WebSocket streaming engine.");
        setUseWebSocketMode(true);
        saveLastEngineMode("websocket");
      } else if (!online && useWebSocketModeRef.current) {
        addLog("[VOICE] Python backend offline. Falling back to browser SpeechRecognition.");
        setUseWebSocketMode(false);
        saveLastEngineMode("browser");
      }
    };

    probe();
    healthPollRef.current = setInterval(probe, PYTHON_HEALTH_POLL_MS);

    return () => {
      cancelled = true;
      if (healthPollRef.current) { clearInterval(healthPollRef.current); healthPollRef.current = null; }
    };
  }, [addLog]);

  const setState = useCallback((s: JarvisState) => {
    stateRef.current = s;
    setJarvisState(s);
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: "state_change", state: s }));
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null; }
    if (standbyFadeRef.current) { clearTimeout(standbyFadeRef.current); standbyFadeRef.current = null; }
  }, []);

  const resetSessionTimer = useCallback(() => {
    if (sessionTimerRef.current) clearTimeout(sessionTimerRef.current);
    if (!sessionActiveRef.current) return;
    sessionTimerRef.current = setTimeout(() => {
      addLog("[SESSION] Conversation standby mode active.");
      sessionActiveRef.current = false;
      setState("idle");
    }, CONVERSATION_TIMEOUT_MS);
  }, [addLog, setState]);

  const playWakeBeep = useCallback(() => {
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(580, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } catch (_) { /* silent */ }
  }, []);

  const dispatchCommand = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      if (stateRef.current === "listening") {
        setInterimText("");
      }
      return;
    }

    if (commandFiredRef.current) return;
    commandFiredRef.current = true;

    // Detect goodbye/disengage phrases to gracefully end conversation mode
    const goodbyePhrases = ["standby", "go to sleep", "sleep", "stop listening", "thank you", "goodbye", "that is all", "deactivate"];
    const textLower = trimmed.toLowerCase();
    const isGoodbye = goodbyePhrases.some(p => textLower === p || textLower.startsWith(p));
    
    // Always end the active listening session after a command to prevent looping
    sessionActiveRef.current = false;
    if (sessionTimerRef.current) { clearTimeout(sessionTimerRef.current); sessionTimerRef.current = null; }
    
    if (isGoodbye) {
      addLog("[SESSION] Goodbye detected. Closing conversation session.");
    }

    clearAllTimers();
    setInterimText("");
    lastDispatchRef.current = trimmed;
    
    // Stop capturing during execution
    if (useWebSocketModeRef.current) {
      // Keep socket open but python ignores VAD during speaking/thinking
    } else {
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (_) {}
      }
    }

    setState("thinking");
    addLog(`>> User: "${trimmed}"`);
    setInterimText("Processing command...");

    onCommandRef.current(trimmed);
  }, [clearAllTimers, setState, addLog]);

  const speakReply = useCallback((text: string) => {
    if (ttsSafetyRef.current) clearTimeout(ttsSafetyRef.current);
    setInterimText("");

    const finishUp = () => {
      if (ttsSafetyRef.current) { clearTimeout(ttsSafetyRef.current); ttsSafetyRef.current = null; }
      commandFiredRef.current = false;

      if (sessionActiveRef.current) {
        setState("listening");
        resetSessionTimer();
      } else {
        setState("idle");
      }

      if (!useWebSocketModeRef.current && recognitionRef.current) {
        try { recognitionRef.current.start(); } catch (_) {}
      }
    };

    if (mutedRef.current) {
      finishUp();
      return;
    }

    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }

    const pythonUrl = backendUrlRef.current;
    const audioUrl = `${pythonUrl}/api/tts?text=${encodeURIComponent(text)}&voice=en-US-AriaNeural`;
    const audio = new Audio(audioUrl);

    let ttsDone = false;

    const tryFallback = () => {
      if (ttsDone) return;
      ttsDone = true;
      if (ttsSafetyRef.current) { clearTimeout(ttsSafetyRef.current); ttsSafetyRef.current = null; }
      if (!window.speechSynthesis) { finishUp(); return; }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.95;
      utterance.pitch = 1.05;
      const voices = window.speechSynthesis.getVoices();
      const enVoice = voices.find(v => v.lang.startsWith("en") && v.name.includes("Male")) ||
                       voices.find(v => v.lang.startsWith("en"));
      if (enVoice) utterance.voice = enVoice;
      utterance.onstart = () => setState("speaking");
      utterance.onend = () => finishUp();
      utterance.onerror = () => finishUp();
      window.speechSynthesis.speak(utterance);
    };

    audio.onplay = () => {
      if (ttsSafetyRef.current) { clearTimeout(ttsSafetyRef.current); ttsSafetyRef.current = null; }
      setState("speaking");
    };
    audio.onended = () => { ttsDone = true; finishUp(); };
    audio.onerror = () => {
      console.warn("[TTS] Edge TTS failed, falling back to browser speechSynthesis");
      tryFallback();
    };

    ttsSafetyRef.current = setTimeout(() => {
      console.warn("[TTS] Timeout — falling back to browser speechSynthesis");
      audio.pause();
      tryFallback();
    }, TTS_SAFETY_TIMEOUT_MS);

    audio.play().catch(e => {
      console.error("Audio playback error:", e);
      tryFallback();
    });
  }, [setState, resetSessionTimer]);

  const checkWakeWord = useCallback((text: string): { matched: boolean; commandPart: string } => {
    const lower = text.toLowerCase();
    for (const w of WAKE_WORDS) {
      const idx = lower.indexOf(w);
      if (idx !== -1) {
        const commandPart = text.substring(idx + w.length).trim().replace(/^[,.\s]+/, "");
        return { matched: true, commandPart };
      }
    }
    return { matched: false, commandPart: "" };
  }, []);

  const getWebSocketUrl = useCallback(() => {
    const ipUrl = backendUrlRef.current.replace("localhost", "127.0.0.1");
    return ipUrl.replace(/^http/, "ws") + "/api/voice/stream";
  }, []);

  // ────────────────────────────────────────────────────────────────────
  //  ENGINE LIFECYCLE
  // ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!voiceActive) {
      // Shutdown Browser recognition
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (_) {}
      }
      // Shutdown WebSocket media stream
      if (socketRef.current) { socketRef.current.close(); socketRef.current = null; }
      if (workletNodeRef.current) { workletNodeRef.current.disconnect(); workletNodeRef.current = null; }
      if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
      if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
      setInterimText("");
      return;
    }

    let cancelled = false;

    const setupEngine = async () => {
      if (useWebSocketMode) {
        // ──────────────────────────────────────────────────────────────
        //  MODE A: WEBSOCKET STREAMING ENGINE (Electron / Fallback)
        // ──────────────────────────────────────────────────────────────
        try {
          const wsUrl = await getWebSocketUrl();
          if (cancelled) return;

          addLog("[VOICE] Connecting to backend voice stream matrix...");
          const ws = new WebSocket(wsUrl);
          socketRef.current = ws;

          ws.onopen = () => {
            if (cancelled) { ws.close(); return; }
            addLog("[VOICE] Active audio streaming sync pipeline online.");
            ws.send(JSON.stringify({ type: "state_change", state: stateRef.current }));
          };

          ws.onmessage = (event) => {
            try {
              const msg = JSON.parse(event.data);
              const currentState = stateRef.current;

              if (msg.type === "vad") {
                if (msg.status === "speech_start") {
                  setInterimText("Listening...");
                  resetSessionTimer();
                } else if (msg.status === "speech_end") {
                  setInterimText("Processing vocal matrix...");
                  resetSessionTimer();
                }
              } else if (msg.type === "wake") {
                playWakeBeep();
                addLog("[WAKE] Wake word triggered!");
                sessionActiveRef.current = true;

                if (msg.command) {
                  addLog(`[WAKE] Inline vocal execution: "${msg.command}"`);
                  dispatchCommand(msg.command);
                } else {
                  setState("listening");
                  resetSessionTimer();
                  const greets = ["Yes, sir?", "At your disposal, sir.", "Vocal synapse active."];
                  speakReply(greets[Math.floor(Math.random() * greets.length)]);
                }
              } else if (msg.type === "command") {
                addLog(`[VAD] Vocal final segment: "${msg.text}"`);
                resetSessionTimer();
                dispatchCommand(msg.text);
              } else if (msg.type === "alert") {
                if (onAlertRef.current) {
                  onAlertRef.current(msg.text);
                }
              } else if (msg.type === "action_start" || msg.type === "action_complete") {
                if (onStreamEventRef.current) {
                  onStreamEventRef.current(msg);
                }
              }
            } catch (e) {
              console.error("Failed parsing socket data", e);
            }
          };

          ws.onerror = (e) => {
            console.error("Vocal WebSocket error", e);
          };

          ws.onclose = () => {
            if (!cancelled) addLog("[VOICE] Streaming connection disconnected.");
          };

          // Capture microphone stream
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              sampleRate: 16000,
              channelCount: 1,
            },
          });

          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            ws.close();
            return;
          }

          streamRef.current = stream;

          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          const audioCtx = new AudioCtx({ sampleRate: 16000 });
          audioCtxRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);

          // Add visual audio volume tracker
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          let lastTick = 0;
          const tick = (now: number) => {
            if (now - lastTick >= 100) { // Throttle to 10fps
              lastTick = now;
              const s = stateRef.current;
              if (s === "listening" || s === "idle") {
                analyser.getByteFrequencyData(buf);
                let sum = 0;
                for (let i = 0; i < buf.length; i++) sum += buf[i];
                const vol = Math.min(100, Math.floor((sum / buf.length / 128) * 100));
                if (onVolumeRef.current) onVolumeRef.current(vol);
              } else {
                if (onVolumeRef.current) onVolumeRef.current(0);
              }
            }
            volumeRafRef.current = requestAnimationFrame(tick);
          };
          volumeRafRef.current = requestAnimationFrame(tick);

          // Load Worklet
          const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: "application/javascript" });
          const workletUrl = URL.createObjectURL(blob);
          await audioCtx.audioWorklet.addModule(workletUrl);
          URL.revokeObjectURL(workletUrl);

          const workletNode = new AudioWorkletNode(audioCtx, "pcm-processor");
          workletNode.port.onmessage = (event) => {
            if (stateRef.current === "speaking") return; // Ignore audio while speaking
            const pcmBuffer = event.data;
            if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
              socketRef.current.send(pcmBuffer);
            }
          };

          workletNodeRef.current = workletNode;
          source.connect(workletNode);
          workletNode.connect(audioCtx.destination);

        } catch (err: any) {
          addLog(`[ERROR] WebSocket voice capture failed: ${err.message}. Falling back to browser speech.`);
          previousModeRef.current = "websocket";
          setUseWebSocketMode(false);
          saveLastEngineMode("browser");
        }
      } else {
        // ──────────────────────────────────────────────────────────────
        //  MODE B: BROWSER NATIVE RECOGNITION (Chrome)
        // ──────────────────────────────────────────────────────────────
        try {
          const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
          if (!SR) {
            addLog("[WARNING] Browser lacks native SpeechRecognition. Switching engine mode...");
            setUseWebSocketMode(true);
            return;
          }

          // Browser SpeechRecognition captures mic independently, so we use
          // mock volume fluctuations for the visual meter instead of a second getUserMedia
          let lastMockTick = 0;
          const mockVolley = (now: number) => {
            if (now - lastMockTick >= 100) {
              lastMockTick = now;
              const s = stateRef.current;
              if (s === "listening" || s === "idle") {
                const vol = Math.floor(Math.random() * 25) + 5;
                if (onVolumeRef.current) onVolumeRef.current(vol);
              } else {
                if (onVolumeRef.current) onVolumeRef.current(0);
              }
            }
            volumeRafRef.current = requestAnimationFrame(mockVolley);
          };
          volumeRafRef.current = requestAnimationFrame(mockVolley);

          const recognition = new SR();
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.maxAlternatives = 1;
          recognition.lang = "en-US";
          recognitionRef.current = recognition;

          recognition.onresult = (event: any) => {
            if (cancelled) return;
            if (stateRef.current === "speaking") return; // Ignore results while speaking to prevent looping
            let interim = "";
            let final = "";

            for (let i = event.resultIndex; i < event.results.length; i++) {
              const transcript = event.results[i][0].transcript;
              if (event.results[i].isFinal) {
                final += transcript;
              } else {
                interim += transcript;
              }
            }

            const currentState = stateRef.current;

            if (currentState === "idle") {
              const text = (interim || final).trim();
              if (!text) return;

              setInterimText(text);
              if (standbyFadeRef.current) clearTimeout(standbyFadeRef.current);
              standbyFadeRef.current = setTimeout(() => setInterimText(""), STANDBY_CAPTION_MS);

              const { matched, commandPart } = checkWakeWord(text);
              if (matched) {
                if (standbyFadeRef.current) { clearTimeout(standbyFadeRef.current); standbyFadeRef.current = null; }
                playWakeBeep();
                addLog("[WAKE] Active vocal synapse connection.");
                sessionActiveRef.current = true;
                commandFiredRef.current = false;
                setInterimText("");

                if (commandPart) {
                  addLog(`[WAKE] Inline execute: "${commandPart}"`);
                  dispatchCommand(commandPart);
                } else {
                  setState("listening");
                  resetSessionTimer();
                  addLog("[LISTENING] Active vocal target tracking.");
                }
              }
              return;
            }

            if (currentState === "listening") {
              if (commandFiredRef.current) return;
              const text = (interim || final).trim();
              if (!text) return;

              setInterimText(text);
              resetSessionTimer();

              if (silenceTimerRef.current) { clearTimeout(silenceTimerRef.current); silenceTimerRef.current = null; }

              if (final && final.trim()) {
                dispatchCommand(final.trim());
                return;
              }

              silenceTimerRef.current = setTimeout(() => {
                if (stateRef.current === "listening" && !commandFiredRef.current && text.trim()) {
                  dispatchCommand(text.trim());
                }
              }, SILENCE_TIMEOUT_MS);
            }
          };

          recognition.onend = () => {
            if (engineRunningRef.current && !cancelled) {
              try { recognition.start(); } catch (_) {}
            }
          };

          recognition.onerror = (e: any) => {
            if (e.error === "no-speech" || e.error === "aborted") return;
            console.error("[SPEECH] native engine error:", e.error);
            if (e.error === "network") {
              addLog("[WARNING] Google speech API network block. Attempting fallback to WebSocket stream...");
              previousModeRef.current = "browser";
              setUseWebSocketMode(true);
              saveLastEngineMode("websocket");
            }
          };

          engineRunningRef.current = true;
          recognition.start();
          addLog("[AUDIO] Browser native SpeechRecognition active.");

        } catch (err: any) {
          addLog(`[ERROR] SpeechRecognition fail: ${err.message}`);
          setVoiceActive(false);
        }
      }
    };

    setupEngine();

    return () => {
      cancelled = true;
      if (volumeRafRef.current) { cancelAnimationFrame(volumeRafRef.current); volumeRafRef.current = 0; }
      if (volumeIntervalRef.current) { clearInterval(volumeIntervalRef.current); volumeIntervalRef.current = null; }
      if (healthPollRef.current) { clearInterval(healthPollRef.current); healthPollRef.current = null; }
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (_) {}
      }
      if (socketRef.current) { socketRef.current.close(); socketRef.current = null; }
      if (workletNodeRef.current) { workletNodeRef.current.disconnect(); workletNodeRef.current = null; }
      if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
      if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
      clearAllTimers();
      if (sessionTimerRef.current) clearTimeout(sessionTimerRef.current);
      if (ttsSafetyRef.current) clearTimeout(ttsSafetyRef.current);
    };
  }, [voiceActive, useWebSocketMode]);

  const toggleVoiceControl = useCallback(() => {
    const next = !voiceActive;
    setVoiceActive(next);
    addLog(next ? "[SYSTEM] Vocal capture cores initialized." : "[SYSTEM] Vocal capture standby.");
    if (!next) setState("idle");
  }, [voiceActive, addLog, setState]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    addLog(`[SYSTEM] Vocalizer transmission ${next ? "SUSPENDED" : "ACTIVE"}.`);
  }, [muted, addLog]);

  const handleArcReactorClick = useCallback(() => {
    if (!voiceActive) { toggleVoiceControl(); return; }

    // Resume the AudioContext if it was suspended due to browser autoplay policies
    if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume();
    }

    if (jarvisState === "idle") {
      playWakeBeep();
      addLog("[WAKE] Core sync manual trigger.");
      sessionActiveRef.current = true;
      commandFiredRef.current = false;
      setState("listening");
      resetSessionTimer();
    } else if (jarvisState === "listening") {
      if (interimText.trim() && interimText !== "Listening...") {
        addLog(`[WAKE] Manual dispatch force lock: "${interimText}"`);
        dispatchCommand(interimText);
      } else {
        sessionActiveRef.current = false;
        clearAllTimers();
        setState("idle");
        setInterimText("");
        addLog("[SYSTEM] Cores standby.");
      }
    } else {
      sessionActiveRef.current = false;
      clearAllTimers();
      if (sessionTimerRef.current) clearTimeout(sessionTimerRef.current);
      if (ttsSafetyRef.current) clearTimeout(ttsSafetyRef.current);
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      setInterimText("");
      commandFiredRef.current = false;
      setState("idle");
      addLog("[SYSTEM] Cores standby.");
    }
  }, [voiceActive, jarvisState, toggleVoiceControl, playWakeBeep, addLog, setState, clearAllTimers, resetSessionTimer, interimText, dispatchCommand]);

  return {
    jarvisState,
    setJarvisState: setState,
    voiceActive,
    muted,
    pythonOnline,
    toggleVoiceControl,
    toggleMute,
    speakReply,
    handleArcReactorClick,
    interimText,
    startListening: () => {},
  };
}
