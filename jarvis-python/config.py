import os
from pathlib import Path
from dotenv import load_dotenv

# Load .env — search order: project root/.env.local -> jarvis-python/.env -> project root/.env
env_candidates = [
    Path(__file__).resolve().parent.parent / ".env.local",  # project root/.env.local
    Path(__file__).resolve().parent / ".env",               # jarvis-python/.env
    Path(__file__).resolve().parent.parent / ".env",        # project root/.env
]
for candidate in env_candidates:
    if candidate.exists():
        load_dotenv(candidate)

BASE_DIR = Path(__file__).resolve().parent.parent
WORKSPACE_DIR = BASE_DIR / "workspace"
MEMORY_DB_PATH = BASE_DIR / "jarvis-python" / "memory" / "jarvis_memory.db"

WORKSPACE_DIR.mkdir(exist_ok=True)
MEMORY_DB_PATH.parent.mkdir(parents=True, exist_ok=True)

NVIDIA_API_KEY = os.getenv("NVIDIA_API_KEY", "")
NVIDIA_MODEL = os.getenv("NVIDIA_MODEL", "meta/llama-3.3-70b-instruct")
NVIDIA_BASE_URL = os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com")

HF_API_TOKEN = os.getenv("HF_API_TOKEN", "")

LLM_PROVIDER = os.getenv("LLM_PROVIDER", "nvidia")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")

# ── Specialized Model Configuration ────────────────────────────────────
# Each task uses a model optimized for its specific purpose.
# All models use the NVIDIA NIM API by default, but can be overridden.

# Intent Router (fastest possible — sub-200ms classification)
ROUTER_MODEL = os.getenv("ROUTER_MODEL", "meta/llama-3.2-3b-instruct")

# Code Generation (code-specialized for file/script creation)
CODER_MODEL = os.getenv("CODER_MODEL", "meta/llama-3.1-8b-instruct")

# Research / Web Search (fast, general purpose)
RESEARCH_MODEL = os.getenv("RESEARCH_MODEL", "meta/llama-3.1-8b-instruct")

# Vision / Screen Analysis (multimodal)
VISION_MODEL = os.getenv("VISION_MODEL", "meta/llama-3.2-11b-vision-instruct")

# System / App Control (fast, general purpose)
SYSTEM_MODEL = os.getenv("SYSTEM_MODEL", "meta/llama-3.1-8b-instruct")

# File Operations (code-specialized for file content generation)
FILE_MODEL = os.getenv("FILE_MODEL", "meta/llama-3.1-8b-instruct")

# Memory Management (fast)
MEMORY_MODEL = os.getenv("MEMORY_MODEL", "meta/llama-3.2-3b-instruct")

# Response Generation (fast, natural tone for speech)
RESPONDER_MODEL = os.getenv("RESPONDER_MODEL", "meta/llama-3.1-8b-instruct")

# General Planner (used by MessagingPlanner and other general-purpose planners)
PLANNER_MODEL = os.getenv("PLANNER_MODEL", "meta/llama-3.1-8b-instruct")
