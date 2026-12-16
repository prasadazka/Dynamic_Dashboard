"""A scripted stand-in for Gemini, used by tests."""
from __future__ import annotations

from backend.datasets.llm import LLMError, ModelTurn, ToolCall


class FakeLLM:
    def __init__(self, plan=None, turns=None, fail: Exception | None = None):
        self.plan = plan
        self.turns = list(turns or [])
        self.fail = fail
        self.json_calls: list[tuple[str, str]] = []
        self.chat_calls: list[dict] = []

    def generate_json(self, system, prompt, schema):
        self.json_calls.append((system, prompt))
        if self.fail:
            raise self.fail
        return self.plan

    def chat_step(self, system, messages, tools):
        self.chat_calls.append({"system": system, "messages": list(messages), "tools": [t["name"] for t in tools]})
        if self.fail:
            raise self.fail
        if not self.turns:
            raise LLMError("no scripted turn left")
        return self.turns.pop(0)


def turn(*calls: tuple[str, dict]) -> ModelTurn:
    """turn(("run_sql", {"sql": "..."})) -> ModelTurn with those tool calls."""
    return ModelTurn(calls=[ToolCall(name=n, args=a) for n, a in calls])
