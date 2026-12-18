# Datos locales

Si faltan chats, revisa la cuenta, el servidor, el modo y la dirección de Runtime antes de borrar datos.

## Ubicar los datos

El modo local y la aplicación sin URL de servidor guardan localmente las operaciones compatibles. Comprueba las cantidades en Ajustes y consulta dbPath.

```bash
curl -fsS http://127.0.0.1:8082/v1/local-store/health
```

La ruta habitual es `~/.mateone/local-workspace.json`, y esa misma carpeta guarda la memoria local (`memory.db`) y las tareas programadas con su historial (`schedules.json`). `MATEONE_DATA_DIR` cambia el directorio. Algunos registros de respaldo pueden quedar solo en el navegador, así que conviene copiar toda la carpeta `~/.mateone` antes de actualizar.

## Antes de actualizar

Cierra la aplicación y detén cualquier motor externo. Copia el archivo a un lugar protegido. Puede contener mensajes y claves API. Evita subirlo a Git o adjuntarlo a incidencias. Guarda los proyectos por separado.

## Sincronizar

Fuera del modo local, la acción aparece si hay conexión al servidor y chats pendientes.

![Quedan dos de cinco chats. Confirma la cuenta y el servidor.](../../../public/screens/es-store.png)

Se envían títulos, rutas, modelos y mensajes de chats normales pendientes. Arena queda fuera. Las ediciones posteriores no se sincronizan automáticamente en ambos sentidos.

## Comprobar el resultado

El contador registra chats completos como unidad. Compara el primer y último mensaje en destino. Busca copias parciales antes de reintentar y conserva la copia de seguridad.
