import base64
import json
import math

from .errors import ApiError


def method_path(event):
    context_http = event.get("requestContext", {}).get("http", {})
    method = (context_http.get("method") or event.get("httpMethod") or "GET").upper()
    path = event.get("rawPath") or event.get("path") or "/"
    return method, path.rstrip("/") or "/"


def body_object(event):
    raw = event.get("body")
    if raw is None or raw == "":
        raise ApiError(400, "invalid_json", "A JSON object body is required")
    try:
        if event.get("isBase64Encoded"):
            raw = base64.b64decode(raw, validate=True).decode("utf-8")
        body = json.loads(raw, parse_constant=lambda value: (_ for _ in ()).throw(ValueError(value)))
    except (ValueError, UnicodeDecodeError, TypeError, RecursionError):
        raise ApiError(400, "invalid_json", "Request body must be valid JSON")
    if not isinstance(body, dict):
        raise ApiError(400, "validation_error", "Request body must be an object")
    return body


def finite_number(value, field):
    try:
        valid = not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)
    except OverflowError:
        valid = False
    if not valid:
        raise ApiError(400, "validation_error", "Must be a finite number", field)
    return value


def query_params(event):
    return event.get("queryStringParameters") or {}


def bearer_token(event):
    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items()}
    value = headers.get("authorization", "")
    if not isinstance(value, str) or not value.startswith("Bearer "):
        raise ApiError(401, "unauthorized", "A valid bearer token is required")
    return value[7:].strip()
