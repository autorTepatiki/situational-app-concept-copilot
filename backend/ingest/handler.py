import csv
import calendar
import io
import json
import logging
import math
import math
import os
import time
import urllib.request

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGIONS_PATH = os.path.join(os.path.dirname(__file__), "regions.json")


def parse_csv(text, bbox):
    west, south, east, north = bbox
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames or not {"latitude", "longitude"}.issubset({name.strip().lower() for name in reader.fieldnames}):
        raise ValueError("CSV lacks coordinate columns")
    points = {}
    invalid_rows = 0
    for row in reader:
        try:
            row = {str(k).strip().lower(): (v.strip() if isinstance(v, str) else v) for k, v in row.items()}
            latitude, longitude = float(row["latitude"]), float(row["longitude"])
            if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
                raise ValueError("coordinates out of range")
            if not (south <= latitude <= north and west <= longitude <= east):
                continue
            date = row.get("acq_date", "")
            hhmm = row.get("acq_time", "").zfill(4)
            if len(hhmm) != 4 or not hhmm.isdigit():
                raise ValueError("invalid acquisition time")
            detected = calendar.timegm(time.strptime(f"{date} {hhmm}", "%Y-%m-%d %H%M"))
            confidence = row.get("confidence", "")
            if confidence not in {"l", "n", "h", "low", "nominal", "high"}:
                # FIRMS may use a numeric confidence; preserve it but reject empty/malformed values.
                if not confidence or (not confidence.isdigit()):
                    raise ValueError("invalid confidence")
            brightness = row.get("bright_ti4") or row.get("brightness") or row.get("bright_ti5")
            brightness = float(brightness)
            if not math.isfinite(brightness):
                raise ValueError("invalid brightness")
            frp = float(row["frp"]) if row.get("frp") else None
            if frp is not None and not math.isfinite(frp):
                raise ValueError("invalid fire radiative power")
            feature = {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [longitude, latitude]},
                "properties": {
                    "detectedAt": detected,
                    "confidence": confidence,
                    "brightness": brightness,
                    "frp": frp,
                    "satellite": row.get("satellite"),
                    "daynight": row.get("daynight"),
                },
            }
            identity = (round(latitude, 5), round(longitude, 5), detected)
            points[identity] = feature
        except (ValueError, TypeError, KeyError, OverflowError):
            invalid_rows += 1
            logger.warning("Skipping malformed FIRMS row")
    return list(points.values()), invalid_rows


def _download(key, source, bbox):
    west, south, east, north = bbox
    encoded_bbox = ",".join(str(value) for value in (west, south, east, north))
    url = f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/{key}/{source}/{encoded_bbox}/1"
    request = urllib.request.Request(url, headers={"User-Agent": "FireAware/1.0"})
    with urllib.request.urlopen(request, timeout=20) as result:
        return result.read().decode("utf-8-sig")


def _active_bbox(config):
    override = os.environ.get("BBOX_OVERRIDE", "").strip()
    if not override:
        return config["bbox"]
    try:
        values = [float(value) for value in override.split(",")]
    except ValueError:
        raise ValueError("BBOX_OVERRIDE must be west,south,east,north")
    if (len(values) != 4 or any(not math.isfinite(value) for value in values)
            or not (-180 <= values[0] <= values[2] <= 180 and -90 <= values[1] <= values[3] <= 90)):
        raise ValueError("BBOX_OVERRIDE coordinates are invalid")
    return values


def _emit_metric(value):
    # CloudWatch Embedded Metric Format: missing runs are alarmed as zero datapoints.
    logger.info(json.dumps({
        "_aws": {"Timestamp": int(time.time() * 1000), "CloudWatchMetrics": [{
            "Namespace": "FireAware/IngestFeatures", "Dimensions": [["Region"]], "Metrics": [
                {"Name": "Features", "Unit": "Count"}
            ]}]},
        "Region": os.environ.get("REGION_CODE", "ARG"), "Features": value,
    }))


def handler(event, context):
    with open(REGIONS_PATH, encoding="utf-8") as file:
        regions = json.load(file)
    region_code = os.environ.get("REGION_CODE", "ARG")
    config = regions[region_code]
    area = _active_bbox(config)
    parameter = os.environ.get("FIRMS_PARAMETER", "/fireaware/firms-map-key")
    key = boto3.client("ssm").get_parameter(Name=parameter, WithDecryption=True)["Parameter"]["Value"]
    collected, successes = {}, 0
    for source in config["sources"]:
        try:
            records, invalid = parse_csv(_download(key, source, area), area)
            successes += 1
            for record in records:
                point = record["geometry"]["coordinates"]
                props = record["properties"]
                collected[(round(point[0], 5), round(point[1], 5), props["detectedAt"])] = record
            if invalid:
                logger.warning("FIRMS source %s had %d invalid rows", source, invalid)
        except Exception:
            logger.warning("FIRMS source %s failed", source)
    _emit_metric(len(collected))
    if not successes or not collected:
        raise RuntimeError("No valid FIRMS features; preserving existing object")
    payload = json.dumps({"type": "FeatureCollection", "features": list(collected.values())},
                         separators=(",", ":"), allow_nan=False).encode("utf-8")
    bucket = os.environ["DATA_BUCKET"]
    s3 = boto3.client("s3")
    s3.put_object(Bucket=bucket, Key=f"fires/{region_code}/latest.geojson", Body=payload,
                  ContentType="application/geo+json", CacheControl="max-age=300")
    return {"region": region_code, "features": len(collected)}
