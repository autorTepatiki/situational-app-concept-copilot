import json
from decimal import Decimal

from common import weather_service


def test_local_mode_without_openweather_key_does_not_require_aws_ssm(monkeypatch):
    monkeypatch.setenv("LOCAL_MODE", "1")
    monkeypatch.delenv("OPENWEATHER_API_KEY", raising=False)

    assert weather_service._api_key() == ""


def test_missing_weather_secret_returns_uncached_empty_data(monkeypatch):
    monkeypatch.setattr(weather_service, "_api_key", lambda: (_ for _ in ()).throw(RuntimeError("not configured")))
    result, cached = weather_service.get_weather([(-34.6, -58.4)], now=1000)
    assert result == []
    assert cached is False


def test_weather_provider_failure_does_not_cache_empty_result(monkeypatch):
    monkeypatch.setattr(weather_service, "_api_key", lambda: "test-key")
    monkeypatch.setattr(weather_service, "_fetch", lambda *_args: (_ for _ in ()).throw(TimeoutError()))
    result, cached = weather_service.get_weather([(-34.6, -58.4)], now=1000)
    assert result == []
    assert cached is False


def test_weather_persists_numeric_shared_cache_and_reuses_it(monkeypatch):
    class CacheTable:
        def __init__(self):
            self.items = {}
            self.writes = 0
        def get_item(self, Key):
            return {"Item": self.items[Key["cacheKey"]]} if Key["cacheKey"] in self.items else {}
        def put_item(self, Item):
            self.writes += 1
            self.items[Item["cacheKey"]] = Item

    cache = CacheTable()
    monkeypatch.setattr(weather_service, "_memory", {})
    monkeypatch.setattr(weather_service, "table", lambda _name: cache)
    class Response:
        def __enter__(self):
            return self
        def __exit__(self, *_args):
            return None
        def read(self):
            return json.dumps({"wind": {"speed": 3.5, "deg": 90}, "dt": 1000}).encode()
    monkeypatch.setattr(weather_service.urllib.request, "urlopen", lambda *_args, **_kwargs: Response())

    point, cached = weather_service._fetch(-34.6, -58.4, "test-key", 1000)
    assert point["speed"] == 12.6 and cached is False
    item = next(iter(cache.items.values()))
    assert isinstance(item["value"]["speed"], Decimal)
    monkeypatch.setattr(weather_service, "_memory", {})
    point, cached = weather_service._fetch(-34.6, -58.4, "test-key", 1001)
    assert cached is True
    assert point["latitude"] == -34.5
    assert cache.writes == 1

