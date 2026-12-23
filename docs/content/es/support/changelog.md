# Registro de cambios

Consulta las novedades y notas de actualización de cada versión oficial de MateOne. Para el historial completo e instaladores, visita [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases) o el archivo [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md) del repositorio.

## v0.2.0 — 2026-12-22

- **30 CLI locales y puente multimodal de 4 protocolos**: Se amplió la detección a 30 CLI de programación (16 con pools ACP), filtrado de shims dañados, enrutamiento nativo de instrucciones del sistema y pruebas rápidas en lote. Rust `llm-bridge` convierte imágenes entre OpenAI Chat, OpenAI Responses, Anthropic y Gemini.
- **Revisión de código, Diff y mejoras de chat**: Nuevos modos Split y Unified en Git Diff con filtro de archivos y paleta semántica claro/oscuro, bloques de código plegables con envío directo a terminal, resúmenes planos de herramientas, vista previa antes de revertir, LaTeX multilínea, anillo real de contexto y atribución de modelo por mensaje.
- **Arena profesional**: Presets rápidos de enfrentamiento, intercambio A/B, modo ciego de extremo a extremo, vista Line-Diff filtrada, métricas resumidas, registro de empates con tabla W-L-T y exportación en Markdown.
- **8 plataformas IM y automatización visual**: Iconos oficiales para Feishu/Lark, DingTalk, WeCom, WeChat (iLink), Slack, Telegram, Discord e iMessage (local en macOS), además de un constructor visual Cron, modo script y línea temporal global de ejecuciones.
- **Actualizador de escritorio firmado**: Integración de Tauri v2 con verificación Ed25519, manifiestos duales (GitHub principal y espejo Gitee) y panel **Ajustes → Actualizaciones de escritorio** en los cinco idiomas.
- **Plano de control empresarial reforzado**: Renovación automática de `refreshToken` ante `401`, RBAC multi-tenant, persistencia Flyway V6/V7, flujo SSE autenticado en tiempo real, envío de tarjetas de aprobación por IM y ejecución remota asíncrona por SSH o sandbox en la nube.

## v0.1.0 — 2026-12-20

- **Espacio de trabajo de doble plano**: Primera versión formal que combina el plano local Rust (`:8081–:8084`), el plano opcional Java 21, la interfaz React 19 y la app de escritorio Tauri v2.
- **Modo personal sin Java**: Lanzador de binario único que sirve la web y los cuatro servicios locales Rust con apertura automática del navegador e inyección de puertos.
- **15 CLI iniciales y Arena**: Descubrimiento local, comparación lado a lado, debate por consenso, memoria local SQLite FTS5, revisión Git Diff, streaming paralelo en segundo plano e interfaz en cinco idiomas.
- **Planificador Cron local persistente**: Ejecutor en Rust (`~/.mateone/schedules.json`) con reglas Cron estándar de 5 campos, concurrencia acotada, retención de historial e hibernación tras fallos.
- **Instaladores firmados**: Paquetes macOS (Apple Silicon e Intel) firmados y notarizados por Apple, instalador NSIS para Windows x64 y paquetes `.deb` / `.rpm` para Linux x64.

## Actualización y descargas

- **De `v0.1.0` a `v0.2.0`**: Como `v0.1.0` no incluía actualizador integrado, instala `v0.2.0` directamente encima una sola vez. Tu identificador y los datos en `~/.mateone/` se conservan intactos. A partir de **`v0.2.0`**, podrás actualizar con un clic desde **Ajustes → Actualizaciones de escritorio**.
- **Instaladores y sumas de verificación**: Consulta la [guía de escritorio](../start/desktop.md) para requisitos, verificación y espejos.
- **Código fuente y modo equipo**: Sigue la [guía de instalación](../start/install.md) para iniciar en local sin Java o con Docker Compose.
- **Empaquetado y publicación**: Revisa [Empaquetado de escritorio](../engineering/packaging.md) para firmas, notarización y publicación dual.
