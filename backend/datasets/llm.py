"""Gemini on Vertex AI. The rest of the code only uses generate_json() and chat_step()."""
from __future__ import annotations

import functools
import json
import logging
import threading
import time
from dataclasses import dataclass
from typing import Any, Optional, Protocol

log = logging.getLogger(__name__)
_now = time.monotonic  # a module attribute so tests can move the clock
RETRY_DELAY_S = 2
RETRY_CODES = (429, 500, 502, 503, 504)
# GEMINI_THINKING: "default" sends no thinking config (the model's own default); the others set
# ThinkingConfig(thinking_level=...). A model that rejects the level (e.g. MINIMAL on models that
# do not offer it) is then called without a thinking config.
THINKING_LEVELS = ("default", "minimal", "low", "medium", "high")


class LLMError(Exception):
    """The AI call failed."""


class LLMBusy(LLMError):
    """The AI service is rate-limiting us."""


@dataclass
class ToolCall:
    name: str
    args: dict[str, Any]


@dataclass
class ModelTurn:
    calls: list[ToolCall]
    raw: Any = None  # provider content, passed back unchanged on the next step


class LLM(Protocol):
    def generate_json(self, system: str, prompt: str, schema: dict) -> dict: ...

    def chat_step(self, system: str, messages: list[dict], tools: list[dict]) -> ModelTurn: ...


class GeminiLLM:
    """Messages are dicts:
    {"role": "user", "text": ...}
    {"role": "model", "text": ...}            (earlier answers, from history)
    {"role": "model", "turn": ModelTurn}      (a tool-calling step)
    {"role": "tool", "responses": [(name, result_dict), ...]}
    """

    def __init__(self, models: list[str], project: str, location: str, timeout_s: float = 60, thinking: str = "default"):
        """models: preferred first. A model that is gated (403) or missing (404) is dropped
        for the life of the process and the next one is used. timeout_s bounds one request;
        a call does not start another request after 1.5 x timeout_s. thinking: one of
        THINKING_LEVELS; a model that rejects it is called without a thinking config from then on."""
        from google import genai
        from google.genai import types

        if not models:
            raise ValueError("GeminiLLM needs at least one model")
        if thinking not in THINKING_LEVELS:
            raise ValueError(f"Unknown thinking level {thinking!r}; use one of {', '.join(THINKING_LEVELS)}")
        self._types = types
        self.models = list(models)  # replaced whole under _lock, never mutated in place
        self.timeout_s = timeout_s
        self.thinking = thinking
        self._no_thinking: frozenset[str] = frozenset()  # models that rejected the level; replaced whole under _lock
        self._lock = threading.Lock()
        self.client = genai.Client(
            vertexai=True, project=project, location=location, http_options=types.HttpOptions(timeout=int(timeout_s * 1000))
        )

    def _drop(self, model: str) -> bool:
        """Drop a gated or missing model if it is still first and others remain.
        Returns True if a different model is now first, so the call can go on."""
        with self._lock:
            if self.models[0] == model and len(self.models) > 1:
                self.models = self.models[1:]
                log.warning("Gemini model %s unavailable; switching to %s", model, self.models[0])
            return self.models[0] != model

    def _thinking_config(self, model: str):
        if self.thinking == "default" or model in self._no_thinking:
            return None
        return self._types.ThinkingConfig(thinking_level=self.thinking.upper())

    def _reject_thinking(self, model: str, e: Exception) -> bool:
        """The model refused the thinking level: call it without one from now on (logged once)."""
        message = str(getattr(e, "message", "") or e).lower()
        if getattr(e, "code", None) != 400 or "thinking" not in message:
            return False
        with self._lock:
            if model not in self._no_thinking:
                self._no_thinking = self._no_thinking | {model}
                log.warning("Gemini model %s rejects thinking level %s; calling it without one", model, self.thinking)
        return True

    def _call(self, contents, config: dict):
        """config: GenerateContentConfig arguments; the thinking config is added per model."""
        from google.genai import errors

        transient, timeouts, not_configured = _error_kinds()
        deadline = _now() + self.timeout_s * 1.5
        attempt = 1
        while True:
            model = self.models[0]
            thinking = self._thinking_config(model)
            full = self._types.GenerateContentConfig(**config, thinking_config=thinking)
            try:
                return self.client.models.generate_content(model=model, contents=contents, config=full)
            except errors.APIError as e:
                if thinking is not None and self._reject_thinking(model, e) and _now() < deadline:
                    continue  # the same model again, without the thinking config
                if e.code in (403, 404):
                    log.warning("Gemini model %s: %s %s", model, e.code, e.status)
                    if self._drop(model) and _now() < deadline:
                        attempt = 1  # the new model gets its own retry
                        continue
                    raise LLMError(f"AI service error ({e.code}).") from e
                if e.code in RETRY_CODES and attempt == 1 and _now() + RETRY_DELAY_S < deadline:
                    log.info("Gemini model %s: %s %s; retrying", model, e.code, e.status)
                    attempt = 2
                    time.sleep(RETRY_DELAY_S)
                    continue
                log.warning("Gemini model %s: %s %s", model, e.code, e.status)
                if e.code == 429:
                    raise LLMBusy("The AI service is busy.") from e
                raise LLMError(f"AI service error ({e.code}).") from e
            except transient as e:  # the request did not get through: worth one more try
                if attempt == 1 and _now() + RETRY_DELAY_S < deadline:
                    log.info("Gemini model %s: %s; retrying", model, type(e).__name__)
                    attempt = 2
                    time.sleep(RETRY_DELAY_S)
                    continue
                log.warning("Gemini model %s unreachable: %s", model, type(e).__name__)
                raise LLMError(f"AI service unreachable ({type(e).__name__}).") from e
            except timeouts as e:  # already waited timeout_s: do not wait that long again
                log.warning("Gemini model %s timed out: %s", model, type(e).__name__)
                raise LLMError("AI service timed out.") from e
            except not_configured as e:
                log.warning("Gemini credentials unavailable: %s", type(e).__name__)
                raise LLMError("AI service is not configured.") from e
            except Exception as e:  # a bug, e.g. an unserializable tool result: never retried
                log.exception("Unexpected error calling Gemini model %s", model)
                raise LLMError(f"AI call failed ({type(e).__name__}).") from e

    def generate_json(self, system: str, prompt: str, schema: dict) -> dict:
        config = dict(system_instruction=system, temperature=0.2, response_mime_type="application/json", response_json_schema=schema)
        response = self._call(prompt, config)
        try:
            data = json.loads(response.text)
        except (TypeError, ValueError) as e:
            raise LLMError("AI returned invalid JSON.") from e
        if not isinstance(data, dict):
            raise LLMError("AI returned invalid JSON.")
        return data

    def chat_step(self, system: str, messages: list[dict], tools: list[dict]) -> ModelTurn:
        t = self._types
        declarations = [
            t.FunctionDeclaration(name=x["name"], description=x["description"], parameters_json_schema=x["parameters"]) for x in tools
        ]
        config = dict(
            system_instruction=system,
            temperature=0.1,
            tools=[t.Tool(function_declarations=declarations)],
            tool_config=t.ToolConfig(function_calling_config=t.FunctionCallingConfig(mode="ANY")),
            automatic_function_calling=t.AutomaticFunctionCallingConfig(disable=True),
        )
        response = self._call([self._content(m) for m in messages], config)
        calls = [ToolCall(name=c.name, args=dict(c.args or {})) for c in (response.function_calls or [])]
        if not calls:
            raise LLMError("AI returned no tool call.")
        return ModelTurn(calls=calls, raw=response.candidates[0].content)

    def _content(self, m: dict):
        t = self._types
        if m["role"] == "user":
            return t.Content(role="user", parts=[t.Part.from_text(text=m["text"])])
        if m["role"] == "model" and "turn" in m:
            return m["turn"].raw
        if m["role"] == "model":
            return t.Content(role="model", parts=[t.Part.from_text(text=m["text"])])
        if m["role"] == "tool":
            return t.Content(role="user", parts=[t.Part.from_function_response(name=n, response=r) for n, r in m["responses"]])
        raise ValueError(f"Unknown message role {m['role']!r}")


