import os
import json
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(os.getenv("JARVIS_DATA_DIR") or Path(__file__).resolve().parent.parent)

# Load .env — search order: project root/.env.local -> jarvis-python/.env -> project root/.env
env_candidates = [
    BASE_DIR / ".env.local",  # project root/.env.local
    Path(__file__).resolve().parent / ".env",               # jarvis-python/.env
    Path(__file__).resolve().parent.parent / ".env",        # project root/.env
]
for candidate in env_candidates:
    if candidate.exists():
        load_dotenv(candidate)

WORKSPACE_DIR = BASE_DIR / "workspace"
MEMORY_DB_PATH = BASE_DIR / "jarvis-python" / "memory" / "jarvis_memory.db"

WORKSPACE_DIR.mkdir(exist_ok=True)
MEMORY_DB_PATH.parent.mkdir(parents=True, exist_ok=True)

NVIDIA_API_KEY = os.getenv("NVIDIA_API_KEY", "")
MODEL_DEFAULTS = json.loads(Path(__file__).with_name("model-defaults.json").read_text(encoding="utf-8"))


def model_setting(name, default, legacy):
    value = os.getenv(name, "").strip()
    return default if not value or value in legacy else value


NVIDIA_MODEL = model_setting("NVIDIA_MODEL", MODEL_DEFAULTS["text"], MODEL_DEFAULTS["legacyText"])
NVIDIA_BASE_URL = os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com")

HF_API_TOKEN = os.getenv("HF_API_TOKEN", "")

LLM_PROVIDER = os.getenv("LLM_PROVIDER", "nvidia")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = model_setting("OPENAI_MODEL", MODEL_DEFAULTS["openai"], MODEL_DEFAULTS["legacyOpenai"])
VISION_MODEL = model_setting("VISION_MODEL", MODEL_DEFAULTS["vision"], MODEL_DEFAULTS["legacyVision"])


def text_model(role):
    return model_setting(role + "_MODEL", NVIDIA_MODEL, MODEL_DEFAULTS["legacyText"])


ROUTER_MODEL = text_model("ROUTER")
CODER_MODEL = text_model("CODER")
RESEARCH_MODEL = text_model("RESEARCH")
SYSTEM_MODEL = text_model("SYSTEM")
FILE_MODEL = text_model("FILE")
MEMORY_MODEL = text_model("MEMORY")
RESPONDER_MODEL = text_model("RESPONDER")
PLANNER_MODEL = text_model("PLANNER")
