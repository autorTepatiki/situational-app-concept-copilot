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

print_indented() {
    local prefix=$1 text=$2 line
    while IFS= read -r line; do
        say "$gray" "$prefix$line"
    done <<<"$text"
}

say "$cyan" "============================================================"
say "$white" "  Limpiar ADB REVERSE"
say "$cyan" "============================================================"
printf '\n'

if ! command -v adb >/dev/null 2>&1; then
    say "$red" "ERROR: ADB no encontrado"
    exit 1
fi

devices=$(adb devices 2>&1)
device_lines=$(printf '%s\n' "$devices" | awk '$NF == "device"')
if [[ -z $device_lines ]]; then
    say "$yellow" "ADVERTENCIA: No hay dispositivos conectados"
    say "$gray" "            No se puede limpiar reverse sin dispositivo"
    printf '\n'
    exit 1
fi

say "$green" "OK: Dispositivo conectado"
printf '\n'

say "$yellow" "1. REVERSE actual:"
current=$(adb reverse --list 2>&1)
current_trimmed=$(printf '%s' "$current" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')

if [[ -n $current_trimmed ]] && ! grep -qi "error" <<<"$current"; then
    printf '\n'
    print_indented "   " "$current"
    printf '\n'
else
    say "$gray" "   (Ningun reverse configurado)"
    printf '\n'
    say "$green" "No hay nada que limpiar."
    exit 0
fi

say "$yellow" "2. Eliminando todo ADB REVERSE..."
printf '\n'

if result=$(adb reverse --remove-all 2>&1); then
    say "$green" "   OK: Todos los reverse eliminados"
else
    say "$red" "   ERROR: $result"
fi

printf '\n'
say "$yellow" "3. Eliminando proxy global HTTP..."
printf '\n'

if proxy_result=$(adb shell settings delete global http_proxy 2>&1); then
    say "$green" "   OK: Proxy global eliminado"
else
    say "$red" "   ERROR: $proxy_result"
fi

printf '\n'
say "$yellow" "4. Verificacion:"
printf '\n'
say "$gray" "   ADB Reverse:"
after_clean=$(adb reverse --list 2>&1)
after_clean_trimmed=$(printf '%s' "$after_clean" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')

if [[ -n $after_clean_trimmed ]] && ! grep -qi "error" <<<"$after_clean"; then
    say "$yellow" "   ADVERTENCIA: Todavia hay reverse:"
    print_indented "      " "$after_clean"
else
    say "$green" "      OK: No hay reverse configurado"
fi

printf '\n'
say "$gray" "   Proxy Global:"
proxy_check=$(adb shell settings get global http_proxy 2>&1)
proxy_check_trimmed=$(printf '%s' "$proxy_check" | tr -d '\r' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')

if [[ $proxy_check_trimmed == "null" || -z $proxy_check_trimmed ]]; then
    say "$green" "      OK: Proxy desactivado"
else
    say "$yellow" "      ADVERTENCIA: Proxy = $proxy_check_trimmed"
fi

printf '\n'
say "$cyan" "============================================================"
say "$green" "  Limpieza Completada"
say "$cyan" "============================================================"
printf '\n'

say "$yellow" "PARA RECONFIGURAR:"
say "$cyan" "   ./scripts/setup-adb-reverse.sh"
printf '\n'

say "$yellow" "O manualmente:"
say "$cyan" "   adb reverse tcp:8000 tcp:8000"
say "$cyan" "   adb reverse tcp:8081 tcp:8081"
printf '\n'
