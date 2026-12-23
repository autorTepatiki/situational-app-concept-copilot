import os
from functools import lru_cache

import boto3
from botocore.config import Config


@lru_cache(maxsize=None)
def dynamodb_resource():
    endpoint = os.environ.get("DYNAMODB_ENDPOINT_URL")
    if endpoint and os.environ.get("LOCAL_MODE") == "1":
        return boto3.resource("dynamodb", endpoint_url=endpoint, region_name="sa-east-1",
                              aws_access_key_id="local", aws_secret_access_key="local",
                              config=Config(connect_timeout=2, read_timeout=5,
                                            retries={"total_max_attempts": 1}))
    return boto3.resource("dynamodb")


def table(name_env: str):
    name = os.environ.get(name_env)
    if not name:
        raise RuntimeError(f"Missing required configuration: {name_env}")
    return dynamodb_resource().Table(name)
