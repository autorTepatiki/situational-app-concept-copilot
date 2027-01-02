#!/usr/bin/env bash
set -uo pipefail

if [[ -t 1 && -z ${NO_COLOR:-} ]]; then
    red=$'\033[31m'
    green=$'\033[32m'
    yellow=$'\033[33m'
    cyan=$'\033[36m'
    white=$'\033[37m'
    gray=$'\033[90m'
    reset=$'\033[0m'
else
    red=""
    green=""
    yellow=""
    cyan=""
    white=""
    gray=""
    reset=""
fi

say() {
    local color=$1
    shift
    printf '%s%s%s\n' "$color" "$*" "$reset"
}

say "$cyan" "============================================================"
say "$white" "  Configuracion de ADB REVERSE"
say "$cyan" "============================================================"
printf '\n'

if ! command -v adb >/dev/null 2>&1; then
    say "$red" "ERROR: ADB no encontrado"
    exit 1
fi

say "$green" "OK: ADB encontrado"
printf '\n'

say "$yellow" "1. Verificando dispositivo conectado..."
devices=$(adb devices 2>&1)
device_lines=$(printf '%s\n' "$devices" | awk '$NF == "device"')

if [[ -z $device_lines ]]; then
    printf '\n'
    say "$red" "ERROR: No hay dispositivo conectado"
    printf '\n'
    say "$yellow" "Conecta tu dispositivo:"
    say "$white" "  1. Conecta Samsung por USB"
    say "$white" "  2. Acepta dialogo de depuracion"
    say "$white" "  3. Verifica: adb devices"
    printf '\n'
    exit 1
fi

say "$green" "OK: Dispositivo conectado"
printf '%s\n\n' "$devices"

say "$yellow" "2. Configurando ADB REVERSE..."
printf '\n'

say "$white" "   Puerto 8000 (API local)..."
if result8000=$(adb reverse tcp:8000 tcp:8000 2>&1); then
    say "$green" "   OK: tcp:8000 -> tcp:8000"
else
    say "$red" "   ERROR: $result8000"
fi

printf '\n'
say "$white" "   Puerto 8081 (Metro Bundler)..."
if result8081=$(adb reverse tcp:8081 tcp:8081 2>&1); then
    say "$green" "   OK: tcp:8081 -> tcp:8081"
else
    say "$red" "   ERROR: $result8081"
fi

printf '\n'
say "$yellow" "3. Verificando configuracion..."
printf '\n'
say "$cyan" "REVERSE activo:"
reverse_list=$(adb reverse --list 2>&1)

if [[ -n $reverse_list ]] && ! grep -qi "error" <<<"$reverse_list"; then
    while IFS= read -r line; do
        say "$gray" "   $line"
    done <<<"$reverse_list"
else
    say "$yellow" "   (No se pudo listar - pero deberia estar configurado)"
fi

printf '\n'
say "$cyan" "============================================================"
say "$green" "  Configuracion Completada"
say "$cyan" "============================================================"
printf '\n'

say "$yellow" "QUE HACE ADB REVERSE:"
say "$gray" "   Permite que el DISPOSITIVO acceda al HOST"
printf '\n'
say "$cyan" "   Dispositivo -> localhost:8000 -> PC:8000 (API local)"
say "$cyan" "   Dispositivo -> localhost:8081 -> PC:8081 (Metro)"
printf '\n'

say "$yellow" "CONFIGURACION .ENV:"
say "$gray" "   Usa 'localhost' en todas las URLs:"
say "$white" "   AUTH_FUNCTION_URL=http://localhost:8000"
say "$white" "   USERS_FUNCTION_URL=http://localhost:8000"
say "$white" "   WIND_FUNCTION_URL=http://localhost:8000"
say "$white" "   WEATHER_FUNCTION_URL=http://localhost:8000"
say "$gray" "   (etc.)"
printf '\n'

say "$yellow" "IMPORTANTE:"
say "$gray" "   - Se pierde al desconectar USB"
say "$gray" "   - Volver a ejecutar este script si reconectas"
say "$gray" "   - Requiere USB (no funciona con WiFi)"
printf '\n'

say "$yellow" "COMANDOS UTILES:"
say "$cyan" "   # Ver reverse activo"
say "$gray" "   adb reverse --list"
printf '\n'
say "$cyan" "   # Eliminar todo reverse"
say "$gray" "   adb reverse --remove-all"
printf '\n'
say "$cyan" "   # Eliminar puerto especifico"
say "$gray" "   adb reverse --remove tcp:8000"
printf '\n'

say "$yellow" "AHORA EJECUTA LA APP:"
say "$cyan" "   cd frontend"
say "$cyan" "   npm run android"
printf '\n'
