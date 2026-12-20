# Varios agentes, un solo espacio.

MateOne es un espacio de trabajo de IA de código abierto. Compara propuestas de dos modelos, pide a un agente que revise el código y deja la decisión de publicar en manos del equipo.

[Primeros pasos](intro.md) [Conectar modelos](../models/models.md) [Elegir herramienta](compare.md)

## Borras dos notas. ¿Cuántas puedes recuperar?

“Tienes diez segundos para deshacer”. Borras Informe al inicio y Presupuesto a los 6 segundos. A los 9 pulsas Deshacer. Alterna entre estas respuestas de ejemplo.

- **Solo la última** El aviso nuevo sustituye al anterior.

  Recuperas Presupuesto. El botón de Informe desapareció a los 6 segundos, cuatro antes de tiempo.

- **Un reloj por nota** Cada aviso lleva el nombre de la nota y su propio botón.

  Recuperas Presupuesto a los 9 segundos. Todavía tienes un segundo para recuperar Informe.

Con la segunda opción ya tienes una prueba concreta. Al borrar otra nota, el primer botón y su plazo deben mantenerse.

**Invierte la prueba.** Recupera Informe a los 9 s. Presupuesto debe caducar a los 16 s. Si ambos botones desaparecen, los temporizadores siguen vinculados.

## Una pregunta, dos respuestas

Elige dos modelos y pregunta qué se ve a los 6, 9 y 10 segundos. Cada solicitud puede facturarse por separado.

![Selecciona los modelos que quieres comparar.](../../../public/screens/es-arena.webp)

Si A acierta con los tiempos pero B pregunta qué pasa al recargar, copia la pregunta de B antes de aceptar A. Solo se conserva la respuesta elegida en el chat. [Comparar modelos](../workspace/arena.md)

## Verifica el código

Abre el proyecto en el escritorio. Pide al agente que localice el temporizador y proponga una prueba antes de editar. Revisa los cambios con `/diff`. `/review` envía los cambios sin preparar de inmediato. Comprueba qué puedes compartir con el proveedor.

![Comprueba las diferencias de Git.](../../../public/screens/es-diff.webp)

[Herramientas locales](../models/local.md) · [Revisar código](../workspace/review.md)

Para separar la investigación de las pruebas, [reparte las tareas entre agentes](../workspace/orca.md).

## Decide con tu equipo

Con el servidor del equipo, revisa los textos y las pruebas de regresión en paralelo. Reúne los resultados en un paso de aprobación. Lo que ocurra después depende del siguiente paso configurado.

![Paso de aprobación en el flujo.](../../../public/screens/es-approval.webp)

[Programar tareas](../workspace/agents.md) · [Configurar aprobaciones](../workspace/workflow.md)

## Elige cómo empezar

[Prueba un modelo del equipo](intro.md), [conecta tu clave API](../models/provider.md) o [abre la aplicación de escritorio](desktop.md). Aunque [guardes los chats localmente](../engineering/storage.md), los modelos en la nube reciben las solicitudes.
