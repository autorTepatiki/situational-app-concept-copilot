import json
import math
import os
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal

from botocore.exceptions import BotoCoreError, ClientError

from .config import table
from .geohash import encode

TTL = 300
MAX_PROVIDER_CALLS = 9
_memory = {}


def _api_key():
    local_key = os.environ.get("OPENWEATHER_API_KEY")
    if local_key:
        return local_key
    if os.environ.get("LOCAL_MODE") == "1":
        return ""
    import boto3
    name = os.environ.get("OPENWEATHER_PARAMETER", "/fireaware/openweather-api-key")
    return boto3.client("ssm").get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"]


def _cell(latitude, longitude):
    return (round(latitude * 4) / 4, round(longitude * 4) / 4)


def _from_dynamodb(value):
    point = dict(value)
    for key in ("latitude", "longitude", "speed"):
        point[key] = float(point[key])
    for key in ("direction", "timestamp"):
        point[key] = int(point[key])
    return point


def _fetch(latitude, longitude, key, now):
    cell_lat, cell_lon = _cell(latitude, longitude)
    cache_key = f"weather:{cell_lat:.2f}:{cell_lon:.2f}"
    cached = _memory.get(cache_key)
    if cached and cached[0] > now:
        return cached[1], True
    try:
        item = table("WEATHER_CACHE_TABLE").get_item(Key={"cacheKey": cache_key}).get("Item")
        if item and int(item["expiresAt"]) > now:
            value = _from_dynamodb(item["value"])
            _memory[cache_key] = (int(item["expiresAt"]), value)
            return value, True
    except Exception:
        pass
    params = urllib.parse.urlencode({"lat": cell_lat, "lon": cell_lon, "appid": key, "units": "metric"})
    request = urllib.request.Request(f"https://api.openweathermap.org/data/2.5/weather?{params}",
                                     headers={"User-Agent": "FireAware/1.0"})
    with urllib.request.urlopen(request, timeout=2.5) as response:
        raw = json.loads(response.read())
    wind = raw["wind"]
    speed_mps = float(wind["speed"])
    direction = float(wind.get("deg", 0))
    if not math.isfinite(speed_mps) or speed_mps < 0 or not math.isfinite(direction) or not 0 <= direction <= 360:
        raise ValueError("Invalid weather provider values")
    speed = speed_mps * 3.6
    timestamp = int(raw.get("dt", now))
    point = {"latitude": cell_lat, "longitude": cell_lon,
             "direction": int(direction) % 360, "speed": round(speed, 1),
             "timestamp": timestamp, "source": "OpenWeatherMap"}
    _memory[cache_key] = (now + TTL, point)
    if len(_memory) > 512:
        for stale_key, (expires, _value) in list(_memory.items()):
            if expires <= now:
                _memory.pop(stale_key, None)
            if len(_memory) <= 512:
                break
        while len(_memory) > 512:
            _memory.pop(next(iter(_memory)))
    try:
        stored = {key: Decimal(str(value)) if isinstance(value, float) else value for key, value in point.items()}
        table("WEATHER_CACHE_TABLE").put_item(Item={"cacheKey": cache_key, "value": stored,
                                                    "expiresAt": now + TTL})
    except Exception:
        pass
    return point, False


def get_weather(points, now=None):
    now = int(time.time()) if now is None else int(now)
    try:
        key = _api_key()
    except Exception:
        return [], False
    if not key:
        return [], False
    selected = []
    seen = set()
    for latitude, longitude in points:
        cell = _cell(latitude, longitude)
        if cell not in seen:
            selected.append(cell)
            seen.add(cell)
        if len(selected) >= MAX_PROVIDER_CALLS:
            break
    result, cached_all = [], True
    def retrieve(point):
        try:
            return _fetch(point[0], point[1], key, now)
        except Exception:
            return None

    with ThreadPoolExecutor(max_workers=min(len(selected), MAX_PROVIDER_CALLS) or 1) as pool:
        results = list(pool.map(retrieve, selected))
    for fetched in results:
        if fetched is None:
            continue
        try:
            point, cached = fetched
            result.append(point)
            cached_all = cached_all and cached
        except Exception:
            continue
    return result, bool(result) and cached_all


def points_for_bbox(west, south, east, north):
    center_lat, center_lon = (south + north) / 2, (west + east) / 2
    return [(south, west), (south, center_lon), (south, east), (center_lat, west), (center_lat, center_lon),
            (center_lat, east), (north, west), (north, center_lon), (north, east)]
