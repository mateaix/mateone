# MateOne · Varios agentes, un solo espacio

Empieza con un modelo. Compara dos respuestas en Arena y usa una CLI local para investigar el fallo y revisar los cambios línea por línea.

[Primeros pasos](intro.md) [Conoce MateOne](product.md) [Modelos](../models/models.md)

## 01　Cómo se accede al proyecto

![01　Cómo se accede al proyecto](../../../public/diagrams/home-0.webp)

**Panel** Los chats del equipo y los archivos locales siguen rutas distintas. [Arquitectura](../engineering/architecture.md)

**Java** Gestiona cuentas, chats y flujos. Puede usar servicios Rust del servidor. [Conexión](settings.md)

**Rust** Gestiona Git, archivos, CLI y MCP. Comprueba si Magpie reenvía datos a la nube. [Herramientas](../models/local.md)

## 02　Dos agentes investigan un fallo

![02　Dos agentes investigan un fallo](../../../public/diagrams/home-1.webp)

**Asignar** Deshacer desaparece a los seis segundos. Comprueba permisos y carpetas antes de iniciar. [Equipo](../workspace/orca.md)

**Código** Localiza el código que cancela el temporizador anterior al borrar otra nota. [Chat](../workspace/chat.md)

**Prueba** Borra dos notas a los cero y seis segundos. Recupera la primera a los nueve. A la segunda le quedan siete segundos. [Ejemplo](product.md)

**Revisar** Comprueba ambos informes y repite la prueba sobre la versión corregida. [Revisión](../workspace/review.md)

## Novedades

- [Inicio local](install.md) Modo local sin Java ni telemetría con 30 CLI locales (16 ACP).
- [Tareas Cron en segundo plano](../workspace/agents.md) También en modo local se ejecutan de forma persistente aunque cierres la pestaña.
- [Chats en paralelo, multimodal y Arena PK](../workspace/chat.md) Traducción de imágenes en 4 protocolos, modo ciego, Diff, clasificación W-L-T y descarga `.md`.
- [Comentarios](../workspace/review.md#comentar-líneas-del-cambio) Selecciona líneas y revisa las notas antes de enviarlas.
