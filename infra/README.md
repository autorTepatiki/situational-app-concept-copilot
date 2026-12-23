# Infraestructura FireAware

`template.yaml` define cuatro Lambda Function URLs públicas con autenticación JWT en la aplicación,
un layer Python 3.12 compartido, cuatro tablas DynamoDB con cifrado, bucket S3 privado/versionado,
CloudFront con OAC y TLS mínimo 1.2, ingesta FIRMS EventBridge y alarmas CloudWatch/SNS. Las Function
URLs necesitan `AuthType: NONE` para esta POC; no significa que las rutas autenticadas omitan JWT.

## Secretos antes del primer despliegue

En `sa-east-1`, un operador debe crear manualmente estos parámetros `SecureString` en SSM:

* `/fireaware/firms-map-key`
* `/fireaware/jwt-secret` (mínimo 32 bytes aleatorios)
* `/fireaware/openweather-api-key`

No usar valores literales del template, repositorio, argumentos CLI, variables del bundle móvil ni
logs. El script de despliegue consulta solo metadatos de existencia/tipo; no crea ni muestra secretos.
El administrador inicial se crea aparte con `backend/auth/seed_users.py --admin-only --region
sa-east-1 --profile PERFIL --account CUENTA`; el password se solicita de forma oculta y exige 12 bytes.
Guarde credenciales AWS únicamente en el proveedor de credenciales local de AWS CLI.

## Despliegue/operación

Desde Bash/WSL, con AWS CLI y SAM CLI configurados:

```bash
bash ./scripts/deploy.sh --profile PERFIL --account 123456789012
```

El stack puede tardar varios minutos; CloudFront tarda más. Confirme manualmente el correo de SNS,
revise las salidas HTTPS antes de usarlas en la App y ejecute smoke tests autorizados. No se ha hecho
deploy, no se han consultado credenciales, y disponibilidad/permisos/costos en la cuenta AWS quedan
sin verificar. Para retirar el stack primero vacíe el bucket (incluidas versiones) con un procedimiento
revisado: CloudFormation no elimina automáticamente versiones retenidas.

`RegionCode` por defecto es `ARG`, bbox y colecciones FIRMS están en `backend/ingest/regions.json`.
Se puede usar `--region-code` o `--bbox-override west,south,east,north` (números separados por coma)
al desplegar; una región nueva debe existir previamente en `regions.json` con sus fuentes. Los
intervalos permitidos son 10, 15, 20, 30 y 60 minutos. `AlarmEmail` es opcional; sin él las alarmas
siguen publicando al tópico, pero no existe suscriptor.
