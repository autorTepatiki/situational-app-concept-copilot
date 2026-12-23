import hashlib
import time
import uuid
from decimal import Decimal

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from common.auth import authorize
from common.config import table
from common.errors import ApiError, handle, response
from common.http import body_object, method_path, query_params
from common.rate_limit import enforce_api_limit
from common.validation import bbox, wind_report
from common.weather_service import get_weather, points_for_bbox


def _submit(body, actor):
    now = int(time.time())
    valid = wind_report(body, now)
    report_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f"fireaware:{actor['userId']}:{valid['clientReportId']}"))
    confirmation = hashlib.sha256(report_id.encode()).hexdigest()[:8].upper()
    from common.geohash import encode
    geohash = encode(valid["latitude"], valid["longitude"], 4)
    item = {**valid, "reportId": report_id, "userId": actor["userId"], "reporter": actor["username"],
            "receivedAt": now, "ttl": now + 7 * 86400, "geohash": geohash,
            "timestampKey": f"{valid['timestamp']:010d}#{report_id}"}
    item = {key: Decimal(str(value)) if isinstance(value, float) else value for key, value in item.items()}
    try:
        table("WIND_TABLE").put_item(Item=item, ConditionExpression="attribute_not_exists(reportId)")
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
    # Deterministic idempotency key means collisions are not possible without a SHA-1 UUID collision.
    return response(200, {"reportId": report_id, "confirmationCode": confirmation, "receivedAt": now})


def _query_reports(west, south, east, north, cells, hours):
    now = int(time.time())
    lower = now - hours * 3600
    reports = {}
    wind_table = table("WIND_TABLE")
    for cell in cells:
        start = f"{lower:010d}#"
        request = {"IndexName": "geohash-index",
                   "KeyConditionExpression": Key("geohash").eq(cell) & Key("timestampKey").gte(start)}
        while True:
            result = wind_table.query(**request)
            for item in result.get("Items", []):
                lat, lon, timestamp = item.get("latitude"), item.get("longitude"), item.get("timestamp")
                if south <= lat <= north and west <= lon <= east and lower <= timestamp <= now:
                    reports[item["reportId"]] = {
                        "reportId": item["reportId"], "userId": item["userId"], "reporter": item["reporter"],
                        "latitude": float(lat), "longitude": float(lon), "direction": int(item["direction"]),
                        "speed": float(item["speed"]), "timestamp": int(timestamp),
                    }
            if "LastEvaluatedKey" not in result:
                break
            request["ExclusiveStartKey"] = result["LastEvaluatedKey"]
    return list(reports.values())


def _hours(value):
    if value is None:
        return 6
    try:
        hours = int(value)
    except (ValueError, TypeError):
        raise ApiError(400, "validation_error", "hours must be an integer from 1 to 168", "hours")
    if str(hours) != str(value) or not 1 <= hours <= 168:
        raise ApiError(400, "validation_error", "hours must be an integer from 1 to 168", "hours")
    return hours


def _wind(event, _context):
    method, path = method_path(event)
    actor = authorize(event)
    enforce_api_limit(actor["userId"])
    if path != "/wind/reports":
        raise ApiError(404, "not_found", "Route not found")
    if method == "POST":
        return _submit(body_object(event), actor)
    if method != "GET":
        raise ApiError(404, "not_found", "Route not found")
    params = query_params(event)
    west, south, east, north, cells = bbox(params.get("bbox"))
    hours = _hours(params.get("hours"))
    user_reports = _query_reports(west, south, east, north, cells, hours)
    api_data, _cached = get_weather(points_for_bbox(west, south, east, north))
    now = int(time.time())
    return response(200, {"userReports": user_reports, "apiData": api_data,
                          "count": len(user_reports), "apiDataCount": len(api_data),
                          "timeRange": {"from": now - hours * 3600, "to": now, "hoursRequested": hours}})


handler = handle(_wind)
