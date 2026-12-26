# Agentes y horarios

Guarda instrucciones en un asistente y programa tareas periódicas.

## Crea un asistente

Escribe `/hire` y pide un revisor que detecte requisitos omitidos y enlaces rotos. Revisa su perfil y modelo en la barra lateral y prueba un párrafo.

Elige entre 16 iconos y ocho colores, una inicial o un emoji. Para quitar el modelo predeterminado, vacía el campo y guarda una versión nueva.

![Vista previa del icono y del color.](../../../public/screens/es-companion.webp)

![Borrador con /hire. Revisa el perfil guardado antes de programar la tarea.](../../../public/screens/es-hire.webp)

## Programa una tarea

Con `/task`, indica cuándo, qué fuente usar y qué entregar. Por ejemplo, resume los asuntos pendientes cada lunes. Comprueba el horario, la zona y los permisos en Automatizaciones.

En modo personal o local, el motor Rust en segundo plano ejecuta las tareas Cron de forma persistente (comandos shell y CLI locales instaladas, con hibernación automática tras cinco fallos seguidos), así que siguen ejecutándose aunque cierres la pestaña del navegador.

![Revisa la frecuencia, el motor y la carpeta.](../../../public/screens/es-schedule.webp)

## Prueba una ejecución

Ejecuta ahora y revisa el historial. Pausa la programación antes de modificar las instrucciones o la fuente.

Especifica archivo, comprobaciones y formato en la tarea. Por ejemplo, «Cita los pasos de README.md que no indican el directorio. Si no puedes leerlo, indica la ruta». Comprueba el resultado en el historial además de la hora de inicio.

**¿Por qué se detuvo la tarea local?** Mantén el equipo despierto y Runtime en marcha. Tras cinco fallos seguidos, comprueba si figura `hibernated`. Corrige el error y reactiva la tarea. Al volver a `active`, el contador se reinicia y se recalcula la próxima ejecución.

## Modelos de reserva

En el perfil elige el modelo predeterminado y hasta cinco alternativas en orden de preferencia. Comprueba los permisos y el destino de los datos.

[Prueba las instrucciones en el chat](chat.md) antes de programarlas. Si se requiere aprobación, usa un [flujo de trabajo](workflow.md).

## Arranque en un clic y horarios sin Cron en proyectos

Para iniciar un proyecto gestionado o ejecutarlo a diario no necesitas abrir la terminal ni escribir expresiones Cron.

- **Arranque en un clic:** abre **Proyectos** y selecciona un proyecto. La barra detecta automáticamente proyectos Node.js, Python, HTML estático o `.blend` con **Iniciar**, **Abrir web**, **Registros** y **Detener** (envía `SIGTERM` para cerrar limpiamente y retirar archivos de bloqueo).
- **Horarios sin Cron:** en la tarjeta **Ejecución automática** elige un preajuste (`Diario 08:30`, `Diario 09:00`, `Laborables 09:00`, `Cada hora`) con el comando sugerido (`node src/cli.mjs` / `npm start`). Una vez activo, puedes pulsar **Ejecutar ahora**, **Pausar** / **Reanudar** o **Ver todo**.
