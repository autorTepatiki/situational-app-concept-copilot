import os
import re
import time

import bcrypt
from botocore.exceptions import BotoCoreError, ClientError

from common.auth import create_token
from common.config import table
from common.errors import ApiError, handle, response
from common.http import body_object, method_path
from common.rate_limit import login_attempt_allowed, record_login_failure

_DUMMY_HASH = bcrypt.hashpw(b"fireaware-invalid-user", bcrypt.gensalt(rounds=12))
_USERNAME = re.compile(r"^[A-Za-z0-9_]{3,50}$", re.ASCII)


def _client_ip(event):
    # Function URL provides sourceIp; never trust forwarded headers supplied by clients.
    return event.get("requestContext", {}).get("http", {}).get("sourceIp") or "unknown"


def _login(event, _context):
    method, path = method_path(event)
    if method != "POST" or path != "/login":
        raise ApiError(404, "not_found", "Route not found")
    body = body_object(event)
    username, password = body.get("username"), body.get("password")
    if not isinstance(username, str) or not _USERNAME.fullmatch(username):
        raise ApiError(400, "validation_error", "Username format is invalid", "username")
    try:
        valid_password = isinstance(password, str) and 1 <= len(password.encode("utf-8")) <= 72
    except UnicodeEncodeError:
        valid_password = False
    if not valid_password:
        raise ApiError(400, "validation_error", "Password must be a string of at most 72 UTF-8 bytes", "password")
    normalized = username.lower()
    ip = _client_ip(event)
    login_attempt_allowed(normalized, ip)
    try:
        result = table("USERS_TABLE").query(
            IndexName="username-index",
            KeyConditionExpression="#username = :username",
            ExpressionAttributeNames={"#username": "username"},
            ExpressionAttributeValues={":username": username},
            Limit=1,
        )
        user = next((item for item in result.get("Items", []) if "username" in item), None)
    except (BotoCoreError, ClientError):
        # If Users cannot be read, do not disclose the distinction and do not authenticate.
        raise ApiError(503, "service_unavailable", "Authentication is temporarily unavailable")
    encoded = password.encode("utf-8")
    matched = bcrypt.checkpw(encoded, user["passwordHash"].encode("ascii")) if user else bcrypt.checkpw(encoded, _DUMMY_HASH)
    if not user or not matched:
        record_login_failure(normalized, ip)
        raise ApiError(401, "invalid_credentials", "Invalid username or password")
    now = int(time.time())
    token = create_token(user["userId"], user["username"], user["role"], now)
    return response(200, {"token": token, "expiresAt": now + 86400, "userId": user["userId"], "role": user["role"]})


handler = handle(_login)
