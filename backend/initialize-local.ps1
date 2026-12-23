param(
    [string]$DynamoDbEndpoint = "http://127.0.0.1:8001"
)

$ErrorActionPreference = "Stop"

if ($DynamoDbEndpoint -notmatch '^http://(localhost|127\.0\.0\.1)(:\d+)?/?$') {
    throw "DynamoDbEndpoint must use loopback HTTP."
}

$endpointUri = [Uri]$DynamoDbEndpoint
if (-not (Test-NetConnection -ComputerName $endpointUri.Host -Port $endpointUri.Port -InformationLevel Quiet -WarningAction SilentlyContinue)) {
    throw "DynamoDB Local is not reachable at $DynamoDbEndpoint. Start it first, then rerun this script."
}

$env:LOCAL_MODE = "1"
if (-not $env:JWT_SECRET_LOCAL) {
    $env:JWT_SECRET_LOCAL = python.exe -c "import secrets; print(secrets.token_urlsafe(48))"
    if ($LASTEXITCODE -ne 0) {
        throw "Could not generate JWT_SECRET_LOCAL."
    }
}

$localServer = Join-Path $PSScriptRoot "scripts\local_server.py"
$seedUsers = Join-Path $PSScriptRoot "auth\seed_users.py"

python.exe $localServer --init-tables --init-tables-only --dynamodb-endpoint $DynamoDbEndpoint
if ($LASTEXITCODE -ne 0) {
    throw "Could not initialize the local FireAware tables."
}

python.exe $seedUsers --local-admin --username admin --endpoint-url $DynamoDbEndpoint
if ($LASTEXITCODE -ne 0) {
    throw "Could not create the local admin account."
}

Write-Host "Local admin account created. Start the API with .\run.ps1 -BindAddress 127.0.0.1 -Port 8000."
