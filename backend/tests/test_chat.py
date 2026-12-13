"""/api/chat with a stand-in Claude client (no API key or network needed)."""
from types import SimpleNamespace as NS

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from routes import chat


def text(t):
    return NS(type="text", text=t)


def tool_use(name, args, id_="tu_1"):
    return NS(type="tool_use", name=name, input=args, id=id_)


def reply(*blocks, stop="end_turn"):
    return NS(content=list(blocks), stop_reason=stop, model="claude-opus-5-5")


class FakeClaude:
    """Returns the scripted responses in order and records every request."""
    def __init__(self, *responses):
        self.responses, self.calls = list(responses), []
        self.beta = NS(messages=NS(create=self.create))

    async def create(self, **kwargs):
        # copy the list: the route appends to it after the call
        self.calls.append({**kwargs, "messages": list(kwargs["messages"])})
        return self.responses.pop(0)


@pytest.fixture
def make_client(monkeypatch):
    def make(fake, creds=True):
        monkeypatch.setattr(chat, "get_client", lambda: fake)
        monkeypatch.setattr(chat, "has_credentials", lambda: creds)
        app = FastAPI()
        app.include_router(chat.router, prefix="/api")
        return TestClient(app)
    return make


def ask(c, q, **extra):
    return c.post("/api/chat", json={"messages": [{"role": "user", "content": q}], **extra})


def test_answers_with_a_tool_call(make_client, monkeypatch):
    seen = []

    async def fake_tool(name, args, lang):
        seen.append((name, args, lang))
        return {"commodity": "onion", "summary": {"median": 1800}}

    monkeypatch.setattr(chat, "run_tool", fake_tool)
    fake = FakeClaude(reply(tool_use("get_mandi_prices", {"commodity": "onion", "state": "Maharashtra"}), stop="tool_use"),
                      reply(text("प्याज़ का भाव लगभग ₹1800 प्रति क्विंटल है।")))
    r = ask(make_client(fake), "नासिक में प्याज़ का भाव?", lang="hi", place="Nashik, Maharashtra")

    assert r.status_code == 200
    body = r.json()
    assert body["reply"].startswith("प्याज़")
    assert body["tools_used"] == ["get_mandi_prices"]
    assert seen == [("get_mandi_prices", {"commodity": "onion", "state": "Maharashtra"}, "hi")]

    first, second = fake.calls
    # context line on the first user message; same request settings every round
    assert first["messages"][0]["content"].startswith("[App language: Hindi.")
    assert "Farmer's area: Nashik, Maharashtra." in first["messages"][0]["content"]
    assert first["model"] == chat.MODEL and first["tools"] == chat.TOOLS and first["system"] == chat.SYSTEM
    assert first["fallbacks"] == "default" and chat.FALLBACK_BETA in first["betas"]
    # second round carries the tool result back
    result = second["messages"][-1]["content"][0]
    assert result["type"] == "tool_result" and result["tool_use_id"] == "tu_1" and "1800" in result["content"]


def test_tool_errors_go_back_to_the_model(make_client):
    fake = FakeClaude(reply(tool_use("get_mandi_prices", {"commodity": "gold"}), stop="tool_use"),
                      reply(text("I don't have prices for that.")))
    r = ask(make_client(fake), "gold price?")
    assert r.status_code == 200
    result = fake.calls[1]["messages"][-1]["content"][0]
    assert result["is_error"] is True and "Unknown commodity 'gold'" in result["content"]


def test_refusal_gets_a_polite_reply(make_client):
    r = ask(make_client(FakeClaude(reply(stop="refusal"))), "something off-topic", lang="hi")
    assert r.status_code == 200 and r.json()["reply"] == chat.REFUSAL["hi"]


def test_not_configured(make_client):
    c = make_client(FakeClaude(), creds=False)
    assert ask(c, "hello").status_code == 503
    assert c.get("/api/chat/status").json()["available"] is False


def test_last_message_must_be_users(make_client):
    c = make_client(FakeClaude())
    r = c.post("/api/chat", json={"messages": [{"role": "user", "content": "hi"}, {"role": "assistant", "content": "hello"}]})
    assert r.status_code == 400


