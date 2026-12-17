"""GeminiLLM against a fake google-genai client: message mapping, tool config, retries. No network."""
import datetime as dt
import decimal
import logging
import threading

import httpx
import httpx2
import pytest
from google.auth import exceptions as google_auth_exceptions
from google.genai import errors, types

from backend.datasets import llm as llm_module
from backend.datasets.llm import GeminiLLM, LLMBusy, LLMError, ModelTurn
from backend.tests.fakes import FakeLLM, turn


class FakeModels:
    def __init__(self, outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    def generate_content(self, model, contents, config):
        self.calls.append({"model": model, "contents": contents, "config": config})
        outcome = self.outcomes.pop(0)
        if callable(outcome):  # a function that raises or returns, e.g. to move a fake clock
            outcome = outcome()
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def make(outcomes, thinking="default") -> GeminiLLM:
    gemini = GeminiLLM.__new__(GeminiLLM)  # skip __init__: no real client or credentials
    gemini._types = types
    gemini.models = ["test-model"]
    gemini.timeout_s = 60
    gemini.thinking = thinking
    gemini._no_thinking = frozenset()
    gemini._lock = threading.Lock()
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
        make([httpx2.ConnectError("refused"), httpx2.ConnectError("refused")]).generate_json("s", "p", {})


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


# --- concurrency ----------------------------------------------------------------------


def _gated(first_model, n_threads):
    """A client where the first model answers 403 only after every thread is in flight on it."""
    barrier = threading.Barrier(n_threads, timeout=5)

    class Models:
        def __init__(self):
            self.calls = []

        def generate_content(self, model, contents, config):
            self.calls.append(model)
            if model == first_model:
                barrier.wait()
                raise api_error(403)
            return text_response("{}")

    return Models()


def _run_threads(gemini, n):
    results = []

    def run():
        try:
            results.append(gemini.generate_json("s", "p", {}))
        except BaseException as e:  # noqa: BLE001 - collected for the assertion
            results.append(e)

    threads = [threading.Thread(target=run) for _ in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(10)
    return results


@pytest.mark.parametrize("models, left", [(["A", "B"], ["B"]), (["A", "B", "C"], ["B", "C"])])
def test_concurrent_403s_drop_the_gated_model_once(models, left):
    gemini = make([])
    gemini.models = list(models)
    gemini.client.models = _gated("A", 2)

    assert _run_threads(gemini, 2) == [{}, {}]
    assert gemini.models == left  # dropped once, not once per thread
    assert gemini.generate_json("s", "p", {}) == {}


def test_concurrent_403s_on_the_last_model_keep_it():
    gemini = make([])
    gemini.models = ["A"]
    gemini.client.models = _gated("A", 2)

    results = _run_threads(gemini, 2)
    assert all(isinstance(r, LLMError) and "403" in str(r) for r in results)
    assert gemini.models == ["A"]  # never empty


# --- error mapping ----------------------------------------------------------------------


def test_5xx_twice_is_an_error_not_busy():
    gemini = make([api_error(503), api_error(503)])
    with pytest.raises(LLMError, match="503") as info:
        gemini.generate_json("s", "p", {})
    assert not isinstance(info.value, LLMBusy)
    assert isinstance(info.value.__cause__, errors.APIError)
    assert len(gemini.client.models.calls) == 2


@pytest.mark.parametrize("error", [
    httpx.ConnectError("refused"),
    httpx2.ConnectError("refused"),
    httpx2.ConnectTimeout("connect timed out"),
    httpx2.RemoteProtocolError("server disconnected"),
    google_auth_exceptions.TransportError("token refresh failed"),
])
def test_network_error_is_retried_once(error):
    gemini = make([error, text_response('{"ok": true}')])
    assert gemini.generate_json("s", "p", {}) == {"ok": True}
    assert len(gemini.client.models.calls) == 2

    gemini = make([error, error])
    with pytest.raises(LLMError, match="unreachable") as info:
        gemini.generate_json("s", "p", {})
    assert info.value.__cause__ is error


@pytest.mark.parametrize("error", [httpx2.ReadTimeout("read timed out"), httpx.ReadTimeout("read timed out"), TimeoutError()])
def test_read_timeout_is_not_retried(error):
    gemini = make([error, text_response("{}")])
    with pytest.raises(LLMError, match="timed out") as info:
        gemini.generate_json("s", "p", {})
    assert info.value.__cause__ is error
    assert len(gemini.client.models.calls) == 1


@pytest.mark.parametrize("error", [
    google_auth_exceptions.DefaultCredentialsError("no ADC"),
    google_auth_exceptions.RefreshError("invalid_grant"),
])
def test_credential_problems_are_not_configured_and_not_retried(error):
    gemini = make([error, text_response("{}")])
    with pytest.raises(LLMError, match="not configured") as info:
        gemini.generate_json("s", "p", {})
    assert info.value.__cause__ is error
    assert len(gemini.client.models.calls) == 1


def test_unexpected_error_is_logged_and_not_retried(caplog):
    bug = TypeError("Object of type date is not JSON serializable")
    gemini = make([bug, text_response("{}")])
    with caplog.at_level(logging.ERROR, logger=llm_module.log.name):
        with pytest.raises(LLMError) as info:
            gemini.generate_json("s", "p", {})
    assert info.value.__cause__ is bug
    assert len(gemini.client.models.calls) == 1
    assert any(r.exc_info and r.exc_info[1] is bug for r in caplog.records)


def test_api_error_is_logged_without_the_prompt(caplog):
    error = errors.APIError(400, {"error": {"code": 400, "message": "bad", "status": "INVALID_ARGUMENT"}})
    gemini = make([error])
    with caplog.at_level(logging.WARNING, logger=llm_module.log.name):
        with pytest.raises(LLMError, match="400") as info:
            gemini.generate_json("s", "SECRET PROMPT", {})
    assert info.value.__cause__ is error
    text = caplog.text
    assert "400" in text and "INVALID_ARGUMENT" in text
    assert "SECRET PROMPT" not in text


def test_fallback_then_503_retries_on_the_new_model():
    gemini = make([api_error(403), api_error(503), text_response('{"a": 1}')])
    gemini.models = ["A", "B"]
    assert gemini.generate_json("s", "p", {}) == {"a": 1}
    assert [c["model"] for c in gemini.client.models.calls] == ["A", "B", "B"]
    assert gemini.models == ["B"]


def test_no_retry_is_started_past_the_deadline(monkeypatch):
    clock = {"now": 1000.0}
    monkeypatch.setattr(llm_module, "_now", lambda: clock["now"])

    def slow_503():
        clock["now"] += 89  # the deadline is 1.5 x 60 s = 90 s; a retry would start after it
        raise api_error(503)

    gemini = make([slow_503, text_response("{}")])
    with pytest.raises(LLMError, match="503"):
        gemini.generate_json("s", "p", {})
    assert len(gemini.client.models.calls) == 1

    def quick_503():
        clock["now"] += 1
        raise api_error(503)

    gemini = make([quick_503, text_response("{}")])
    assert gemini.generate_json("s", "p", {}) == {}  # well inside the deadline: retried


@pytest.mark.parametrize("text", ["[1, 2]", "null", '"text"', "3"])
def test_generate_json_must_return_an_object(text):
    with pytest.raises(LLMError, match="invalid JSON"):
        make([text_response(text)]).generate_json("s", "p", {})


def test_make_llm_returns_none_when_disabled_or_without_models():
    assert llm_module.make_llm([], "proj", "global") is None
    assert llm_module.make_llm(["m"], "proj", "global", enabled=False) is None


def test_make_llm_passes_the_timeout(monkeypatch):
    seen = []
    monkeypatch.setattr(llm_module, "GeminiLLM", lambda **kw: seen.append(kw) or "client")
    assert llm_module.make_llm(["m"], "proj", "global", timeout_s=20) == "client"
    assert llm_module.make_llm(["m"], "proj", "global") == "client"
    assert [kw["timeout_s"] for kw in seen] == [20, 60]
    assert [kw["thinking"] for kw in seen] == ["default", "default"]
    llm_module.make_llm(["m"], "proj", "global", thinking="low")
    assert seen[-1]["thinking"] == "low"


# --- thinking level ------------------------------------------------------------------


def thinking_error():
    return errors.APIError(400, {"error": {"code": 400, "message": "Thinking level is unsupported: THINKING_LEVEL_MINIMAL", "status": "INVALID_ARGUMENT"}})


def test_default_thinking_sends_no_thinking_config():
    gemini = make([text_response('{"a": 1}'), tool_response("run_sql", {"sql": "SELECT 1"})])
    gemini.generate_json("s", "p", {})
    gemini.chat_step("s", [{"role": "user", "text": "q"}], TOOLS)
    assert [c["config"].thinking_config for c in gemini.client.models.calls] == [None, None]


@pytest.mark.parametrize("level", ["minimal", "low", "medium", "high"])
def test_thinking_level_is_sent_on_json_and_chat_calls(level):
    gemini = make([text_response('{"a": 1}'), tool_response("run_sql", {"sql": "SELECT 1"})], thinking=level)
    assert gemini.generate_json("s", "p", {}) == {"a": 1}
    gemini.chat_step("s", [{"role": "user", "text": "q"}], TOOLS)
    for call in gemini.client.models.calls:
        assert call["config"].thinking_config.thinking_level == level.upper()
        assert call["config"].thinking_config.thinking_budget is None


def test_a_model_that_rejects_the_level_is_called_without_it_and_logged_once(caplog):
    outcomes = [thinking_error(), text_response('{"a": 1}'), text_response('{"a": 2}')]
    gemini = make(outcomes, thinking="minimal")
    with caplog.at_level(logging.WARNING, logger=llm_module.__name__):
        assert gemini.generate_json("s", "p", {}) == {"a": 1}
        assert gemini.generate_json("s", "p", {}) == {"a": 2}
    configs = [c["config"].thinking_config for c in gemini.client.models.calls]
    assert configs[0].thinking_level == "MINIMAL" and configs[1:] == [None, None]
    assert [c["model"] for c in gemini.client.models.calls] == ["test-model"] * 3
    assert len([r for r in caplog.records if "rejects thinking level" in r.getMessage()]) == 1


def test_the_fallback_is_per_model():
    gemini = make([thinking_error(), text_response('{"a": 1}'), text_response('{"a": 2}')], thinking="minimal")
    gemini.models = ["old", "new"]
    gemini.generate_json("s", "p", {})
    gemini.models = ["new"]  # e.g. "old" was dropped later
    gemini.generate_json("s", "p", {})
    calls = gemini.client.models.calls
    assert [(c["model"], c["config"].thinking_config is None) for c in calls] == [("old", False), ("old", True), ("new", False)]


def test_other_400s_are_not_mistaken_for_a_thinking_rejection():
    gemini = make([api_error(400)], thinking="low")
    with pytest.raises(LLMError, match="400"):
        gemini.generate_json("s", "p", {})
    assert len(gemini.client.models.calls) == 1 and gemini._no_thinking == frozenset()


def test_unknown_thinking_level_is_refused():
    with pytest.raises(ValueError, match="thinking level"):
        GeminiLLM(["m"], "proj", "global", thinking="extreme")


# --- the FakeLLM test double -----------------------------------------------------------


def test_fake_llm_rejects_what_gemini_would_reject():
    ok_turn = turn(("final_answer", {"answer": "a", "followups": []}))
    user = {"role": "user", "text": "q"}
    bad_messages = [
        [{"role": "user"}],
        [{"role": "user", "text": 3}],
        [{"role": "system", "text": "x"}],
        [{"role": "model", "turn": "not a turn"}],
        [user, {"role": "tool", "responses": [{"rows": []}]}],
        [user, {"role": "tool", "responses": [("run_sql", [1])]}],
        [user, {"role": "tool", "responses": [("run_sql", {"rows": [[dt.date(2024, 1, 1)]]})]}],
        [user, {"role": "tool", "responses": [("run_sql", {"rows": [[decimal.Decimal("1.5")]]})]}],
        [user, {"role": "tool", "responses": [("run_sql", {"rows": [[float("nan")]]})]}],
    ]
    for messages in bad_messages:
        with pytest.raises(AssertionError):
            FakeLLM(turns=[ok_turn]).chat_step("s", messages, TOOLS)

    good = [user, {"role": "model", "turn": ok_turn}, {"role": "tool", "responses": [("run_sql", {"rows": [[1, "x", None]]})]}]
    assert FakeLLM(turns=[ok_turn]).chat_step("s", good, TOOLS) is ok_turn


def test_fake_llm_needs_a_scripted_plan_and_can_fail_one_method():
    with pytest.raises(AssertionError):
        FakeLLM().generate_json("s", "p", {})

    fake = FakeLLM(plan={"title": "T"}, turns=[turn(("final_answer", {}))], fail_chat=LLMBusy("busy"))
    assert fake.generate_json("s", "p", {}) == {"title": "T"}
    with pytest.raises(LLMBusy):
        fake.chat_step("s", [{"role": "user", "text": "q"}], TOOLS)

    fake = FakeLLM(plan={"title": "T"}, turns=[turn(("final_answer", {}))], fail_json=LLMError("down"))
    with pytest.raises(LLMError):
        fake.generate_json("s", "p", {})
    assert fake.chat_step("s", [{"role": "user", "text": "q"}], TOOLS).calls[0].name == "final_answer"
