# Chat y contexto

Adjunta solo los archivos, cambios o recuerdos necesarios para responder a tu pregunta.

## Adjunta un archivo

Elige el proyecto con el botón de carpeta (abre el selector rápido con directorios adicionales Extra Dirs, árboles de trabajo Git, proyectos recientes y explorador completo) y busca el archivo con `@`. Revisa su etiqueta y excluye claves y archivos de entorno. También puedes pegar o arrastrar imágenes con anotaciones en el visor (lápiz, rectángulo, flecha), contraer textos largos, usar dictado por voz y recorrer el historial con `↑`/`↓`.

## Usa comandos

Escribe `/` y lee la descripción antes de elegir. Algunos comandos se ejecutan al instante y otros preparan un borrador.

![Menú de comandos · Comprueba el tipo de acción](../../../public/screens/es-palette.webp)

- `/files` abre el explorador y `/diff` muestra cambios de Git.
- `/plan` prepara un plan y `/test` ayuda a definir pruebas.
- `/new` abre otra conversación.

Si hay archivos con el mismo nombre, revisa la ruta. Con `/clear` borras el borrador y los adjuntos. Con `/new` inicias otro hilo. Antes de usar `/review`, consulta [qué se envía](review.md).

**¿Cómo reviso cambios sin enviarlos?** Escribe `/diff` y selecciona la fila del mismo nombre. También puede aparecer `/review`, que envía los cambios inmediatamente.

![Compara las dos coincidencias antes de elegir.](../../../public/screens/es-inspect.webp)

## Pide pruebas

Prueba con «Usa solo los dos archivos adjuntos. ¿Qué función genera el error de inicio de sesión? Indica qué información falta».

## Pide a un compañero que revise los cambios

Escribe `@`, elige un compañero y comprueba el motor que usará. Si eliges dos, cada uno responderá por separado. Para repartir archivos, usa [Equipos de agentes](orca.md). Revisa la ruta antes de autorizar un comando.

Puedes cambiar a otro chat mientras responde un turno: la tarea termina en segundo plano y marca un punto sin leer en la barra lateral. Si envías otro mensaje durante la respuesta quedará en cola, y si detienes el turno se conserva el texto generado hasta ese momento. Los enlaces `path:line` saltan al inspector (o abren el explorador/editor en escritorio); también dispone de vista completa para SVG y Mermaid, barra fijada Plan/Todo, tarjetas interactivas de aclaración, exportación a Markdown o PNG 2×, búsqueda `⌘F`, guía de atajos `⌘/` y mapa de actividad de 12 semanas en Monitor.

## Reintentar tras un error

Comprueba `/diff` y el terminal. Reintentar reenvía el mensaje anterior y conserva los cambios previos. Puedes elegir otro modelo disponible. Si solo falló la prueba, pide que se repita únicamente esa prueba.
