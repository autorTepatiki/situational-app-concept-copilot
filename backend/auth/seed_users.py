#!/usr/bin/env python3
"""Create the first FireAware administrator or a local-only test account."""

import argparse
import getpass
import os
import re
import sys
import uuid
from datetime import datetime, timezone

import bcrypt
import boto3
from boto3.dynamodb.types import TypeSerializer
from botocore.config import Config


USERNAME = re.compile(r"^[A-Za-z0-9_]{3,50}$", re.ASCII)


def _validate_username(value):
    if not USERNAME.fullmatch(value):
        raise ValueError("Username must be 3-50 ASCII letters, digits or underscores.")
    return value


def _password(prompt, minimum):
    value = getpass.getpass(prompt)
    if len(value) < minimum or len(value.encode("utf-8")) > 72:
        raise ValueError(f"Password must contain at least {minimum} characters and at most 72 UTF-8 bytes.")
    confirm = getpass.getpass("Confirm password: ")
    if value != confirm:
        raise ValueError("Passwords do not match.")
    return value


def _create(table_name, name, secret, role, region, profile, account, endpoint):
    session = boto3.Session(profile_name=profile, region_name=region) if profile else boto3.Session(region_name=region)
    if endpoint:
        client = session.client("dynamodb", endpoint_url=endpoint,
                               aws_access_key_id="local", aws_secret_access_key="local")
    else:
        if not profile or not account:
            raise ValueError("AWS seeding requires explicit --profile and --account.")
        caller = session.client("sts").get_caller_identity()
        if caller.get("Account") != account:
            raise ValueError("AWS caller account does not match --account.")
        client = session.client("dynamodb")
    user_id = str(uuid.uuid4())
    now = int(datetime.now(timezone.utc).timestamp())
    hashed = bcrypt.hashpw(secret.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("ascii")
    serializer = TypeSerializer()
    user = {"userId": user_id, "username": name, "passwordHash": hashed, "role": role,
            "createdAt": now, "updatedAt": now}
    try:
        client.transact_write_items(TransactItems=[
            {"Put": {"TableName": table_name, "Item": {k: serializer.serialize(v) for k, v in user.items()},
                     "ConditionExpression": "attribute_not_exists(userId)"}},
            {"Put": {"TableName": table_name, "Item": {"userId": {"S": f"username#{name}"}},
                     "ConditionExpression": "attribute_not_exists(userId)"}},
        ])
    except client.exceptions.TransactionCanceledException:
        raise ValueError("Username already exists.")
    print(f"Created {role} account {name!r} (userId {user_id}).")


def _local_admin_exists(table_name, name, region, endpoint):
    client = boto3.client(
        "dynamodb",
        endpoint_url=endpoint,
        region_name=region,
        aws_access_key_id="local",
        aws_secret_access_key="local",
        config=Config(connect_timeout=2, read_timeout=5,
                      retries={"total_max_attempts": 1}),
    )
    result = client.query(
        TableName=table_name,
        IndexName="username-index",
        KeyConditionExpression="#username = :username",
        ExpressionAttributeNames={"#username": "username"},
        ExpressionAttributeValues={":username": {"S": name}},
        Limit=1,
    )
    user = next(iter(result.get("Items", [])), None)
    if user and user.get("role", {}).get("S") != "admin":
        raise ValueError(f"Local username {name!r} exists but is not an administrator.")
    return user is not None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--admin-only", action="store_true", help="Create one administrator.")
    mode.add_argument("--test-users", action="store_true", help="Create one brigadista for a local test server.")
    mode.add_argument("--local-admin", action="store_true", help="Create a local-only administrator.")
    mode.add_argument("--ensure-local-admin", action="store_true",
                      help="Create the local administrator only if it does not exist.")
    parser.add_argument("--region", default="sa-east-1")
    parser.add_argument("--table", default=os.environ.get("USERS_TABLE", "fireaware-users"))
    parser.add_argument("--username", help="Username; prompted interactively if omitted.")
    parser.add_argument("--profile", help="Explicit AWS CLI profile (required for --admin-only).")
    parser.add_argument("--account", help="Expected 12-digit AWS account (required for --admin-only).")
    parser.add_argument(
        "--endpoint-url", help="Loopback DynamoDB Local endpoint; required for local account modes."
    )
    args = parser.parse_args(argv)
    local_mode = args.test_users or args.local_admin or args.ensure_local_admin
    if local_mode:
        if not args.endpoint_url:
            parser.error("Local account modes require --endpoint-url to DynamoDB Local.")
        if not re.match(r"^http://(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$", args.endpoint_url):
            parser.error("Local account endpoint must be loopback HTTP; remote endpoints are refused.")
        if args.profile or args.account:
            parser.error("Local account modes cannot use AWS profile or account arguments.")
        role, minimum = ("admin", 8) if args.local_admin or args.ensure_local_admin else ("brigadista", 8)
    else:
        if not args.profile or not args.account or not re.fullmatch(r"\d{12}", args.account):
            parser.error("--admin-only requires --profile and a 12-digit --account.")
        if args.endpoint_url:
            parser.error("--endpoint-url is only supported with local account modes.")
        if args.username:
            parser.error("--username is only supported for local account modes.")
        role, minimum = "admin", 12
    try:
        local_admin = args.local_admin or args.ensure_local_admin
        name = _validate_username(
            args.username if args.username is not None
            else "admin" if local_admin
            else input("Username: ").strip()
        )
        if args.ensure_local_admin and _local_admin_exists(
            args.table, name, args.region, args.endpoint_url
        ):
            print(f"Local administrator {name!r} already exists; leaving it unchanged.")
            return 0
        secret = _password("Password: ", minimum)
        _create(args.table, name, secret, role, args.region, args.profile, args.account, args.endpoint_url)
    except (ValueError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
