import json
from abc import ABC, abstractmethod
from state import JarvisState, PlannerResult

try:
    from langchain_openai import ChatOpenAI
except ImportError:
    ChatOpenAI = None


def extract_json(text: str) -> dict:
    decoder = json.JSONDecoder()
    idx = text.find('{')
    if idx == -1:
        return {}
    try:
        obj, _ = decoder.raw_decode(text, idx)
        return obj
    except json.JSONDecodeError:
        pass
    end = text.rfind('}')
    if end > idx:
        try:
            return json.loads(text[idx:end+1])
        except json.JSONDecodeError:
            pass
    return {}


class BasePlanner(ABC):
    def __init__(self, name: str, llm):
        self.name = name
        self.llm = llm

    @abstractmethod
    def execute(self, state: JarvisState) -> PlannerResult:
        pass

    def _call_llm(self, system: str, user: str) -> str:
        if self.llm is None:
            return f"Error: No LLM configured for planner '{self.name}'"
        try:
            response = self.llm.invoke([
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ])
            return response.content if hasattr(response, 'content') else str(response)
        except Exception as e:
            return f"Error: {e}"
