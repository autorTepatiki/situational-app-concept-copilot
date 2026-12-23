import re
import time

from .errors import ApiError
from .http import finite_number

USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,50}$", re.ASCII)
CLIENT_REPORT_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$", re.ASCII)


def username(value):
    if not isinstance(value, str) or not USERNAME_RE.fullmatch(value):
        raise ApiError(400, "validation_error", "Username must be 3-50 ASCII letters, digits or underscores", "username")
    return value


def password(value):
    if not isinstance(value, str):
        raise ApiError(400, "validation_error", "Password must be a string", "password")
    try:
        size = len(value.encode("utf-8"))
    except UnicodeEncodeError:
        raise ApiError(400, "validation_error", "Password must be valid UTF-8", "password")
    if size < 8 or size > 72:
        raise ApiError(400, "validation_error", "Password must be between 8 and 72 UTF-8 bytes", "password")
    return value


def wind_report(body, now=None):
    required = ("latitude", "longitude", "direction", "speed", "timestamp", "calibration", "clientReportId")
    for key in required:
        if key not in body:
            raise ApiError(400, "validation_error", "This field is required", key)
    latitude = finite_number(body["latitude"], "latitude")
    longitude = finite_number(body["longitude"], "longitude")
    speed = finite_number(body["speed"], "speed")
    if not -90 <= latitude <= 90:
        raise ApiError(400, "validation_error", "Latitude must be between -90 and 90", "latitude")
    if not -180 <= longitude <= 180:
        raise ApiError(400, "validation_error", "Longitude must be between -180 and 180", "longitude")
    if speed < 0 or speed > 200:
        raise ApiError(400, "validation_error", "Speed must be between 0 and 200 km/h", "speed")
    direction = body["direction"]
    if isinstance(direction, bool) or not isinstance(direction, int) or not 0 <= direction <= 360:
        raise ApiError(400, "validation_error", "Direction must be an integer from 0 to 360", "direction")
    timestamp = body["timestamp"]
    if isinstance(timestamp, bool) or not isinstance(timestamp, int):
        raise ApiError(400, "validation_error", "Timestamp must be integer Unix seconds", "timestamp")
    now = int(time.time()) if now is None else int(now)
    if timestamp > 100_000_000_000 or timestamp > now + 300 or timestamp < now - 7 * 86400:
        raise ApiError(400, "validation_error", "Timestamp must be within the last 7 days and not over 5 minutes ahead", "timestamp")
    calibration = body["calibration"]
    if not isinstance(calibration, dict):
        raise ApiError(400, "validation_error", "Calibration must be an object", "calibration")
    ref = calibration.get("referenceHeading")
    cal_time = calibration.get("timestamp")
    if isinstance(ref, bool) or not isinstance(ref, int) or not 0 <= ref <= 360:
        raise ApiError(400, "validation_error", "Reference heading must be an integer from 0 to 360", "calibration.referenceHeading")
    if isinstance(cal_time, bool) or not isinstance(cal_time, int) or cal_time > now:
        raise ApiError(400, "validation_error", "Calibration timestamp must be integer Unix seconds and not in the future", "calibration.timestamp")
    client_id = body["clientReportId"]
    if not isinstance(client_id, str) or not CLIENT_REPORT_RE.fullmatch(client_id):
        raise ApiError(400, "validation_error", "clientReportId must be 8-64 ASCII letters, digits, underscore or hyphen", "clientReportId")
    return {"latitude": latitude, "longitude": longitude, "direction": direction % 360, "speed": speed,
            "timestamp": timestamp, "calibration": {"referenceHeading": ref, "timestamp": cal_time},
            "clientReportId": client_id}


def bbox(value, max_cells=100):
    if not isinstance(value, str):
        raise ApiError(400, "validation_error", "bbox is required", "bbox")
    try:
        parts = [float(part) for part in value.split(",")]
    except ValueError:
        raise ApiError(400, "validation_error", "bbox must be west,south,east,north", "bbox")
    if len(parts) != 4 or any(not __import__("math").isfinite(x) for x in parts):
        raise ApiError(400, "validation_error", "bbox must contain four finite numbers", "bbox")
    west, south, east, north = parts
    if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
        raise ApiError(400, "validation_error", "bbox coordinates are out of range or reversed", "bbox")
    # Reject obviously oversized inputs before generating candidate cells.
    lon_cell = 360 / (2 ** ((4 * 5) // 2))
    lat_cell = 180 / (2 ** ((4 * 5 + 1) // 2))
    if (int((east - west) / lon_cell) + 3) * (int((north - south) / lat_cell) + 3) > 500:
        raise ApiError(400, "validation_error", f"bbox exceeds {max_cells} geohash cells", "bbox")
    from .geohash import covering_cells
    cells = covering_cells(west, south, east, north)
    if len(cells) > max_cells:
        raise ApiError(400, "validation_error", f"bbox exceeds {max_cells} geohash cells", "bbox")
    return west, south, east, north, cells
