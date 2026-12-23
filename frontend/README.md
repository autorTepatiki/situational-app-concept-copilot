# FireAware Android

Cliente React Native para la POC FireAware. La aplicacion presenta focos FIRMS, reportes de viento, regiones de incidente, almacenamiento offline y sincronizacion de reportes. La POC se valida para Android.

## Preparacion

Requiere Node.js compatible con el proyecto, Android SDK, JDK soportado por Gradle y un emulador o dispositivo Android. Instala dependencias y crea la configuración local:

```powershell
npm ci
Copy-Item .env.example .env
```

En desarrollo Android, el servidor local de la API usa el puerto `8000`. Sin URL explícitas en `.env`, la app usa `http://localhost:8000`; configura `adb reverse tcp:8000 tcp:8000` para que ese host llegue a la computadora, tanto en el emulador como en un teléfono conectado por USB. Las cuatro variables `AUTH_FUNCTION_URL`, `USERS_FUNCTION_URL`, `WIND_FUNCTION_URL` y `WEATHER_FUNCTION_URL` se pueden dejar vacías para este modo. Metro usa el puerto `8081` (`npm start`); en un teléfono USB agrega `adb reverse tcp:8081 tcp:8081` si React Native no lo configuró automáticamente.

Para conectar un teléfono por Wi-Fi, configura las cuatro URL con la IP LAN de la computadora, por ejemplo `http://192.168.1.20:8000`, y arranca el backend con `--host 0.0.0.0`. Permite el puerto `8000` solo en el perfil de red privada del firewall. No expongas el servidor local a redes públicas. DynamoDB Local usa `8001` solo entre el backend y la base de datos; no se configura en la app.

Para usar un backend desplegado, reemplaza esas variables por las URL HTTPS de las Function URLs del stack y `FIRMS_CLOUDFRONT_URL` por la salida CloudFront. `MAP_STYLE_URL` puede apuntar al estilo permitido para la POC. Las URL se incorporan al bundle; cambia `.env` antes de iniciar Metro/reconstruir el APK. No guardes valores privados ni URL reales en el repositorio.

## Desarrollo

Desde esta carpeta inicia Metro y, en otra terminal, ejecuta la aplicacion:

```powershell
npm start
npm run android
```

La primera ejecucion requiere compilar los modulos nativos de MapLibre, SQLite, sensores y ubicacion. Los permisos de GPS se solicitan despues de iniciar sesion. El seguimiento en segundo plano es opcional, viene desactivado y muestra una notificacion persistente cuando se activa.

## Comprobaciones

```powershell
npx tsc --noEmit
npx jest --runInBand
npm run lint
```

La compilacion Android de depuracion se ejecuta desde `android` con `.\gradlew.bat :app:assembleDebug`. La construccion release requiere URLs HTTPS validas y firma externa mediante `FIREAWARE_RELEASE_STORE_FILE`, `FIREAWARE_RELEASE_STORE_PASSWORD`, `FIREAWARE_RELEASE_KEY_ALIAS` y `FIREAWARE_RELEASE_KEY_PASSWORD`; no se usa el keystore de depuracion.

Las zonas offline se limitan a 3000 teselas y 50 MB por descarga. El comportamiento de sensores, seguimiento con pantalla apagada, modo avion, rendimiento en un Samsung A54 y funciones desplegadas requiere validacion manual en dispositivo y/o en AWS; este repositorio no realiza despliegues.
