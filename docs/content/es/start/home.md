# MateOne · Varios agentes, un solo espacio

Usa tus sesiones de Codex y Claude Code. Reparte la investigación y las pruebas, y comenta las líneas que requieren cambios.

[Primeros pasos](intro.md) [Conoce MateOne](product.md) [Modelos](../models/models.md)

## 01　Cómo se accede al proyecto

![01　Cómo se accede al proyecto](../../../public/diagrams/home-0.png)

**Panel** Los chats del equipo y los archivos locales siguen rutas distintas. [Arquitectura](../engineering/architecture.md)

**Java** Gestiona cuentas, chats y flujos. Puede usar servicios Rust del servidor. [Conexión](settings.md)

**Rust** Gestiona Git, archivos, CLI y MCP. Comprueba si Magpie reenvía datos a la nube. [Herramientas](../models/local.md)

## 02　Dos agentes investigan un fallo

![02　Dos agentes investigan un fallo](../../../public/diagrams/home-1.png)

**Asignar** Deshacer desaparece a los seis segundos. Comprueba permisos y carpetas antes de iniciar. [Equipo](../workspace/orca.md)

**Código** Localiza el código que cancela el temporizador anterior al borrar otra nota. [Chat](../workspace/chat.md)

**Prueba** Borra dos notas a los cero y seis segundos. Recupera la primera a los nueve. A la segunda le quedan siete segundos. [Ejemplo](product.md)

**Revisar** Comprueba ambos informes y repite la prueba sobre la versión corregida. [Revisión](../workspace/review.md)

## Novedades

- [Inicio personal sin Java](install.md) Ejecuta `mateone start --open` y abre el espacio de trabajo en unos 15 segundos.
- [Tareas Cron en segundo plano](../workspace/agents.md) También en modo local se ejecutan de forma persistente aunque cierres la pestaña.
- [Chats en paralelo y cola](../workspace/chat.md) Cambia de conversación sin cortar la respuesta y conserva el avance si detienes un turno.
- [Comentarios](../workspace/review.md#comentar-líneas-del-cambio) Selecciona líneas y revisa las notas antes de enviarlas.
