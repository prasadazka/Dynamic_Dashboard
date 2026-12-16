"""Gemini on Vertex AI. The rest of the code only uses generate_json() and chat_step()."""
from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from typing import Any, Optional, Protocol

log = logging.getLogger(__name__)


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

    def __init__(self, models: list[str], project: str, location: str, timeout_s: float = 60):
        """models: preferred first. A model that is gated (403) or missing (404) is dropped
        for the life of the process and the next one is used."""
        from google import genai
        from google.genai import types

        self._types = types
        self.models = list(models)
        self.client = genai.Client(
            vertexai=True, project=project, location=location, http_options=types.HttpOptions(timeout=int(timeout_s * 1000))
        )

    def _call(self, contents, config):
        from google.genai import errors

        attempt = 1
        while True:
            try:
                return self.client.models.generate_content(model=self.models[0], contents=contents, config=config)
            except errors.APIError as e:
                if e.code in (403, 404) and len(self.models) > 1:
                    log.warning("Gemini model %s unavailable (%s); switching to %s", self.models[0], e.code, self.models[1])
                    self.models = self.models[1:]
                    attempt = 1
                    continue
                if attempt == 1 and e.code in (429, 500, 502, 503, 504):
                    attempt = 2
                    time.sleep(2)
                    continue
                if e.code == 429:
                    raise LLMBusy("The AI service is busy.") from e
                raise LLMError(f"AI service error ({e.code}).") from e
            except Exception as e:  # network errors and timeouts
                if attempt == 1:
                    attempt = 2
                    time.sleep(2)
                    continue
                raise LLMError(f"AI service unreachable ({type(e).__name__}).") from e

    def generate_json(self, system: str, prompt: str, schema: dict) -> dict:
        t = self._types
        config = t.GenerateContentConfig(
            system_instruction=system, temperature=0.2, response_mime_type="application/json", response_json_schema=schema
        )
        response = self._call(prompt, config)
        try:
            return json.loads(response.text)
        except (TypeError, ValueError) as e:
            raise LLMError("AI returned invalid JSON.") from e

    def chat_step(self, system: str, messages: list[dict], tools: list[dict]) -> ModelTurn:
        t = self._types
        declarations = [
            t.FunctionDeclaration(name=x["name"], description=x["description"], parameters_json_schema=x["parameters"]) for x in tools
        ]
        config = t.GenerateContentConfig(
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


def make_llm(models: list[str], project: str, location: str, enabled: bool = True) -> Optional[GeminiLLM]:
    if not enabled or not models:
        return None
    try:
        return GeminiLLM(models=models, project=project, location=location)
    except Exception as e:  # missing credentials etc.: run without AI
        log.warning("Gemini disabled: %s", e)
        return None
