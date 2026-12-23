# Script para eliminar ADB REVERSE
# Limpia la configuracion de puertos reverse

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Limpiar ADB REVERSE" -ForegroundColor White
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# Verificar ADB
$adb = Get-Command adb -ErrorAction SilentlyContinue
if (-not $adb) {
    Write-Host "ERROR: ADB no encontrado" -ForegroundColor Red
    exit 1
}

# Verificar dispositivo
$devices = adb devices 2>&1 | Select-String "device$"
if (-not $devices) {
    Write-Host "ADVERTENCIA: No hay dispositivos conectados" -ForegroundColor Yellow
    Write-Host "            No se puede limpiar reverse sin dispositivo" -ForegroundColor Gray
    Write-Host ""
    exit 1
}

Write-Host "OK: Dispositivo conectado" -ForegroundColor Green
Write-Host ""

# Mostrar reverse actual
Write-Host "1. REVERSE actual:" -ForegroundColor Yellow
$current = adb reverse --list 2>&1

if ($current -and $current -notmatch "error") {
    Write-Host ""
    $current | ForEach-Object { Write-Host "   $_" -ForegroundColor Gray }
    Write-Host ""
} else {
    Write-Host "   (Ningun reverse configurado)" -ForegroundColor Gray
    Write-Host ""
    Write-Host "No hay nada que limpiar." -ForegroundColor Green
    exit 0
}

# Eliminar reverse
Write-Host "2. Eliminando todo ADB REVERSE..." -ForegroundColor Yellow
Write-Host ""

$result = adb reverse --remove-all 2>&1

if ($LASTEXITCODE -eq 0) {
    Write-Host "   OK: Todos los reverse eliminados" -ForegroundColor Green
} else {
    Write-Host "   ERROR: $result" -ForegroundColor Red
}

Write-Host ""

# Eliminar proxy global
Write-Host "3. Eliminando proxy global HTTP..." -ForegroundColor Yellow
Write-Host ""

$proxyResult = adb shell settings delete global http_proxy 2>&1

if ($LASTEXITCODE -eq 0) {
    Write-Host "   OK: Proxy global eliminado" -ForegroundColor Green
} else {
    Write-Host "   ERROR: $proxyResult" -ForegroundColor Red
}

Write-Host ""

# Verificar
Write-Host "4. Verificacion:" -ForegroundColor Yellow
Write-Host ""
Write-Host "   ADB Reverse:" -ForegroundColor Gray
$afterClean = adb reverse --list 2>&1

if ($afterClean -and $afterClean -notmatch "error" -and $afterClean.Trim()) {
    Write-Host "   ADVERTENCIA: Todavia hay reverse:" -ForegroundColor Yellow
    $afterClean | ForEach-Object { Write-Host "      $_" -ForegroundColor Gray }
} else {
    Write-Host "      OK: No hay reverse configurado" -ForegroundColor Green
}

Write-Host ""
Write-Host "   Proxy Global:" -ForegroundColor Gray
$proxyCheck = adb shell settings get global http_proxy 2>&1

if ($proxyCheck -eq "null" -or [string]::IsNullOrWhiteSpace($proxyCheck)) {
    Write-Host "      OK: Proxy desactivado" -ForegroundColor Green
} else {
    Write-Host "      ADVERTENCIA: Proxy = $proxyCheck" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Limpieza Completada" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "PARA RECONFIGURAR:" -ForegroundColor Yellow
Write-Host "   .\scripts\setup-adb-reverse.ps1" -ForegroundColor Cyan
Write-Host ""
Write-Host "O manualmente:" -ForegroundColor Yellow
Write-Host "   adb reverse tcp:8000 tcp:8000" -ForegroundColor Cyan
Write-Host "   adb reverse tcp:8081 tcp:8081" -ForegroundColor Cyan
Write-Host ""
