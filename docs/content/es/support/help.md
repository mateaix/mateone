# Solución de problemas

Identifica si el fallo afecta a la página, al modelo o al acceso a archivos.

## La página no abre

Con `make start`, abre la URL de la terminal (puerto `5173` por defecto). Si el puerto está ocupado, comprueba si ya se ejecuta el motor de escritorio o Compose antes de [reiniciar](../start/install.md).

Comprueba el puerto 3000 con `docker compose ps`. Si falla el acceso a la cuenta, revisa `docker compose logs --tail=60 mateone-java`.

## No aparecen modelos

Revisa el modo, el proveedor, la visibilidad y la cuota. Prueba los modelos locales en su aplicación y luego [verifica la conexión](../models/models.md).

## Faltan archivos locales

Comprueba el puente y el motor en sus puertos predeterminados.

```bash
curl http://127.0.0.1:8081/health
curl http://127.0.0.1:8082/health
```

Si no responde el puerto 8082, [inicia el motor](../start/install.md#conecta-un-proyecto-local). Si ambos responden, revisa la carpeta y los permisos de lectura.

El puerto 8081 corresponde al puente de modelos y el 8082 a archivos y Git. Si ambos responden y no ves diferencias, comprueba si ya preparaste todos los cambios.

![Revisa Bridge y Runtime en la configuración avanzada.](../../../public/screens/es-ports.png)

## Comunica un problema

Incluye el sistema, modo, pasos y resultado esperado. Oculta claves, correos, rutas privadas y código en las capturas y registros.
