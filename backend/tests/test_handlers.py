import json
import time
import uuid

import bcrypt
from botocore.exceptions import ClientError

from auth import handler as auth_module
from users import handler as users_module
from wind import handler as wind_module


def event(method, path, body=None, headers=None, query=None):
    return {
        "version": "2.0", "rawPath": path,
        "headers": headers or {},
        "queryStringParameters": query or {},
        "body": json.dumps(body) if body is not None else None,
        "requestContext": {"http": {"method": method, "sourceIp": "192.0.2.10"}},
    }


class UserTable:
    def __init__(self, user=None):
        self.user = user
        self.name = "users"

    def query(self, **kwargs):
        return {"Items": [self.user] if self.user else []}


def test_login_validates_and_returns_token_without_revealing_wrong_credentials(monkeypatch):
    user = {"userId": "user-1", "username": "Brigada_1", "role": "brigadista",
            "passwordHash": bcrypt.hashpw(b"password8", bcrypt.gensalt(rounds=4)).decode()}
    monkeypatch.setattr(auth_module, "table", lambda _name: UserTable(user))
    monkeypatch.setattr(auth_module, "login_attempt_allowed", lambda *_args: None)
    monkeypatch.setattr(auth_module, "record_login_failure", lambda *_args: None)
    monkeypatch.setattr(auth_module, "create_token", lambda *args: "jwt-token")
    result = auth_module.handler(event("POST", "/login", {"username": "Brigada_1", "password": "password8"}), None)
    assert result["statusCode"] == 200
    assert json.loads(result["body"])["token"] == "jwt-token"

    result = auth_module.handler(event("POST", "/login", {"username": "Brigada_1", "password": "wrongpass"}), None)
    assert result["statusCode"] == 401
    assert json.loads(result["body"]) == {"error": "invalid_credentials", "message": "Invalid username or password"}
    result = auth_module.handler(event("POST", "/login", {"username": "ééé", "password": "password8"}), None)
    assert result["statusCode"] == 400


def test_admin_create_uses_atomic_username_reservation(monkeypatch):
    transactions = []

    class Client:
        def transact_write_items(self, **kwargs):
            transactions.append(kwargs["TransactItems"])

    class Resource:
        class Meta:
            client = Client()
        meta = Meta()

    monkeypatch.setattr(users_module, "_username_owner", lambda _name: None)
    monkeypatch.setattr(users_module, "table", lambda _name: UserTable())
    monkeypatch.setattr(users_module, "dynamodb_resource", lambda: Resource())
    result = users_module._create({"username": "new_user", "password": "password8", "role": "brigadista"},
                                  {"userId": "admin", "role": "admin"})
    assert result["statusCode"] == 201
    assert transactions[0][1]["Put"]["Item"] == {"userId": {"S": "username#new_user"}}
    encoded = transactions[0][0]["Put"]["Item"]["passwordHash"]["S"]
    assert bcrypt.checkpw(b"password8", encoded.encode())


def test_create_non_string_role_is_a_flat_400(monkeypatch):
    monkeypatch.setattr(users_module, "_username_owner", lambda _name: None)
    result = users_module.handle(lambda *_: users_module._create(
        {"username": "new_user", "password": "password8", "role": []}, {"role": "admin"}))({}, None)
    assert result["statusCode"] == 400
    assert json.loads(result["body"])["field"] == "role"


def test_wind_post_is_idempotent_and_uses_authenticated_identity(monkeypatch):
    now = 1_800_000_000
    monkeypatch.setattr(wind_module.time, "time", lambda: now)
    monkeypatch.setattr(wind_module, "authorize", lambda _event: {
        "userId": "from-jwt", "username": "reporter", "role": "brigadista"})
    monkeypatch.setattr(wind_module, "enforce_api_limit", lambda _user: None)

    class WindTable:
        name = "wind"
        def __init__(self):
            self.items = {}
        def put_item(self, Item, ConditionExpression):
            if Item["reportId"] in self.items:
                raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
            self.items[Item["reportId"]] = Item

    wind_table = WindTable()
    monkeypatch.setattr(wind_module, "table", lambda _name: wind_table)
    payload = {"latitude": -34.6, "longitude": -58.4, "direction": 40, "speed": 12,
               "timestamp": now, "calibration": {"referenceHeading": 40, "timestamp": now},
               "clientReportId": "device_001", "userId": "spoofed"}
    first = wind_module.handler(event("POST", "/wind/reports", payload), None)
    second = wind_module.handler(event("POST", "/wind/reports", payload), None)
    one, two = json.loads(first["body"]), json.loads(second["body"])
    assert first["statusCode"] == 200 and second["statusCode"] == 200
    assert one["reportId"] == two["reportId"]
    assert one["confirmationCode"] == two["confirmationCode"]
    assert len(wind_table.items) == 1
    stored = next(iter(wind_table.items.values()))
    assert stored["userId"] == "from-jwt"
    assert stored["ttl"] == now + 7 * 86400


def test_user_id_from_path_is_authorized_against_token(monkeypatch):
    monkeypatch.setattr(users_module, "authorize", lambda _event: {
        "userId": "self", "username": "selfuser", "role": "brigadista"})
    monkeypatch.setattr(users_module, "enforce_api_limit", lambda _user: None)
    result = users_module.handler(event("GET", "/users/other", headers={"authorization": "Bearer token"}), None)
    assert result["statusCode"] == 403
    assert set(json.loads(result["body"])) == {"error", "message"}
