param(
    [string]$BindAddress = "0.0.0.0",
    [ValidateRange(1, 65535)]
    [int]$Port = 8000,
    [ValidateRange(1, 65535)]
    [int]$DynamoDbPort = 8001,
    [string]$DynamoDbInstallDirectory = (Join-Path $env:LOCALAPPDATA "FireAware\DynamoDBLocal"),
    [string]$DynamoDbDataDirectory = (Join-Path $env:LOCALAPPDATA "FireAware\DynamoDBData")
)

$ErrorActionPreference = "Stop"

function Test-TcpPort {
    param([string]$HostName, [int]$Port)

    $client = [System.Net.Sockets.TcpClient]::new()
    $pending = $null
    try {
        $pending = $client.BeginConnect($HostName, $Port, $null, $null)
        if (-not $pending.AsyncWaitHandle.WaitOne(500)) {
            return $false
        }
        $client.EndConnect($pending)
        return $true
    } catch {
        return $false
    } finally {
        if ($pending) {
            $pending.AsyncWaitHandle.Close()
        }
        $client.Dispose()
    }
}

$python = Get-Command python.exe -ErrorAction SilentlyContinue
if (-not $python) {
    throw "Python 3 is required. Install Python and ensure python.exe is on PATH."
}
& $python.Source -c "import boto3, bcrypt, jwt"
if ($LASTEXITCODE -ne 0) {
    throw "Backend Python dependencies are missing. Run python -m pip install -r requirements.txt from backend."
}

$java = Get-Command java.exe -ErrorAction SilentlyContinue
if (-not $java) {
    throw "DynamoDB Local requires Java 17 or newer. Install a JRE/JDK and ensure java.exe is on PATH."
}
$javaVersionInfo = [System.Diagnostics.ProcessStartInfo]::new()
$javaVersionInfo.FileName = $java.Source
$javaVersionInfo.Arguments = "-version"
$javaVersionInfo.UseShellExecute = $false
$javaVersionInfo.RedirectStandardError = $true
$javaVersionInfo.RedirectStandardOutput = $true
$javaVersionProcess = [System.Diagnostics.Process]::Start($javaVersionInfo)
$javaVersion = $javaVersionProcess.StandardError.ReadToEnd() + $javaVersionProcess.StandardOutput.ReadToEnd()
$javaVersionProcess.WaitForExit()
if ($javaVersionProcess.ExitCode -ne 0) {
    throw "Could not read the installed Java version: $($javaVersion.Trim())"
}
$javaVersionMatch = [regex]::Match($javaVersion, 'version "(\d+)')
if (-not $javaVersionMatch.Success -or [int]$javaVersionMatch.Groups[1].Value -lt 17) {
    throw "DynamoDB Local requires Java 17 or newer. Detected: $($javaVersion.Trim())"
}
if ($Port -eq $DynamoDbPort) {
    throw "The API and DynamoDB Local must use different ports."
}

if (Test-TcpPort -HostName "127.0.0.1" -Port $Port) {
    throw "API port $Port is already occupied. Stop the process using it before running FireAware."
}

$jarPath = Join-Path $DynamoDbInstallDirectory "DynamoDBLocal.jar"
$nativeLibraryPath = Join-Path $DynamoDbInstallDirectory "DynamoDBLocal_lib"
$archivePath = Join-Path $DynamoDbInstallDirectory "dynamodb_local_latest.zip"
$checksumPath = Join-Path $DynamoDbInstallDirectory "dynamodb_local_latest.zip.sha256"
$databasePath = $DynamoDbDataDirectory
$endpoint = "http://127.0.0.1:$DynamoDbPort"

New-Item -ItemType Directory -Force -Path $DynamoDbInstallDirectory, $databasePath | Out-Null

