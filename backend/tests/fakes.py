"""A scripted stand-in for Gemini, used by tests.

chat_step checks messages the way GeminiLLM._content maps them, so a message the real
client would reject (or that json.dumps can't send) fails the test instead of passing silently.
"""
from __future__ import annotations

import json

from backend.datasets.llm import LLMError, ModelTurn, ToolCall


class FakeLLM:
    def __init__(
        self,
        plan=None,
        turns=None,
        fail: Exception | None = None,
        *,
        fail_json: Exception | None = None,
        fail_chat: Exception | None = None,
    ):
        """fail makes both methods raise; fail_json / fail_chat make only one of them raise."""
        self.plan = plan
        self.turns = list(turns or [])
        self.fail = fail
        self.fail_json = fail_json
        self.fail_chat = fail_chat
        self.json_calls: list[tuple[str, str]] = []
        self.chat_calls: list[dict] = []

    def generate_json(self, system, prompt, schema):
        self.json_calls.append((system, prompt))
        assert isinstance(system, str) and isinstance(prompt, str), "system and prompt must be strings"
        assert isinstance(schema, dict), "schema must be a dict"
        if self.fail_json or self.fail:
            raise self.fail_json or self.fail
        assert self.plan is not None, "FakeLLM.generate_json called but no plan was scripted"
        assert isinstance(self.plan, dict), "GeminiLLM.generate_json only returns dicts; script a dict plan"
        return self.plan

    def chat_step(self, system, messages, tools):
        self.chat_calls.append({"system": system, "messages": list(messages), "tools": [t["name"] for t in tools]})
        assert isinstance(system, str), "system must be a string"
        for t in tools:
            assert {"name", "description", "parameters"} <= set(t), f"tool declaration missing keys: {t!r}"
        assert messages, "chat_step needs at least one message"
        for m in messages:
            _check_message(m)
        if self.fail_chat or self.fail:
            raise self.fail_chat or self.fail
        if not self.turns:
            raise LLMError("no scripted turn left")
        return self.turns.pop(0)


def _check_message(m) -> None:
    """The shapes GeminiLLM._content accepts, with tool results that the SDK can JSON-encode."""
    assert isinstance(m, dict) and "role" in m, f"message must be a dict with a role: {m!r}"
    role = m["role"]
    if role == "user" or (role == "model" and "turn" not in m):
        assert isinstance(m.get("text"), str), f"{role} message needs a 'text' string: {m!r}"
    elif role == "model":
        assert isinstance(m["turn"], ModelTurn), f"model turn must be a ModelTurn: {m!r}"
    elif role == "tool":
        responses = m.get("responses")
        assert isinstance(responses, list) and responses, f"tool message needs a non-empty 'responses' list: {m!r}"
        for r in responses:
            assert isinstance(r, tuple) and len(r) == 2, f"tool response must be a (name, dict) tuple: {r!r}"
            name, result = r
            assert isinstance(name, str) and isinstance(result, dict), f"tool response must be (str, dict): {r!r}"
            try:
                json.dumps(result, allow_nan=False)
            except (TypeError, ValueError) as e:
                raise AssertionError(f"tool result for {name!r} can't be sent to Gemini: {e}") from e
    else:
        raise AssertionError(f"unknown message role {role!r}")


def turn(*calls: tuple[str, dict]) -> ModelTurn:
    """turn(("run_sql", {"sql": "..."})) -> ModelTurn with those tool calls."""
    return ModelTurn(calls=[ToolCall(name=n, args=a) for n, a in calls])


class EchoNarrator(FakeLLM):
    """Answers the analytics narrative prompt with each fact's own sentences (so every number checks out)."""

    def generate_json(self, system, prompt, schema):
        self.json_calls.append((system, prompt))
        if self.fail_json or self.fail:
            raise self.fail_json or self.fail
        facts = [json.loads(line) for line in prompt.splitlines() if line.startswith("{")]
        return {"insights": [{"fact_ids": [f["id"]], "headline": "AI: " + f["headline"], "detail": f["detail"], "sentiment": "neutral"} for f in facts[:6]]}
