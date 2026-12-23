#!/usr/bin/env python3
"""Local HTTP adapter for the Lambda handlers and DynamoDB Local."""

import argparse
import os
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlsplit

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from auth.handler import handler as auth_handler
from users.handler import handler as users_handler
from wind.handler import handler as wind_handler
from weather.handler import handler as weather_handler


def create_local_tables(client):
    definitions = {
        "fireaware-users": {
            "AttributeDefinitions": [{"AttributeName": "userId", "AttributeType": "S"},
                                     {"AttributeName": "username", "AttributeType": "S"}],
            "KeySchema": [{"AttributeName": "userId", "KeyType": "HASH"}],
            "GlobalSecondaryIndexes": [{"IndexName": "username-index",
                "KeySchema": [{"AttributeName": "username", "KeyType": "HASH"}],
                "Projection": {"ProjectionType": "ALL"}}],
        },
        "fireaware-wind": {
            "AttributeDefinitions": [{"AttributeName": "reportId", "AttributeType": "S"},
                                     {"AttributeName": "geohash", "AttributeType": "S"},
                                     {"AttributeName": "timestampKey", "AttributeType": "S"}],
            "KeySchema": [{"AttributeName": "reportId", "KeyType": "HASH"}],
            "GlobalSecondaryIndexes": [{"IndexName": "geohash-index",
                "KeySchema": [{"AttributeName": "geohash", "KeyType": "HASH"},
                              {"AttributeName": "timestampKey", "KeyType": "RANGE"}],
                "Projection": {"ProjectionType": "ALL"}}],
        },
        "fireaware-rate-limit": {
            "AttributeDefinitions": [{"AttributeName": "key", "AttributeType": "S"}],
            "KeySchema": [{"AttributeName": "key", "KeyType": "HASH"}],
        },
        "fireaware-weather-cache": {
            "AttributeDefinitions": [{"AttributeName": "cacheKey", "AttributeType": "S"}],
            "KeySchema": [{"AttributeName": "cacheKey", "KeyType": "HASH"}],
        },
    }
    existing = set(client.list_tables().get("TableNames", []))
    for name, definition in definitions.items():
        if name not in existing:
            client.create_table(TableName=name, **definition,
                                BillingMode="PAY_PER_REQUEST")
            client.get_waiter("table_exists").wait(TableName=name)


class LocalHandler(BaseHTTPRequestHandler):
    server_version = "FireAwareLocal/1.0"

    def do_OPTIONS(self):
        self._dispatch()

    def do_GET(self):
        self._dispatch()

    def do_POST(self):
        self._dispatch()

    def do_PUT(self):
        self._dispatch()

    def _dispatch(self):
        parsed = urlsplit(self.path)
        body = self.rfile.read(int(self.headers.get("content-length", "0"))).decode("utf-8") if self.headers.get("content-length") else None
        event = {
            "version": "2.0", "rawPath": parsed.path,
            "rawQueryString": parsed.query,
            "queryStringParameters": {key: values[-1] for key, values in parse_qs(parsed.query, keep_blank_values=True).items()},
            "headers": {key.lower(): value for key, value in self.headers.items()},
            "body": body, "isBase64Encoded": False,
            "requestContext": {"http": {"method": self.command, "sourceIp": self.client_address[0]}},
        }
        selected = auth_handler if parsed.path == "/login" else (
            users_handler if parsed.path == "/users" or parsed.path.startswith("/users/") else
            wind_handler if parsed.path == "/wind/reports" else
            weather_handler if parsed.path == "/weather/wind" else None)
        result = selected(event, None) if selected else {"statusCode": 404, "headers": {}, "body": '{"error":"not_found","message":"Route not found"}'}
        self.send_response(result["statusCode"])
        for key, value in result.get("headers", {}).items():
            self.send_header(key, value)
        self.end_headers()
        payload = result.get("body", "")
        self.wfile.write(payload.encode("utf-8") if payload else b"")

    def log_message(self, fmt, *args):
        # Do not log request headers, payloads, query strings, tokens or passwords.
        print(f"{self.client_address[0]} request completed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--host", default="127.0.0.1",
        help="Bind address: loopback by default; use 0.0.0.0 only for trusted LAN testing.",
    )
    parser.add_argument("--port", type=int, default=8000, help="Local API port (default: 8000).")
    parser.add_argument("--dynamodb-endpoint", default=os.environ.get("DYNAMODB_ENDPOINT_URL", "http://127.0.0.1:8001"))
    parser.add_argument("--init-tables", action="store_true", help="Create local POC tables if absent.")
    parser.add_argument("--init-tables-only", action="store_true", help="Create local POC tables and exit.")
    args = parser.parse_args()
    if args.init_tables_only and not args.init_tables:
        parser.error("--init-tables-only requires --init-tables.")
    if args.host not in ("127.0.0.1", "localhost", "0.0.0.0"):
        parser.error("Use loopback, or explicitly pass --host 0.0.0.0 for trusted LAN testing.")
    endpoint = urlsplit(args.dynamodb_endpoint)
    if (endpoint.scheme != "http" or endpoint.hostname not in ("127.0.0.1", "localhost", "::1")
            or endpoint.username or endpoint.password or endpoint.path not in ("", "/")
            or endpoint.query or endpoint.fragment):
        parser.error("DynamoDB endpoint must be loopback HTTP.")
    if os.environ.get("LOCAL_MODE") != "1":
        parser.error("Set LOCAL_MODE=1 explicitly.")
    if len(os.environ.get("JWT_SECRET_LOCAL", "").encode("utf-8")) < 32:
        parser.error("Set JWT_SECRET_LOCAL to a local-only random value of at least 32 bytes.")
    os.environ["DYNAMODB_ENDPOINT_URL"] = args.dynamodb_endpoint
    os.environ.setdefault("USERS_TABLE", "fireaware-users")
    os.environ.setdefault("WIND_TABLE", "fireaware-wind")
    os.environ.setdefault("RATE_LIMIT_TABLE", "fireaware-rate-limit")
    os.environ.setdefault("WEATHER_CACHE_TABLE", "fireaware-weather-cache")
    dynamodb = boto3.client(
        "dynamodb",
        endpoint_url=args.dynamodb_endpoint,
        region_name="sa-east-1",
        aws_access_key_id="local",
        aws_secret_access_key="local",
        config=Config(
            connect_timeout=2,
            read_timeout=2,
            retries={"total_max_attempts": 1},
        ),
    )
    try:
        dynamodb.list_tables()
    except (BotoCoreError, ClientError) as exc:
        parser.error(f"Cannot reach DynamoDB Local at {args.dynamodb_endpoint}: {exc}")
    print(f"DynamoDB Local connection verified at {args.dynamodb_endpoint}.")
    if args.init_tables:
        create_local_tables(dynamodb)
    if args.init_tables_only:
        return
    server = HTTPServer((args.host, args.port), LocalHandler)
    if args.host == "0.0.0.0":
        print("WARNING: API is exposed on all network interfaces; use only on a trusted private LAN.")
    print(f"Local API listening on http://{args.host}:{args.port}.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
