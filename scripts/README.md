# Scripts de operación

`deploy.sh` requiere AWS CLI y SAM CLI, perfil y número de cuenta explícitos, y fija `sa-east-1`.
Antes del despliegue confirma que existan los tres parámetros SSM `SecureString` requeridos.
No imprime sus valores ni crea parámetros/secrets. Es un script operativo; aquí no se ejecutó ni se
verificó ningún recurso de AWS.

```bash
bash ./scripts/deploy.sh --profile mi-perfil --account 123456789012
```

Para correo de alarmas, agregue `--alarm-email`; la suscripción de SNS se confirma manualmente por
correo. Requisitos previos, rotación y eliminación se documentan en `../infra/README.md`.

## Desarrollo local en Windows

Desde PowerShell, el único comando para iniciar el backend es:

```powershell
cd backend
.\run.ps1
```

El lanzador comprueba Java 17+ y Python, descarga DynamoDB Local desde AWS en la primera ejecución,
verifica el SHA-256 publicado por AWS, lo ejecuta en `127.0.0.1:8001`, crea las tablas que falten y
arranca la API en el puerto `8000`. DynamoDB y la API son procesos distintos, pero ambos los inicia
este script; no se requiere instalar ni arrancar Docker o DynamoDB por separado. Los binarios y datos
persistentes se guardan bajo `%LOCALAPPDATA%\FireAware`; `Ctrl+C` detiene los procesos iniciados por
el lanzador, pero conserva la base local.

La primera vez solicita por consola la contraseña del usuario local `admin`, dos veces y sin
mostrarla. En ejecuciones siguientes conserva la cuenta existente sin cambiarla. El usuario y su
hash solo se guardan en DynamoDB Local; el inicializador no crea usuarios en AWS.

Por defecto, el API se enlaza a todas las interfaces y muestra una advertencia. Para usar USB/ADB
sin exponerlo a la LAN, inicie con `.\run.ps1 -BindAddress 127.0.0.1` y configure
`adb reverse tcp:8000 tcp:8000`; DynamoDB siempre queda limitado a loopback y nunca se publica al
teléfono. Para probar por Wi-Fi, use `0.0.0.0` solo en una LAN privada de confianza, permita TCP
`8000` en el firewall privado y apunte las cuatro URL API de la app a la IP LAN de la PC.

La consulta de viento meteorológico es opcional: puede configurar `OPENWEATHER_API_KEY` en el entorno
antes de iniciar el script. Sin esa clave, la API local sigue funcionando, pero devuelve la capa
meteorológica vacía. La carga FIRMS y los mapas siguen dependiendo de los servicios externos
configurados por la aplicación.

## Desarrollo local en Linux

Desde Bash, inicie el backend con `./run.sh` dentro de `backend`. El lanzador ofrece las mismas
opciones que `run.ps1` mediante flags, por ejemplo `./run.sh --bind-address 127.0.0.1 --port 8000`.
Requiere Python 3 con las dependencias del backend y Java 17 o posterior. Descarga DynamoDB Local
desde AWS en la primera ejecución, comprueba el SHA-256 publicado por AWS y guarda los binarios y
datos bajo `$XDG_DATA_HOME/FireAware` o, si no está definido, `~/.local/share/FireAware`.
`Ctrl+C` detiene el DynamoDB Local iniciado por el script y conserva su base local.

Si DynamoDB Local ya se está ejecutando, inicialice las tablas y cree el administrador local con
`./initialize-local.sh` desde `backend`; puede cambiar el endpoint con
`--dynamodb-endpoint http://127.0.0.1:8001`. Para esta modalidad, el endpoint debe ser HTTP de
loopback. El inicializador no crea usuarios en AWS.

## ADB reverse

Con ADB en el `PATH` y un dispositivo conectado por USB con depuración autorizada, configure el
acceso del dispositivo al backend local y a Metro desde la raíz del repositorio con
`./scripts/setup-adb-reverse.sh`. El script configura `tcp:8000` y `tcp:8081` y muestra la lista
resultante. Para quitar los mapeos y borrar el proxy HTTP global del dispositivo, ejecute
`./scripts/limpiar-adb-reverse.sh`; este limpiador requiere un dispositivo conectado y elimina todos
los mapeos reverse, no solo esos dos puertos.
