# Arquitectura

Si ves los chats del equipo pero falla `/diff`, averigua qué máquina intenta leer el repositorio.

## La ventana

Tauri carga React desde el puerto 5173 en desarrollo y desde recursos integrados en producción. Usa IPC para consultar el estado y reiniciar el motor. Git y los archivos usan HTTP mediante `apps/web/src/lib/localRuntime.ts`.

![Verde para procesos, naranja para peticiones locales y azul para el servidor.](../../../public/diagrams/es-desktop.png)

[SVG](../../../public/diagrams/es-desktop.svg) · [PNG](../../../public/diagrams/es-desktop.png)

## Ciclo del motor

El lanzador de escritorio en `apps/desktop/src-tauri/src/lib.rs` reutiliza el motor cuando ambas consultas a `/health` devuelven HTTP 200 y los nombres esperados. Comprueba 8083 y 8084 por separado.

- `8081` → `mateone-llm-bridge`
- `8082` → `mateone-agent-runtime`

El orden de búsqueda es `MATEONE_CLI_BIN`, el ejecutable junto a la aplicación, las compilaciones release y debug y finalmente `PATH`. Solo se detiene el proceso hijo propio. Si solo responde uno, comprueba los puertos ocupados.

## Los cuatro servicios

Un único `mateone daemon` inicia estos cuatro servicios en los puertos unificados **8081–8084** tanto en escritorio como en CLI y contenedores. Con `mateone start` también sirve la interfaz web en el puerto **5173** e inyecta los puertos activos en la página.

- 8081 llm-bridge detecta modelos y adapta protocolos.
- 8082 agent-runtime gestiona archivos, Git, CLI, datos locales, ejecución gestionada de proyectos (`project_runtime`), entornos integrados (`toolchains`) y entrega segura de medios y 3D (`media_routes`).
- 8083 relay gestiona el emparejamiento y la presencia.
- 8084 mcp-gateway enumera y ejecuta herramientas MCP.

```bash
curl -fsS http://127.0.0.1:8081/health
curl -fsS http://127.0.0.1:8082/health
curl -fsS http://127.0.0.1:8083/health
curl -fsS http://127.0.0.1:8084/health
```

Para Git, revisa también el puerto 8082 y los permisos de la carpeta.

## De la diferencia a la revisión

Los modos local e híbrido consultan primero Runtime. En local se muestra el error directamente. En híbrido algunas operaciones pueden reintentarse en el servidor, que necesita su propia copia del proyecto. Con `/review` los cambios sin preparar pueden enviarse al modelo en la nube.

![Java gestiona cuentas y chats. Su dirección de bucle local apunta al propio servidor.](../../../public/architecture.es.png)

[SVG](../../../public/architecture.es.svg) · [PNG](../../../public/architecture.es.png)

## Seguir el código

En Java sigue mateone-interfaces, mateone-application y mateone-domain. Consulta `apps/web/src/lib/localWorkspaceStore.ts` para el almacenamiento y `rust/crates/agent-runtime/src/server.rs` para las rutas. Para incluir el motor consulta [Crear instaladores](packaging.md).
