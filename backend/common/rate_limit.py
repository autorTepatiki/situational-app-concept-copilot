import time
from decimal import Decimal
from botocore.exceptions import ClientError

from .config import table
from .errors import ApiError

LOGIN_WINDOW = 900
API_WINDOW = 60


def _record_failed_attempt(rate_table, key, now, threshold):
    start = now - (now % LOGIN_WINDOW)
    expires = start + LOGIN_WINDOW
    retry = max(1, expires - now)
    for _ in range(8):
        try:
            rate_table.update_item(
                Key={"key": key},
                UpdateExpression="SET #count = :one, windowStart = :start, expiresAt = :expires",
                ConditionExpression="attribute_exists(windowStart) AND windowStart <> :start",
                ExpressionAttributeNames={"#count": "count"},
                ExpressionAttributeValues={":one": 1, ":start": start, ":expires": expires},
            )
            return
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise
        try:
            rate_table.update_item(
                Key={"key": key},
                UpdateExpression="SET #count = if_not_exists(#count, :zero) + :one, windowStart = :start, expiresAt = :expires",
                ConditionExpression="(attribute_not_exists(windowStart) OR windowStart = :start) AND (attribute_not_exists(#count) OR #count < :limit)",
                ExpressionAttributeNames={"#count": "count"},
                ExpressionAttributeValues={":zero": 0, ":one": 1, ":start": start,
                                           ":expires": expires, ":limit": threshold},
            )
            return
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise
            item = rate_table.get_item(Key={"key": key}, ConsistentRead=True).get("Item")
            if (item and int(item.get("windowStart", -1)) == start
                    and int(item.get("count", 0)) >= threshold):
                raise ApiError(429, "rate_limited", "Too many login attempts", retry_after=retry)
    raise ApiError(503, "service_unavailable", "Login protection is temporarily unavailable")


def login_attempt_allowed(username, source_ip, now=None):
    """Apply failed-login blocks. Database failures intentionally fail closed."""
    now = int(time.time()) if now is None else int(now)
    try:
        rate_table = table("RATE_LIMIT_TABLE")
        for key, threshold in ((f"login:user:{username}", 5), (f"login:ip:{source_ip}", 20)):
            item = rate_table.get_item(Key={"key": key}, ConsistentRead=True).get("Item")
            if item and int(item.get("windowStart", -1)) == now - now % LOGIN_WINDOW and int(item.get("count", 0)) >= threshold:
                raise ApiError(429, "rate_limited", "Too many login attempts", retry_after=LOGIN_WINDOW - now % LOGIN_WINDOW)
    except ApiError:
        raise
    except Exception:
        raise ApiError(503, "service_unavailable", "Login protection is temporarily unavailable")


def record_login_failure(username, source_ip, now=None):
    now = int(time.time()) if now is None else int(now)
    try:
        rate_table = table("RATE_LIMIT_TABLE")
        _record_failed_attempt(rate_table, f"login:user:{username}", now, 5)
        _record_failed_attempt(rate_table, f"login:ip:{source_ip}", now, 20)
    except ApiError:
        raise
    except Exception:
        raise ApiError(503, "service_unavailable", "Login protection is temporarily unavailable")


def enforce_api_limit(user_id, now=None):
    """Atomic token bucket; fail-open is deliberate for authenticated API traffic."""
    now = int(time.time()) if now is None else int(now)
    try:
        rate_table = table("RATE_LIMIT_TABLE")
        key = {"key": f"api:{user_id}"}
        for _ in range(12):
            item = rate_table.get_item(Key=key, ConsistentRead=True).get("Item")
            if not item:
                try:
                    rate_table.put_item(Item={"key": key["key"], "tokens": Decimal("99"),
                                              "updatedAt": now, "version": 1,
                                              "expiresAt": now + 120},
                                        ConditionExpression="attribute_not_exists(#key)",
                                        ExpressionAttributeNames={"#key": "key"})
                    return
                except ClientError as exc:
                    if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                        continue
                    raise
            previous = Decimal(str(item.get("tokens", 100)))
            elapsed = max(0, now - int(item.get("updatedAt", now)))
            available = min(Decimal("100"), previous + Decimal(elapsed) * Decimal(100) / Decimal(60))
            if available < 1:
                retry = max(1, int(((1 - available) * 60 / Decimal(100)).to_integral_value(rounding="ROUND_CEILING")))
                raise ApiError(429, "rate_limited", "Too many requests", retry_after=retry)
            version = int(item.get("version", 0))
            try:
                rate_table.update_item(
                    Key=key,
                    UpdateExpression="SET tokens = :tokens, updatedAt = :now, #version = :next, expiresAt = :expiry",
                    ConditionExpression="#version = :version",
                    ExpressionAttributeNames={"#version": "version"},
                    ExpressionAttributeValues={":tokens": available - 1, ":now": now,
                                               ":next": version + 1, ":version": version,
                                               ":expiry": now + 120},
                )
                return
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                    continue
                raise
        # Contention must not cause authenticated traffic to fail; preserve SEC-3's fail-open policy.
    except ApiError:
        raise
    except Exception:
        return
