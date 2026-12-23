# Script para configurar ADB REVERSE (no forward)
# REVERSE permite que el dispositivo acceda a localhost del HOST
# Es el metodo correcto para desarrollo con React Native

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Configuracion de ADB REVERSE" -ForegroundColor White
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# Verificar ADB
$adb = Get-Command adb -ErrorAction SilentlyContinue
if (-not $adb) {
    Write-Host "ERROR: ADB no encontrado" -ForegroundColor Red
    exit 1
}

Write-Host "OK: ADB encontrado" -ForegroundColor Green
Write-Host ""

# Verificar dispositivo
Write-Host "1. Verificando dispositivo conectado..." -ForegroundColor Yellow
$devices = adb devices 2>&1 | Select-String "device$"

if (-not $devices) {
    Write-Host ""
    Write-Host "ERROR: No hay dispositivo conectado" -ForegroundColor Red
    Write-Host ""
    Write-Host "Conecta tu dispositivo:" -ForegroundColor Yellow
    Write-Host "  1. Conecta Samsung por USB" -ForegroundColor White
    Write-Host "  2. Acepta dialogo de depuracion" -ForegroundColor White
    Write-Host "  3. Verifica: adb devices" -ForegroundColor White
    Write-Host ""
    exit 1
}

Write-Host "OK: Dispositivo conectado" -ForegroundColor Green
adb devices
Write-Host ""

# Configurar REVERSE
Write-Host "2. Configurando ADB REVERSE..." -ForegroundColor Yellow
Write-Host ""

# Puerto 8000 - Backend
Write-Host "   Puerto 8000 (API local)..." -ForegroundColor White
$result8000 = adb reverse tcp:8000 tcp:8000 2>&1

if ($LASTEXITCODE -eq 0) {
    Write-Host "   OK: tcp:8000 -> tcp:8000" -ForegroundColor Green
} else {
    Write-Host "   ERROR: $result8000" -ForegroundColor Red
}

# Puerto 8081 - Metro
Write-Host ""
Write-Host "   Puerto 8081 (Metro Bundler)..." -ForegroundColor White
$result8081 = adb reverse tcp:8081 tcp:8081 2>&1

if ($LASTEXITCODE -eq 0) {
    Write-Host "   OK: tcp:8081 -> tcp:8081" -ForegroundColor Green
} else {
    Write-Host "   ERROR: $result8081" -ForegroundColor Red
}

Write-Host ""

# Verificar configuracion
Write-Host "3. Verificando configuracion..." -ForegroundColor Yellow
Write-Host ""

Write-Host "REVERSE activo:" -ForegroundColor Cyan
$reverseList = adb reverse --list 2>&1

if ($reverseList -and $reverseList -notmatch "error") {
    $reverseList | ForEach-Object {
        Write-Host "   $_" -ForegroundColor Gray
    }
} else {
    Write-Host "   (No se pudo listar - pero deberia estar configurado)" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Configuracion Completada" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "QUE HACE ADB REVERSE:" -ForegroundColor Yellow
Write-Host "   Permite que el DISPOSITIVO acceda al HOST" -ForegroundColor Gray
Write-Host ""
Write-Host "   Dispositivo -> localhost:8000 -> PC:8000 (API local)" -ForegroundColor Cyan
Write-Host "   Dispositivo -> localhost:8081 -> PC:8081 (Metro)" -ForegroundColor Cyan
Write-Host ""

Write-Host "CONFIGURACION .ENV:" -ForegroundColor Yellow
Write-Host "   Usa 'localhost' en todas las URLs:" -ForegroundColor Gray
Write-Host "   AUTH_FUNCTION_URL=http://localhost:8000" -ForegroundColor White
Write-Host "   USERS_FUNCTION_URL=http://localhost:8000" -ForegroundColor White
Write-Host "   WIND_FUNCTION_URL=http://localhost:8000" -ForegroundColor White
Write-Host "   WEATHER_FUNCTION_URL=http://localhost:8000" -ForegroundColor White
Write-Host "   (etc.)" -ForegroundColor Gray
Write-Host ""

Write-Host "IMPORTANTE:" -ForegroundColor Yellow
Write-Host "   - Se pierde al desconectar USB" -ForegroundColor Gray
Write-Host "   - Volver a ejecutar este script si reconectas" -ForegroundColor Gray
Write-Host "   - Requiere USB (no funciona con WiFi)" -ForegroundColor Gray
Write-Host ""

Write-Host "COMANDOS UTILES:" -ForegroundColor Yellow
Write-Host "   # Ver reverse activo" -ForegroundColor Cyan
Write-Host "   adb reverse --list" -ForegroundColor Gray
Write-Host ""
Write-Host "   # Eliminar todo reverse" -ForegroundColor Cyan
Write-Host "   adb reverse --remove-all" -ForegroundColor Gray
Write-Host ""
Write-Host "   # Eliminar puerto especifico" -ForegroundColor Cyan
Write-Host "   adb reverse --remove tcp:8000" -ForegroundColor Gray
Write-Host ""

Write-Host "AHORA EJECUTA LA APP:" -ForegroundColor Yellow
Write-Host "   cd frontend" -ForegroundColor Cyan
Write-Host "   npm run android" -ForegroundColor Cyan
Write-Host ""
