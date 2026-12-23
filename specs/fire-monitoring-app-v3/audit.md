# V3 - Auditoria de calidad y estado de la POC

Fecha: 2026-12-21

Este documento actualiza el estado de la POC para la auditoria. No cambia los requisitos ni las decisiones de v2: `fire-monitoring-app-v2/requirements.md`, `design.md` y `docs/api/openapi.yaml` siguen siendo la fuente de verdad. La v1 y los informes `audit-backend.md` / `audit-frontend.md` de v2 son historicos y no deben usarse como evidencia del estado actual sin revalidacion.

## Alcance y procedencia

- Revision del codigo y las pruebas en la revision base `ea0dd03` y en los cambios de esta auditoria.
- El propietario confirma que los flujos de la POC fueron probados y funcionan en un Samsung Galaxy A54. Se registran como verificacion informada por el operador; no se adjuntaron logs o resultados de medicion.
- No se desplego ni se modifico ningun recurso AWS.
- No se leyeron ni se incorporaron valores de `.env`. Los archivos locales `.env` comprobados estan ignorados por Git y no versionados.

## Estado actualizado

| Area | Estado v3 | Evidencia / limite |
|---|---|---|
| Backend: pruebas automaticas | Completo | `python -m pytest backend/tests -q`: 608 pruebas pasan en 434.59 s. |
| Frontend: pruebas automaticas | Completo | `npx jest --runInBand`: 531 pruebas en 41 suites pasan. |
| Frontend: tipos | Completo | `npx tsc --noEmit`: sin errores. |
| Frontend: lint | Completo con observaciones | `npm run lint`: sin errores; quedan 21 advertencias de estilo, nombres y `void`. |
| Android | Completo para build local debug | `assembleDebug -PreactNativeArchitectures=arm64-v8a` compila. No sustituye la verificacion de un APK release firmado. |
| Infraestructura | Validacion estatica completa | `sam validate --lint --template-file infra/template.yaml` valida. No prueba permisos, despliegue ni servicios reales de AWS. |
| Pruebas en A54 | Completo segun el operador | Se consideran hechas las tareas de dispositivo/local T-2.7, T-4.6, T-7.1, T-8.1 y T-8.3, segun la confirmacion del propietario; los registros no estan en el repositorio. |
| Pruebas contra AWS | Pendiente | No se ejecutaron despliegues ni pruebas contra un stack AWS. |

### Tareas manuales que siguen abiertas antes de AWS

- T-3.5: medir el GeoJSON FIRMS de temporada alta y decidir si supera el umbral de particion por celdas.
- T-6.3 / T-6.4: verificar la cuenta, los servicios de `sa-east-1`, TLS de CloudFront, parametros SSM y el despliegue controlado.
- T-6.5 / T-6.6: crear el administrador y preparar/validar la configuracion y el APK release.
- T-6.7: rotar las claves locales y verificar que ningun secreto se incorpore al repositorio o al APK. Requiere operar en los proveedores de las claves; no se puede cerrar mediante un cambio de codigo ni se intento aqui.
- T-7.2: medir p95 de login y envio de reportes en el stack desplegado.
- T-8.2: ejecutar la prueba punta a punta que depende de AWS, incluyendo cola y 401.

**Decision de salida:** no desplegar todavia. Las verificaciones locales de codigo estan cerradas, pero los puntos que requieren AWS y la rotacion de credenciales siguen pendientes. Un `sam validate` exitoso no certifica el despliegue ni su comportamiento.

## Cambios de auditoria

- ESLint reconoce el entorno Jest; se eliminaron los errores de lint por globales y simbolos/importaciones sin uso.
- Los tests TypeScript usan `globalThis.fetch`, tipado valido para el proyecto y callbacks de promesa con tipo explicito.
- `LayerControl` mantiene una referencia al callback actual durante la carga asincrona del estado guardado, evitando una clausura obsoleta sin volver a ejecutar la carga en cada render. Se completaron las dependencias del efecto de colapso.
- Se agrego una prueba de regresion para el callback actualizado y se corrigio el ciclo de vida de renderers/timers en las pruebas de cola y capas.
- Los iconos de tabs se movieron a nivel de modulo para evitar redefinir componentes en cada render.
- Los tests de autenticacion usan una clave de prueba de al menos 32 bytes, eliminando advertencias de PyJWT por claves HMAC debiles.
- Se retiro un microbenchmark Hypothesis de 10 ms para generar un codigo de confirmacion: no verificaba un criterio de v2 y fallaba de forma intermitente por carga y planificacion del sistema. El formato y la unicidad siguen cubiertos por pruebas funcionales.
- Se congelo el reloj en el test de propiedad del rate limiter que exige agotar exactamente 100 tokens, para aislar la propiedad del refill temporal que el test no pretendia medir.

## Revision de arquitectura para el alcance POC

No recomiendo una reescritura arquitectonica para esta POC. La app offline-first con SQLite, la cola local idempotente, las Lambdas separadas, DynamoDB y S3/CloudFront son coherentes con el alcance de un piloto de una region y uso intermitente en campo. Cambiar ahora a una app/backend distintos, o introducir API Gateway/Cognito, agregaria migracion y operacion sin resolver un requisito actual.

Recomendaciones evolutivas, no bloqueantes para este commit:

1. Agregar un gate CI/pre-despliegue obligatorio que ejecute pytest, Jest, TypeScript, ESLint, build Android y validacion SAM antes de permitir `scripts/deploy.sh`. El script de despliegue actual valida cuenta, region y parametros SSM y construye SAM, pero no ejecuta esas verificaciones de calidad.
2. Mantener OpenAPI como contrato y generar al menos los tipos TypeScript desde el esquema para reducir divergencias entre cliente y backend.
3. Medir el GeoJSON real antes de particionarlo; usar celdas solo si el volumen supera el umbral de D-5.
4. Considerar API Gateway, dominio propio y controles WAF centralizados solo si la POC pasa a produccion o necesita politicas de trafico centralizadas. Revisar tambien el proveedor y los terminos de teselas antes de una publicacion amplia.