if (-not (Test-Path $jarPath) -or -not (Test-Path $nativeLibraryPath)) {
    $downloadUrl = "https://d1ni2b6xgvw0s0.cloudfront.net/v2.x/dynamodb_local_latest.zip"
    if (-not (Test-Path $archivePath)) {
        Write-Host "Downloading official DynamoDB Local runtime..."
        Invoke-WebRequest -UseBasicParsing -Uri $downloadUrl -OutFile $archivePath
    }
    Invoke-WebRequest -UseBasicParsing -Uri "$downloadUrl.sha256" -OutFile $checksumPath
    $checksum = [regex]::Match((Get-Content -Raw $checksumPath), '(?i)\b[0-9a-f]{64}\b')
    if (-not $checksum.Success) {
        throw "Could not read the DynamoDB Local archive checksum from AWS."
    }
    $actualChecksum = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
    if ($actualChecksum -ne $checksum.Value) {
        Remove-Item -LiteralPath $archivePath -Force
        throw "DynamoDB Local download checksum mismatch. The invalid archive was removed; rerun to download again."
    }
    Expand-Archive -LiteralPath $archivePath -DestinationPath $DynamoDbInstallDirectory -Force
    if (-not (Test-Path $jarPath) -or -not (Test-Path $nativeLibraryPath)) {
        throw "The verified DynamoDB Local archive did not contain the expected runtime files."
    }
}

$env:LOCAL_MODE = "1"
$env:DYNAMODB_ENDPOINT_URL = $endpoint
if (-not $env:JWT_SECRET_LOCAL) {
    $env:JWT_SECRET_LOCAL = & $python.Source -c "import secrets; print(secrets.token_urlsafe(48))"
    if ($LASTEXITCODE -ne 0) {
        throw "Could not generate JWT_SECRET_LOCAL."
    }
}

$databaseProcess = $null
$startedDatabase = $false
$localServer = Join-Path $PSScriptRoot "scripts\local_server.py"
$seedUsers = Join-Path $PSScriptRoot "auth\seed_users.py"

try {
    if (-not (Test-TcpPort -HostName "127.0.0.1" -Port $DynamoDbPort)) {
        $stdoutPath = Join-Path $DynamoDbInstallDirectory "dynamodb-local.stdout.log"
        $stderrPath = Join-Path $DynamoDbInstallDirectory "dynamodb-local.stderr.log"
        $javaArguments = "-Djava.library.path=`"$nativeLibraryPath`" -jar `"$jarPath`" -sharedDb -dbPath `"$databasePath`" -port $DynamoDbPort"
        $databaseProcess = Start-Process -FilePath $java.Source -ArgumentList $javaArguments `
            -WorkingDirectory $DynamoDbInstallDirectory -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
        $startedDatabase = $true

        $ready = $false
        for ($attempt = 0; $attempt -lt 60; $attempt++) {
            $databaseProcess.Refresh()
            if ($databaseProcess.HasExited) {
                if (Test-Path $stderrPath) {
                    Get-Content -LiteralPath $stderrPath -Tail 30
                }
                throw "DynamoDB Local exited during startup (exit code $($databaseProcess.ExitCode))."
            }
            if (Test-TcpPort -HostName "127.0.0.1" -Port $DynamoDbPort) {
                $ready = $true
                break
            }
            Start-Sleep -Milliseconds 500
        }
        if (-not $ready) {
            throw "DynamoDB Local did not open port $DynamoDbPort within 30 seconds."
        }
    } else {
        Write-Host "A process is already listening on port $DynamoDbPort; verifying it is DynamoDB Local."
    }

    & $python.Source $localServer --init-tables --init-tables-only --dynamodb-endpoint $endpoint
    if ($LASTEXITCODE -ne 0) {
        throw "Could not connect to DynamoDB Local or initialize FireAware tables."
    }

    & $python.Source $seedUsers --ensure-local-admin --username admin --endpoint-url $endpoint
    if ($LASTEXITCODE -ne 0) {
        throw "Could not ensure the local admin account."
    }

    Write-Host "Starting FireAware API at http://$BindAddress`:$Port. Press Ctrl+C to stop."
    & $python.Source $localServer --host $BindAddress --port $Port --dynamodb-endpoint $endpoint
    if ($LASTEXITCODE -ne 0) {
        throw "FireAware API exited with code $LASTEXITCODE."
    }
} finally {
    if ($startedDatabase -and $databaseProcess) {
        $databaseProcess.Refresh()
        if (-not $databaseProcess.HasExited) {
            Stop-Process -Id $databaseProcess.Id -ErrorAction SilentlyContinue
            $databaseProcess.WaitForExit(5000)
        }
    }
}
