import re
import time
import uuid

import bcrypt
from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import BotoCoreError, ClientError

from common.auth import authorize
from common.config import dynamodb_resource, table
from common.errors import ApiError, handle, response
from common.http import body_object, method_path
from common.rate_limit import enforce_api_limit
from common.validation import password as validate_password, username as validate_username

_ROLE = {"brigadista", "admin"}


def _public(item):
    return {key: item[key] for key in ("userId", "username", "role", "createdAt", "updatedAt") if key in item}


def _find_user(user_id):
    result = table("USERS_TABLE").get_item(Key={"userId": user_id}, ConsistentRead=True).get("Item")
    if not result or "username" not in result:
        raise ApiError(404, "not_found", "User not found")
    return result


def _username_owner(name):
    result = table("USERS_TABLE").query(
        IndexName="username-index", KeyConditionExpression="#username = :name",
        ExpressionAttributeNames={"#username": "username"}, ExpressionAttributeValues={":name": name}, Limit=1,
    )
    return next((item for item in result.get("Items", []) if "username" in item), None)


def _create(body, actor):
    if set(body) != {"username", "password", "role"}:
        missing = next((field for field in ("username", "password", "role") if field not in body), None)
        field = missing or next(iter(set(body) - {"username", "password", "role"}))
        raise ApiError(400, "validation_error", "Expected username, password and role only", field)
    name = validate_username(body["username"])
    secret = validate_password(body["password"])
    role = body["role"]
    if not isinstance(role, str) or role not in _ROLE:
        raise ApiError(400, "validation_error", "Role must be brigadista or admin", "role")
    # This read only protects accounts predating the reservation scheme. Concurrent new
    # registrations are serialized by the conditional reservation in the transaction below.
    if _username_owner(name):
        raise ApiError(409, "conflict", "Username already exists")
    now, user_id = int(time.time()), str(uuid.uuid4())
    user = {"userId": user_id, "username": name, "role": role,
            "passwordHash": bcrypt.hashpw(secret.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("ascii"),
            "createdAt": now, "updatedAt": now}
    try:
        dynamodb_resource().meta.client.transact_write_items(TransactItems=[
            {"Put": {"TableName": table("USERS_TABLE").name, "Item": {k: TypeSerializer().serialize(v) for k, v in user.items()},
                     "ConditionExpression": "attribute_not_exists(userId)"}},
            {"Put": {"TableName": table("USERS_TABLE").name,
                     "Item": {"userId": {"S": f"username#{name}"}},
                     "ConditionExpression": "attribute_not_exists(userId)"}},
        ])
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "TransactionCanceledException":
            raise ApiError(409, "conflict", "Username already exists")
        raise
    return response(201, _public(user))


def _update(user_id, body, actor):
    if not isinstance(body, dict) or not body:
        raise ApiError(400, "validation_error", "At least one field is required")
    if set(body) - {"username", "role"}:
        raise ApiError(400, "validation_error", "Only username and role may be updated", next(iter(set(body) - {"username", "role"})))
    if "role" in body and (not isinstance(body["role"], str) or body["role"] not in _ROLE):
        raise ApiError(400, "validation_error", "Role must be brigadista or admin", "role")
    if actor["userId"] != user_id and actor["role"] != "admin":
        raise ApiError(403, "forbidden", "You may only update your own user")
    if actor["userId"] == user_id and actor["role"] != "admin" and "role" in body:
        raise ApiError(403, "forbidden", "Users cannot change their own role", "role")
    old = _find_user(user_id)
    name = validate_username(body["username"]) if "username" in body else old["username"]
    if name != old["username"]:
        owner = _username_owner(name)
        if owner and owner.get("userId") != user_id:
            raise ApiError(409, "conflict", "Username already exists")
    role = body.get("role", old["role"])
    now = int(time.time())
    updated = {**old, "username": name, "role": role, "updatedAt": now}
    client = dynamodb_resource().meta.client
    table_name = table("USERS_TABLE").name
    if name != old["username"]:
        # Move the unique-name reservation and update the account in one atomic operation.
        try:
            client.transact_write_items(TransactItems=[
                {"Delete": {"TableName": table_name, "Key": {"userId": {"S": f"username#{old['username']}"}},
                            }},
                {"Put": {"TableName": table_name, "Item": {"userId": {"S": f"username#{name}"}},
                         "ConditionExpression": "attribute_not_exists(userId)"}},
                {"Update": {"TableName": table_name, "Key": {"userId": {"S": user_id}},
                            "UpdateExpression": "SET #username = :username, #role = :role, updatedAt = :updated",
                            "ConditionExpression": "attribute_exists(userId)",
                            "ExpressionAttributeNames": {"#username": "username", "#role": "role"},
                            "ExpressionAttributeValues": {":username": {"S": name}, ":role": {"S": role}, ":updated": {"N": str(now)}}}},
            ])
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code")
            if code == "TransactionCanceledException":
                raise ApiError(409, "conflict", "Username already exists")
            raise
    else:
        table("USERS_TABLE").update_item(
            Key={"userId": user_id}, UpdateExpression="SET #role = :role, updatedAt = :updated",
            ExpressionAttributeNames={"#role": "role"},
            ExpressionAttributeValues={":role": role, ":updated": now},
            ConditionExpression="attribute_exists(userId)",
        )
    return response(200, _public(updated))


def _users(event, _context):
    method, path = method_path(event)
    actor = authorize(event)
    enforce_api_limit(actor["userId"])
    if method == "POST" and path == "/users":
        if actor["role"] != "admin":
            raise ApiError(403, "forbidden", "Administrator role required")
        return _create(body_object(event), actor)
    match = re.fullmatch(r"/users/([^/]+)", path)
    if match and method == "GET":
        user_id = match.group(1)
        if actor["role"] != "admin" and actor["userId"] != user_id:
            raise ApiError(403, "forbidden", "You may only view your own user")
        return response(200, _public(_find_user(user_id)))
    if match and method == "PUT":
        return _update(match.group(1), body_object(event), actor)
    raise ApiError(404, "not_found", "Route not found")


handler = handle(_users)