@functools.lru_cache(maxsize=1)
def _error_kinds() -> tuple[tuple[type[BaseException], ...], ...]:
    """(transient, timeouts, not_configured) exception classes from the HTTP stacks google-genai
    can use: httpx2 (its default), httpx, and requests (mTLS) with google-auth."""
    transient: list[type[BaseException]] = [ConnectionError]
    timeouts: list[type[BaseException]] = [TimeoutError]
    not_configured: list[type[BaseException]] = []
    for name in ("httpx2", "httpx"):
        try:
            mod = __import__(name)
        except ImportError:
            continue
        # Connection failures and dropped connections. Read/write timeouts are not retried.
        transient += [mod.ConnectTimeout, mod.PoolTimeout, mod.NetworkError, mod.RemoteProtocolError]
        timeouts += [mod.TimeoutException]
    try:
        import requests

        transient += [requests.ConnectionError]
        timeouts += [requests.Timeout]
    except ImportError:
        pass
    try:
        from google.auth import exceptions as auth

        transient += [auth.TransportError]
        not_configured += [auth.DefaultCredentialsError, auth.RefreshError]
    except ImportError:
        pass
    return tuple(transient), tuple(timeouts), tuple(not_configured)


def make_llm(
    models: list[str], project: str, location: str, enabled: bool = True, timeout_s: float = 60, thinking: str = "default"
) -> Optional[GeminiLLM]:
    if not enabled or not models:
        return None
    try:
        return GeminiLLM(models=models, project=project, location=location, timeout_s=timeout_s, thinking=thinking)
    except Exception as e:  # missing credentials etc.: run without AI
        log.warning("Gemini disabled: %s", e)
        return None
