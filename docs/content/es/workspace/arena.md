# Compara respuestas

Envía una pregunta a dos modelos. Cada lado realiza una petición y puede generar un cargo.

## Prepara los dos lados

**Debajo del mensaje** → **Arena** → A / B

Activa Arena bajo el cuadro de texto. Usa los preajustes rápidos (`Local vs Nube`, `Modelo vs CLI`, `CLI vs CLI`) o pulsa `⇄ VS` para intercambiar A y B. Empieza con una tarea de texto para evitar ediciones simultáneas.

![Arena · Selecciona ambos modelos antes de enviar](../../../public/screens/es-arena.webp)

## Evalúa el resultado

Usa el [ejemplo de las notas](../start/intro.md#envía-tu-primer-mensaje). ¿Qué nota se recupera? ¿Los tiempos son independientes? ¿Qué ocurre al recargar?

```text
Compara dos diseños para deshacer borrados a los 0 y 6 s.
Recupera la segunda nota a los 9 s. Enumera los botones disponibles a los 9, 10 y 16 s.
Señala los supuestos sobre la recarga de la página.
```

## Continúa la conversación

Adopta la respuesta más clara y pide una tabla de estados. Si falla un lado, comprueba sus permisos y cuota antes de repetir.

Copia los detalles útiles del otro lado antes de adoptar una respuesta. Revisa en la barra de resumen la velocidad, similitud, tokens y coste; pulsa `Alt+B` para el **Modo ciego** (oculta nombres y proveedores incluso en críticas y juez) y `Alt+D` para **Diff View** (`Solo diferencias` + bloques plegables). Registra un **Empate** o adopta al ganador para actualizar la clasificación **W-L-T**, y copia o descarga el informe `.md`. El panel se cierra y solo se guarda la respuesta elegida. Si falla una petición, puedes reintentar ese lado.

## Si las respuestas discrepan

Con ambas respuestas listas, pulsa Iniciar debate de consenso. Cada lado lee la propuesta del otro y un juez resume las diferencias. Estas consultas pueden tener un coste adicional. Confirma qué debe ocurrir al recargar antes de aceptar. Para repartir tareas usa [Equipos de agentes](orca.md).
