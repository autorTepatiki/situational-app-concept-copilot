import json
from datetime import datetime, timezone

from ingest.handler import parse_csv


def test_firms_ingestion_filters_country_bbox_deduplicates_and_skips_bad_rows():
    csv = """latitude,longitude,bright_ti4,acq_date,acq_time,satellite,confidence,frp
-34.60,-58.40,310.5,2026-12-22,1234,NOAA-20,h,12.2
-34.60,-58.40,310.5,2026-12-22,1234,NOAA-20,h,12.2
bad,-58.40,310,2026-12-22,1234,NOAA-20,h,2
-10,-58.40,310,2026-12-22,1234,NOAA-20,h,2
"""
    features, invalid = parse_csv(csv, [-74, -56, -53, -20])
    assert len(features) == 1
    assert invalid == 1
    assert features[0]["geometry"]["coordinates"] == [-58.4, -34.6]
    expected = int(datetime(2026, 12, 22, 12, 34, tzinfo=timezone.utc).timestamp())
    assert features[0]["properties"]["detectedAt"] == expected


def test_firms_invalid_csv_header_fails_source_without_features():
    try:
        parse_csv("not,a,firms,file\n1,2,3,4\n", [-180, -90, 180, 90])
    except ValueError as exc:
        assert "coordinate columns" in str(exc)
    else:
        raise AssertionError("invalid input should fail")
