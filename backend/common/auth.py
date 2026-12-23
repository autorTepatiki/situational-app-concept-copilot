import os
import time

import jwt
from botocore.exceptions import BotoCoreError, ClientError

from .config import table
from .errors import ApiError
from .http import bearer_token

TOKEN_TTL_SECONDS = 24 * 60 * 60


def jwt_secret():
    name = os.environ.get("JWT_SECRET_PARAMETER", "/fireaware/jwt-secret")
    if os.environ.get("LOCAL_MODE") == "1":
        value = os.environ.get("JWT_SECRET_LOCAL", "")
        if len(value.encode("utf-8")) < 32:
            raise RuntimeError("JWT_SECRET_LOCAL must contain at least 32 bytes")
        return value
    import boto3
    value = boto3.client("ssm").get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"]
    if len(value.encode("utf-8")) < 32:
        raise RuntimeError("JWT signing key is too short")
    return value


def create_token(user_id, username, role, now=None):
    now = int(time.time()) if now is None else int(now)
    return jwt.encode({"sub": user_id, "username": username, "role": role, "iat": now,
                       "exp": now + TOKEN_TTL_SECONDS}, jwt_secret(), algorithm="HS256")


def authorize(event, *, required_role=None):
    try:
        claims = jwt.decode(bearer_token(event), jwt_secret(), algorithms=["HS256"],
                            options={"require": ["sub", "exp", "iat"]})
        user_id = claims["sub"]
        user = table("USERS_TABLE").get_item(Key={"userId": user_id}).get("Item")
    except ApiError:
        raise
    except (jwt.PyJWTError, KeyError, TypeError):
        raise ApiError(401, "unauthorized", "A valid bearer token is required")
    except (BotoCoreError, ClientError):
        raise ApiError(503, "service_unavailable", "Authentication data is temporarily unavailable")
    if not user or "username" not in user:
        raise ApiError(401, "unauthorized", "A valid bearer token is required")
    role = user.get("role")
    if required_role and role != required_role:
        raise ApiError(403, "forbidden", "Administrator role required")
    return {"userId": user_id, "username": user["username"], "role": role}
