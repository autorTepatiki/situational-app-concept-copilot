from decimal import Decimal

import pytest

from common import rate_limit
from common.errors import ApiError


class TokenBucket:
    def __init__(self):
        self.item = None

    def get_item(self, **_kwargs):
        return {"Item": dict(self.item)} if self.item else {}

    def put_item(self, Item, **_kwargs):
        if self.item is not None:
            raise rate_limit.ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.item = dict(Item)

    def update_item(self, **kwargs):
        names, values = kwargs["ExpressionAttributeNames"], kwargs["ExpressionAttributeValues"]
        expected = values[":version"]
        if int(self.item["version"]) != int(expected):
            raise rate_limit.ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        self.item.update({
            "tokens": Decimal(str(values[":tokens"])),
            "updatedAt": int(values[":now"]),
            "version": int(values[":next"]),
            "expiresAt": int(values[":expiry"]),
        })


class FailedAttemptTable:
    def __init__(self):
        self.items = {}

    def get_item(self, Key, **_kwargs):
        item = self.items.get(Key["key"])
        return {"Item": dict(item)} if item else {}

    def update_item(self, Key, **kwargs):
        key = Key["key"]
        item = self.items.get(key)
        values = kwargs["ExpressionAttributeValues"]
        start = values[":start"]
        condition = kwargs["ConditionExpression"]
        if "windowStart <>" in condition:
            if item and item["windowStart"] != start:
                self.items[key] = {"key": key, "count": 1, "windowStart": start,
                                   "expiresAt": values[":expires"]}
                return
            raise rate_limit.ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        threshold = values[":limit"]
        if item and item["windowStart"] == start and item["count"] >= threshold:
            raise rate_limit.ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        count = item["count"] if item and item["windowStart"] == start else values[":zero"]
        self.items[key] = {"key": key, "count": count + values[":one"], "windowStart": start,
                           "expiresAt": values[":expires"]}


def test_api_bucket_allows_100_burst_then_refills(monkeypatch):
    bucket = TokenBucket()
    monkeypatch.setattr(rate_limit, "table", lambda _name: bucket)
    for _ in range(100):
        rate_limit.enforce_api_limit("user", now=1000)
    with pytest.raises(ApiError) as error:
        rate_limit.enforce_api_limit("user", now=1000)
    assert error.value.status == 429
    assert 1 <= error.value.retry_after <= 1
    rate_limit.enforce_api_limit("user", now=1060)


def test_login_failed_attempt_caps_are_atomic_and_reset_by_window(monkeypatch):
    table = FailedAttemptTable()
    monkeypatch.setattr(rate_limit, "table", lambda _name: table)
    for _ in range(5):
        rate_limit.record_login_failure("alice", "192.0.2.1", now=1000)
    with pytest.raises(ApiError) as error:
        rate_limit.record_login_failure("alice", "192.0.2.1", now=1000)
    assert error.value.status == 429
    assert table.items["login:user:alice"]["count"] == 5
    rate_limit.record_login_failure("alice", "192.0.2.1", now=1900)
    assert table.items["login:user:alice"]["count"] == 1


def test_login_rate_limit_fails_closed_but_api_limit_fails_open(monkeypatch):
    monkeypatch.setattr(rate_limit, "table", lambda _name: (_ for _ in ()).throw(ConnectionError()))
    with pytest.raises(ApiError) as error:
        rate_limit.login_attempt_allowed("u", "ip", now=1000)
    assert error.value.status == 503
    rate_limit.enforce_api_limit("u", now=1000)
