import json
import logging
import os
import time

logger = logging.getLogger(__name__)


class ApiError(Exception):
    def __init__(self, status, code, message, field=None, retry_after=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.field = field
        self.retry_after = retry_after


def response(status, payload, headers=None):
    base_headers = {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
        "access-control-allow-headers": "authorization,content-type",
        "access-control-max-age": "600",
    }
    if headers:
        base_headers.update(headers)
    return {"statusCode": status, "headers": base_headers, "body": json.dumps(payload, separators=(",", ":"), allow_nan=False)}


def error_response(error: ApiError):
    payload = {"error": error.code, "message": error.message}
    if error.field:
        payload["field"] = error.field
    headers = {}
    if error.retry_after is not None:
        payload["retry_after"] = max(1, int(error.retry_after))
        headers["retry-after"] = str(payload["retry_after"])
    if error.status == 401:
        headers["www-authenticate"] = "Bearer"
    if error.status >= 500:
        logger.warning(json.dumps({
            "_aws": {"Timestamp": time.time_ns() // 1_000_000,
                     "CloudWatchMetrics": [{"Namespace": "FireAware/API", "Dimensions": [["FunctionName"]],
                                            "Metrics": [{"Name": "Http5xx", "Unit": "Count"}]}]},
            "FunctionName": os.environ.get("AWS_LAMBDA_FUNCTION_NAME", "local"),
            "Http5xx": 1,
        }, separators=(",", ":")))
    return response(error.status, payload, headers)


def handle(handler):
    def wrapped(event, context):
        method = (event.get("requestContext", {}).get("http", {}).get("method")
                  or event.get("httpMethod", "GET")).upper()
        if method == "OPTIONS":
            return response(204, {})
        try:
            return handler(event, context)
        except ApiError as exc:
            return error_response(exc)
        except Exception:
            # Never include exception text: SDK errors may contain sensitive request details.
            return error_response(ApiError(500, "internal_error", "Internal server error"))
    return wrapped
