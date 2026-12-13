# Elegir herramienta

Deshacer debería durar diez segundos. El botón desaparece a los seis. Comparamos los flujos documentados según lo que necesitas comprobar. El equipo Orca de MateOne funciona sin instalar la aplicación independiente Orca.

- [Comparar respuestas](#comparar-respuestas)
- [Comparar cambios](#comparar-cambios)
- [Corregir un detalle](#corregir-un-detalle)
- [Entregar resultados](#entregar-resultados)

## Comparar respuestas

[Open WebUI](https://docs.openwebui.com/features/chat-conversations/chat-features/multi-model-chats/) permite continuar con una respuesta o combinar varias. En [Arena](../workspace/arena.md), pregunta a ambos modelos dónde recuperar Informe a los nueve segundos si lo borraste al inicio y eliminaste Presupuesto a los seis.

![Elige dos modelos.](../../../public/screens/es-arena.png)

Si discrepan sobre los botones, inicia el debate. Cada parte lee la otra propuesta y un juez resume las diferencias. Puede ser el modelo izquierdo. Estas llamadas adicionales pueden tener coste.

## Comparar cambios

[Orca](https://orca.dev/docs/recipes/parallel-agents) propone probar la misma tarea en tres árboles de trabajo y elegir una rama por sus cambios. En [MateOne](../workspace/orca.md), asigna un árbol por miembro antes de editar en paralelo. Envía el mismo encargo o reparte el análisis del temporizador y las pruebas. Comprueba que el resumen incluye todos los informes.

![Elige una plantilla de equipo.](../../../public/screens/es-orca.png)

## Corregir un detalle

[Aider](https://aider.chat/docs/git.html) crea commits por defecto y permite deshacer con `/undo`. En MateOne, consulta [`/diff`](../workspace/review.md). El Diff del equipo solo muestra cambios sin preparar. La integración crea un commit con los cambios pendientes, lo incorpora a la rama activa del repositorio original y solicita limpiar el árbol.

## Entregar resultados

Recupera Informe a los nueve segundos y verifica que Presupuesto siga disponible hasta los dieciséis. Anota la rama y el resultado. Deja pendiente la decisión sobre recargar. Para repetir la comprobación usa un [flujo con aprobación](../workspace/workflow.md).
