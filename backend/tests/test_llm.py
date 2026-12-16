"""GeminiLLM against a fake google-genai client: message mapping, tool config, retries. No network."""
import pytest
from google.genai import errors, types

from backend.datasets import llm as llm_module
from backend.datasets.llm import GeminiLLM, LLMBusy, LLMError, ModelTurn


class FakeModels:
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    def generate_content(self, model, contents, config):
        self.calls.append({"model": model, "contents": contents, "config": config})
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def make(outcomes) -> GeminiLLM:
    gemini = GeminiLLM.__new__(GeminiLLM)  # skip __init__: no real client or credentials
    gemini._types = types
    gemini.models = ["test-model"]
    gemini.client = type("Client", (), {"models": FakeModels(outcomes)})()
    return gemini


def tool_response(name, args):
    part = types.Part(function_call=types.FunctionCall(name=name, args=args))
    return types.GenerateContentResponse(candidates=[types.Candidate(content=types.Content(role="model", parts=[part]))])


def text_response(text):
    return types.GenerateContentResponse(candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part(text=text)]))])


def api_error(code):
    return errors.APIError(code, {"error": {"code": code, "message": "x", "status": "X"}})


@pytest.fixture(autouse=True)
def no_sleep(monkeypatch):
    monkeypatch.setattr(llm_module.time, "sleep", lambda s: None)


TOOLS = [{"name": "run_sql", "description": "d", "parameters": {"type": "object", "properties": {"sql": {"type": "string"}}, "required": ["sql"]}}]


def test_chat_step_maps_messages_and_forces_tool_calls():
    gemini = make([tool_response("run_sql", {"sql": "SELECT 1"})])
    earlier = ModelTurn(calls=[], raw=types.Content(role="model", parts=[types.Part(text="raw")]))
    messages = [
        {"role": "user", "text": "old question"},
        {"role": "model", "text": "old answer"},
        {"role": "user", "text": "new question"},
        {"role": "model", "turn": earlier},
        {"role": "tool", "responses": [("run_sql", {"rows": [[1]]})]},
    ]
    turn = gemini.chat_step("system", messages, TOOLS)

    assert [(c.name, c.args) for c in turn.calls] == [("run_sql", {"sql": "SELECT 1"})]
    assert turn.raw.role == "model"
    call = gemini.client.models.calls[0]
    contents = call["contents"]
    assert [c.role for c in contents] == ["user", "model", "user", "model", "user"]
    assert contents[3] is earlier.raw  # passed back unchanged (keeps thought signatures)
    assert contents[4].parts[0].function_response.name == "run_sql"
    config = call["config"]
    assert config.tool_config.function_calling_config.mode == "ANY"
    assert config.automatic_function_calling.disable is True
    assert config.tools[0].function_declarations[0].name == "run_sql"


def test_chat_step_without_tool_call_is_an_error():
    with pytest.raises(LLMError):
        make([text_response("hello")]).chat_step("s", [{"role": "user", "text": "q"}], TOOLS)


def test_generate_json():
    gemini = make([text_response('{"title": "T"}')])
    assert gemini.generate_json("s", "p", {"type": "object"}) == {"title": "T"}
    assert gemini.client.models.calls[0]["config"].response_mime_type == "application/json"
    with pytest.raises(LLMError, match="invalid JSON"):
        make([text_response("not json")]).generate_json("s", "p", {})


def test_retries_once_then_maps_errors():
    gemini = make([api_error(503), text_response("{}")])
    assert gemini.generate_json("s", "p", {}) == {}
    assert len(gemini.client.models.calls) == 2

    with pytest.raises(LLMBusy):
        make([api_error(429), api_error(429)]).generate_json("s", "p", {})
    bad = make([api_error(400)])
    with pytest.raises(LLMError, match="400"):
        bad.generate_json("s", "p", {})
    assert len(bad.client.models.calls) == 1  # client errors are not retried
    with pytest.raises(LLMError, match="unreachable"):
        make([TimeoutError(), TimeoutError()]).generate_json("s", "p", {})


def test_falls_back_to_next_model_when_one_is_gated_or_missing():
    gemini = make([api_error(403), text_response('{"a": 1}'), text_response('{"b": 2}')])
    gemini.models = ["gemini-new", "gemini-stable"]
    assert gemini.generate_json("s", "p", {}) == {"a": 1}
    assert [c["model"] for c in gemini.client.models.calls] == ["gemini-new", "gemini-stable"]
    assert gemini.generate_json("s", "p", {}) == {"b": 2}  # stays on the working model
    assert gemini.client.models.calls[-1]["model"] == "gemini-stable"

    last = make([api_error(404)])
    last.models = ["only-model"]
    with pytest.raises(LLMError, match="404"):
        last.generate_json("s", "p", {})
