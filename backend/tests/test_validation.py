import json

import pytest

from common.errors import ApiError, error_response
from common.http import body_object
from common.validation import bbox, password, username, wind_report


NOW = 1_800_000_000


@pytest.mark.parametrize("value", ["aé_", "éabc", "x" * 51, "bad-name", 123, None])
def test_username_rejects_non_ascii_or_invalid_values(value):
    with pytest.raises(ApiError) as error:
        username(value)
    assert error.value.status == 400
    assert error.value.field == "username"


def test_password_uses_utf8_byte_length():
    assert password("ábcdefg") == "ábcdefg"  # exactly eight UTF-8 bytes
    with pytest.raises(ApiError):
        password("ábcdef")
    with pytest.raises(ApiError):
        password("é" * 37)


def _report(**updates):
    value = {"latitude": -34.6, "longitude": -58.4, "direction": 360, "speed": 0.0,
             "timestamp": NOW, "calibration": {"referenceHeading": 359, "timestamp": NOW},
             "clientReportId": "client_001"}
    return {**value, **updates}


def test_wind_accepts_360_and_normalizes_to_zero():
    assert wind_report(_report(), NOW)["direction"] == 0


@pytest.mark.parametrize("timestamp", [NOW + 301, NOW - 7 * 86400 - 1, NOW * 1000])
def test_wind_rejects_stale_future_and_millisecond_timestamps(timestamp):
    with pytest.raises(ApiError) as error:
        wind_report(_report(timestamp=timestamp), NOW)
    assert error.value.field == "timestamp"


@pytest.mark.parametrize("value", [float("nan"), float("inf"), True, "1"])
def test_wind_rejects_non_finite_or_wrong_numeric_types(value):
    with pytest.raises(ApiError):
        wind_report(_report(latitude=value), NOW)


def test_wind_rejects_arbitrarily_large_json_integer_without_500():
    with pytest.raises(ApiError) as error:
        wind_report(_report(latitude=10**10000), NOW)
    assert error.value.field == "latitude"


def test_password_rejects_unpaired_unicode_surrogate():
    with pytest.raises(ApiError) as error:
        password("1234567\ud800")
    assert error.value.field == "password"


def test_wind_timestamp_boundary_and_client_report_id():
    assert wind_report(_report(timestamp=NOW - 7 * 86400), NOW)["timestamp"] == NOW - 7 * 86400
    for client_id in ("short", "not/allowed", "x" * 65):
        with pytest.raises(ApiError) as error:
            wind_report(_report(clientReportId=client_id), NOW)
        assert error.value.field == "clientReportId"


def test_calibration_timestamp_must_not_be_in_the_future_but_has_no_age_limit():
    old_calibration = _report(calibration={"referenceHeading": 0, "timestamp": NOW - 30 * 86400})
    assert wind_report(old_calibration, NOW)["calibration"]["timestamp"] == NOW - 30 * 86400
    with pytest.raises(ApiError) as error:
        wind_report(_report(calibration={"referenceHeading": 0, "timestamp": NOW + 1}), NOW)
    assert error.value.field == "calibration.timestamp"


def test_body_rejects_non_object_and_nonstandard_json_constants():
    for value in ("[]", "null", '{"x":NaN}'):
        with pytest.raises(ApiError):
            body_object({"body": value})


def test_bbox_strictness_and_cell_cap():
    with pytest.raises(ApiError):
        bbox("-181,0,0,1")
    with pytest.raises(ApiError):
        bbox("-180,-90,180,90")
    west, south, east, north, cells = bbox("-58.5,-34.7,-58.3,-34.5")
    assert (west, south, east, north) == (-58.5, -34.7, -58.3, -34.5)
    assert len(cells) <= 100


def test_flat_error_shape_and_retry_after_headers():
    result = error_response(ApiError(429, "rate_limited", "Too many", retry_after=12))
    assert result["statusCode"] == 429
    assert result["headers"]["retry-after"] == "12"
    assert json.loads(result["body"]) == {
        "error": "rate_limited", "message": "Too many", "retry_after": 12,
    }