def test_history_is_trimmed_and_starts_with_user(make_client):
    fake = FakeClaude(reply(text("ok")))
    turns = [{"role": "user" if i % 2 == 0 else "assistant", "content": f"m{i}"} for i in range(31)]
    assert make_client(fake).post("/api/chat", json={"messages": turns}).status_code == 200
    sent = fake.calls[0]["messages"]
    assert len(sent) <= chat.MAX_TURNS and sent[0]["role"] == "user" and sent[-1]["content"] == "m30"


def test_place_names_match_loosely():
    assert chat._match(" ludhiana ", ["Ludhiana", "Patiala"], "district") == "Ludhiana"
    assert chat._match("Ludhyana", ["Ludhiana", "Patiala"], "district") == "Ludhiana"
    with pytest.raises(chat.ToolError, match="Unknown district"):
        chat._match("Mumbai", ["Ludhiana", "Patiala"], "district")


def test_district_yield_tool_uses_real_data():
    out = chat._district_yield({"state": "punjab", "district": "ludhiana", "crop": "wheat"})
    assert out["district"] == "Ludhiana" and out["season"] == "Rabi" and out["unit"] == "quintal per acre"
    assert 10 < out["forecast"]["expected"] < 40           # Ludhiana wheat is ~20 q/acre
    with pytest.raises(chat.ToolError, match="Crops with data"):
        chat._district_yield({"state": "Punjab", "district": "Ludhiana", "crop": "coffee"})


@pytest.fixture(autouse=True)
def fresh_limits(monkeypatch):
    monkeypatch.setattr(chat, "limiter", chat.RateLimiter())


def test_long_history_and_long_replies_are_accepted(make_client):
    """A long chat (over 60 messages) with a long earlier reply still gets an answer."""
    fake = FakeClaude(reply(text("ठीक है")))
    turns = []
    for i in range(40):
        turns += [{"role": "user", "content": f"सवाल {i}"}, {"role": "assistant", "content": "जवाब " * 1500}]
    turns.append({"role": "user", "content": "आख़िरी सवाल"})
    r = make_client(fake).post("/api/chat", json={"messages": turns, "lang": "hi"})
    assert r.status_code == 200, r.text
    assert len(fake.calls[0]["messages"]) <= chat.MAX_TURNS


def test_overlong_question_is_rejected(make_client):
    r = ask(make_client(FakeClaude()), "x" * (chat.USER_CHARS + 1))
    assert r.status_code == 422


def test_last_round_must_answer_without_tools(make_client, monkeypatch):
    async def fake_tool(name, args, lang):
        return {"ok": True}

    monkeypatch.setattr(chat, "run_tool", fake_tool)
    rounds = [reply(text("checking"), tool_use("get_weather", {"city": "Pune"}, f"tu_{i}"), stop="tool_use")
              for i in range(chat.MAX_STEPS - 1)]
    fake = FakeClaude(*rounds, reply(text("Final answer from the data.")))
    r = ask(make_client(fake), "weather everywhere?")
    assert r.json()["reply"] == "Final answer from the data."
    choices = [c["tool_choice"]["type"] for c in fake.calls]
    assert choices == ["auto"] * (chat.MAX_STEPS - 1) + ["none"]


def test_questions_are_rate_limited(make_client, monkeypatch):
    monkeypatch.setattr(chat, "PER_IP_PER_MIN", 2)
    fake = FakeClaude(*[reply(text("ok")) for _ in range(3)])
    c = make_client(fake)
    assert [ask(c, "q").status_code for _ in range(3)] == [200, 200, 429]
    assert len(fake.calls) == 2


def test_daily_limit_covers_all_users():
    lim = chat.RateLimiter()
    t0 = 1_800_000_000
    results = [lim.check(f"10.0.0.{i}", now=t0 + i) for i in range(chat.DAILY_LIMIT + 1)]
    assert results[:-1] == [None] * chat.DAILY_LIMIT and results[-1] == "day"
    assert lim.check("10.0.0.1", now=t0 + 86400) is None          # resets the next day
