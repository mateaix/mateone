# Solución de problemas

Identifica si el fallo afecta a la página, al modelo o al acceso a archivos.

## La página no abre

Con `make start`, abre la URL de la terminal (puerto `5173` por defecto). Si el puerto está ocupado, comprueba si ya se ejecuta el motor de escritorio o Compose antes de [reiniciar](../start/install.md).

Comprueba el puerto 3000 con `docker compose ps`. Si falla el acceso a la cuenta, revisa `docker compose logs --tail=60 mateone-java`.

Para el despliegue completo con Compose, ejecuta esto en la raíz. Comprueba los registros web si falla la página y los de Java si falla el acceso.

```bash
docker compose ps
docker compose logs --tail=60 mateone-web
docker compose logs --tail=60 mateone-java
```

## No aparecen modelos

Revisa el modo, el proveedor, la visibilidad y la cuota. Prueba los modelos locales en su aplicación y luego [verifica la conexión](../models/models.md).

- `401` / `403` — Identifica el servicio que rechazó la petición. Revisa la sesión o los permisos del proveedor.
- `404` — Comprueba el ID y busca segmentos duplicados en la URL.
- `429` — Revisa la cuota y los límites de frecuencia. Espera antes de probar con un solo mensaje corto.
- **El modelo local no lee imágenes** — Confirma que el modelo admita visión (p. ej., `gemma4`) en lugar de solo texto (como `deepseek-r1`), o cambia a una ruta en la nube o CLI compatible.
- **La CLI muestra `[CLI_LOGIN_REQUIRED]` o no aparece** — Ejecuta el comando de inicio de sesión indicado o cambia a **Puente local**; si funciona en terminal, verifica que no sea un shim roto y escribe su ruta completa.

## Faltan archivos locales

Comprueba el puente y el motor en sus puertos predeterminados.

```bash
curl http://127.0.0.1:8081/health
curl http://127.0.0.1:8082/health
```

Si no responde el puerto 8082, [inicia el motor](../start/install.md#conecta-un-proyecto-local). Si ambos responden, revisa la carpeta y los permisos de lectura.

El puerto 8081 corresponde al puente de modelos y el 8082 a archivos y Git. Si ambos responden y no ves diferencias, comprueba si ya preparaste todos los cambios.

![Revisa Bridge y Runtime en la configuración avanzada.](../../../public/screens/es-ports.webp)

**¿Una lista vacía significa que no hay procesos?** Si el monitor muestra `Failed to fetch`, no pudo leer los procesos. Comprueba el puerto configurado de Runtime y actualiza la lista antes de repetir el trabajo.

![Monitor sin conexión a Runtime. Los contadores no confirman el estado.](../../../public/screens/es-diagnostics.webp)

Si `/files` funciona pero `/review` no encuentra cambios, [comprueba el área de preparación](../workspace/review.md).

## Comunica un problema

Incluye el sistema, modo, pasos y resultado esperado. Oculta claves, correos, rutas privadas y código en las capturas y registros.

```text
Sistema y versión / modo de conexión / versión de la aplicación
Pasos con datos de ejemplo
Resultado esperado / real / hora y zona horaria
Error sin datos privados / puerto del servicio
```
