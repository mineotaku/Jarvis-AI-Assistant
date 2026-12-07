import os
from dataclasses import dataclass, field
from typing import Optional
from langchain_openai import ChatOpenAI

from config import (
    MODEL_DEFAULTS, NVIDIA_API_KEY, NVIDIA_BASE_URL, LLM_PROVIDER,
    OPENAI_API_KEY, OPENAI_MODEL, HF_API_TOKEN,
    ROUTER_MODEL, CODER_MODEL, RESEARCH_MODEL, VISION_MODEL,
    SYSTEM_MODEL, FILE_MODEL, MEMORY_MODEL, RESPONDER_MODEL,
    PLANNER_MODEL,
)


@dataclass
class ModelSpec:
    name: str
    model_id: str
    temperature: float = 0.2
    max_tokens: int = 1024
    is_vision: bool = False


MODEL_SPECS = {
    "router": ModelSpec("router", ROUTER_MODEL, temperature=0.1, max_tokens=256),
    "coder": ModelSpec("coder", CODER_MODEL, temperature=0.1, max_tokens=2048),
    "research": ModelSpec("research", RESEARCH_MODEL, temperature=0.2, max_tokens=1024),
    "vision": ModelSpec("vision", VISION_MODEL, temperature=0.2, max_tokens=512, is_vision=True),
    "system": ModelSpec("system", SYSTEM_MODEL, temperature=0.2, max_tokens=1024),
    "file": ModelSpec("file", FILE_MODEL, temperature=0.1, max_tokens=2048),
    "memory": ModelSpec("memory", MEMORY_MODEL, temperature=0.1, max_tokens=512),
    "responder": ModelSpec("responder", RESPONDER_MODEL, temperature=0.3, max_tokens=512),
    "planner": ModelSpec("planner", PLANNER_MODEL, temperature=0.2, max_tokens=1024),
}


class ModelRegistry:
    def __init__(self):
        self._instances: dict[str, ChatOpenAI] = {}

    def _build_llm(self, spec: ModelSpec) -> ChatOpenAI:
        if HF_API_TOKEN and LLM_PROVIDER == "huggingface":
            return ChatOpenAI(
                model=spec.model_id,
                api_key=HF_API_TOKEN,
                base_url=f"https://api-inference.huggingface.co/models/{spec.model_id}/v1",
                temperature=spec.temperature,
                max_tokens=spec.max_tokens,
            )
        elif LLM_PROVIDER == "openai" and OPENAI_API_KEY:
            return ChatOpenAI(
                model=OPENAI_MODEL,
                api_key=OPENAI_API_KEY,
                max_completion_tokens=spec.max_tokens,
                **({"reasoning_effort": "none"} if OPENAI_MODEL == MODEL_DEFAULTS["openai"] else {}),
            )
        elif NVIDIA_API_KEY:
            return ChatOpenAI(
                model=spec.model_id,
                api_key=NVIDIA_API_KEY,
                **({"extra_body": {"chat_template_kwargs": {"enable_thinking": False}}} if spec.model_id == MODEL_DEFAULTS["text"] else {}),
                base_url=f"{NVIDIA_BASE_URL}/v1",
                temperature=spec.temperature,
                max_tokens=spec.max_tokens,
            )
        else:
            print(f"[ModelRegistry] WARNING: No LLM configured for {spec.name}. Set NVIDIA_API_KEY, OPENAI_API_KEY or HF_API_TOKEN.")
            return None

    def get(self, name: str) -> ChatOpenAI:
        if name not in self._instances:
            spec = MODEL_SPECS.get(name)
            if not spec:
                print(f"[ModelRegistry] Warning: Model '{name}' not found, falling back to 'planner'")
                spec = ModelSpec(name, PLANNER_MODEL)
            self._instances[name] = self._build_llm(spec)
        return self._instances[name]

    def get_spec(self, name: str) -> ModelSpec:
        spec = MODEL_SPECS.get(name)
        if not spec:
            raise KeyError(f"Unknown model: {name}")
        return spec

    def get_available(self) -> dict:
        return {name: OPENAI_MODEL if LLM_PROVIDER == "openai" else spec.model_id for name, spec in MODEL_SPECS.items()}


registry = ModelRegistry()
