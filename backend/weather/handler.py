from common.auth import authorize
from common.errors import ApiError, handle, response
from common.http import finite_number, method_path, query_params
from common.rate_limit import enforce_api_limit
from common.validation import bbox
from common.weather_service import get_weather, points_for_bbox


def _weather(event, _context):
    method, path = method_path(event)
    actor = authorize(event)
    enforce_api_limit(actor["userId"])
    if method != "GET" or path != "/weather/wind":
        raise ApiError(404, "not_found", "Route not found")
    params = query_params(event)
    if "bbox" in params:
        if not params["bbox"]:
            raise ApiError(400, "validation_error", "bbox must not be empty", "bbox")
        west, south, east, north, _cells = bbox(params["bbox"])
        points = points_for_bbox(west, south, east, north)
    else:
        if ("latitude" in params) != ("longitude" in params):
            raise ApiError(400, "validation_error", "latitude and longitude must be provided together", "latitude" if "latitude" not in params else "longitude")
        if "latitude" not in params:
            raise ApiError(400, "validation_error", "Provide bbox or latitude and longitude", "bbox")
        try:
            lat, lon = float(params["latitude"]), float(params["longitude"])
        except (ValueError, TypeError):
            raise ApiError(400, "validation_error", "Coordinates must be finite numbers", "latitude")
        lat, lon = finite_number(lat, "latitude"), finite_number(lon, "longitude")
        if not -90 <= lat <= 90 or not -180 <= lon <= 180:
            raise ApiError(400, "validation_error", "Coordinates are out of range", "latitude")
        points = [(lat, lon)]
    api_data, cached = get_weather(points)
    return response(200, {"apiData": api_data, "count": len(api_data), "source": "OpenWeatherMap", "cached": cached})


handler = handle(_weather)
