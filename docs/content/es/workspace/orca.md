# Equipos de agentes

Usa [Arena](arena.md) para comparar dos respuestas. Elige Equipos de agentes para repartir la investigación y las pruebas.

## Elige los roles

![Abre Más para ver Equipos de Agentes y Flujos DAG.](../../../public/screens/es-more.webp)

Abre Equipos de agentes desde Más. Elige una plantilla o crea un equipo. Revisa la instalación y la sesión de cada motor.

![Puedes empezar con una plantilla de equipo.](../../../public/screens/es-orca.webp)

## Reparte el trabajo

Pide a un miembro que localice el temporizador y a otro que describa los botones visibles a los 0, 6, 9 y 10 segundos. Planificar y ejecutar inicia la ejecución de inmediato. Revisa primero el plan en el chat si lo necesitas. Difundir envía la misma instrucción a todos.

## Comprueba los informes

El resumen puede incluir solo parte de los informes. Revisa la cronología, repite la tarea pendiente y usa Sintetizar. Solicita aprobación para decidir qué debe pasar al recargar.

## Antes de integrar

Crea árboles de trabajo separados antes de editar en paralelo. El equipo usa una ruta predefinida que puede diferir del chat. Comprueba la ruta, la rama, los cambios, los commits y las pruebas. Merge solicita la integración real y la limpieza del árbol de trabajo. [Aprobaciones](workflow.md)

Se crea un commit con los cambios pendientes, incluidos los archivos nuevos no ignorados, y se integra en la rama activa del repositorio original. [Elegir herramienta](../start/compare.md)

Ejecuta esto en el directorio del agente y luego en el destino. Detente si la rama no coincide o hay archivos inesperados. La fusión puede incluir archivos nuevos mediante `git add -A`.

```bash
git rev-parse --show-toplevel
git branch --show-current
git status --short --untracked-files=all
```
