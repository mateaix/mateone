# Registro de cambios

Consulta las novedades y notas de actualización de cada versión oficial de MateOne. Para el historial completo e instaladores, visita [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases) o el archivo [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md) del repositorio.

## v0.3.0 — 2026-12-25

Notas completas: [docs/releases/en/0.3.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.0.md)

- **Apps de escenario e iconos 3D**: 11 apps integradas (incluida Blender 3D), 3 paquetes combinados, 32 iconos 3D × 10 paletas, creación `/app` dentro del chat real y vinculación en un clic a compañeros.
- **Proyectos gestionados y Git local invisible**: Carpetas dedicadas con autodescubrimiento en disco, instantáneas locales por turno, copias aisladas (Git Worktree) con fusión en un clic, fallback al último snapshot en Diff y `.gitignore` automático para binarios 3D pesados.
- **Arranque sin terminal, horarios sin Cron y entornos integrados**: Detección automática para Node / Python / HTML estático / Blender con registros en vivo y parada `SIGTERM`, tarjeta de horarios con preajustes e instalación mediante `brew` / `winget` (`Node.js`, `Python 3`, `uv / uvx`, `Git`, `Blender 3D`).
- **Runtime MCP real y vista previa 3D**: Agregación externa `stdio` / `http` / `sse` con asistente guiado, relación bidireccional Apps ⇄ Plugins ⇄ Skills ⇄ MCP y vista previa de imágenes y modelos Three.js `.glb` en el panel derecho.
- **Estabilidad CLI / ACP y alineación de pruebas**: Deduplicación en `ToolLoopDetector`, sandbox aislado para chat puro, prioridad Magpie, filtro contra falsos horarios, limpieza de placeholder secreto y ajuste de `MarketplaceControllerTest` (14 plugins).

## v0.2.1 — 2026-12-24

Notas completas: [docs/releases/en/0.2.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.1.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.1.md)

- **Selector de modelo de doble panel, esfuerzo y entregables**: Se añadió un selector buscable con prioridad para CLI listos, control directo de esfuerzo de razonamiento, vista previa HTML en sandbox, tarjetas de entregables (Markdown / HTML / PDF), resúmenes en la barra lateral y sugerencias de siguiente paso.
- **Habilidades proactivas, playground MCP y mercado**: Nuevo popover de capacidades activas, importación/edición de `SKILL.md` y playground MCP en vivo; detalles mejorados en el mercado de plugins y agentes con 8 paquetes de rol, instalación en un clic y prompts iniciales.
- **Squad paralelo en chat y nomenclatura limpia**: Ejecuta equipos paralelos de 2 roles con síntesis automática dentro del chat; herramientas MCP renombradas a `team_*` y `plugin_*` y ruta principal `/teams` (con compatibilidad `/orca`).
- **Estudio de compañeros e historial persistente**: Modales integrados para crear compañeros y grupos (borrador IA local, detección NFKC, vista previa Markdown), reanudación automática de la sesión principal, popover de historial, modelos de respaldo dinámicos, vinculación de plugins, confirmación de borrado con nombre y fijado de tarjetas.
- **Progreso en vivo en grupos y ejecución reforzada**: Tarjeta de participante en vivo (temporizador, estado de herramientas/razonamiento) y aviso `Solo @menciones` alineado; contexto preservado en temas vacíos, corrección del tab principal, avatares reales en menciones `@`, autoscroll en grupos, migración de cola en tareas nuevas, guardado parcial al detener, insignia `Detenido` y cancelación real de CLI.
- **Diseño adaptable en baja resolución**: Se corrigió la compresión y el recorte en `1024px–1279px` (barra lateral abierta) en grupos, 7 vistas maestro-detalle, cuadrículas de tarjetas y pestañas compactas.

## v0.2.0 — 2026-12-22

Notas completas: [docs/releases/en/0.2.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.2.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.2.0.md)

- **30 CLI locales y puente multimodal de 4 protocolos**: Se amplió la detección a 30 CLI de programación (16 con pools ACP), filtrado de shims dañados, enrutamiento nativo de instrucciones del sistema y pruebas rápidas en lote. Rust `llm-bridge` convierte imágenes entre OpenAI Chat, OpenAI Responses, Anthropic y Gemini.
- **Revisión de código, Diff y mejoras de chat**: Nuevos modos Split y Unified en Git Diff con filtro de archivos y paleta semántica claro/oscuro, bloques de código plegables con envío directo a terminal, resúmenes planos de herramientas, vista previa antes de revertir, LaTeX multilínea, anillo real de contexto y atribución de modelo por mensaje.
- **Arena profesional**: Presets rápidos de enfrentamiento, intercambio A/B, modo ciego de extremo a extremo, vista Line-Diff filtrada, métricas resumidas, registro de empates con tabla W-L-T y exportación en Markdown.
- **8 plataformas IM y automatización visual**: Iconos oficiales para Feishu/Lark, DingTalk, WeCom, WeChat (iLink), Slack, Telegram, Discord e iMessage (local en macOS), además de un constructor visual Cron, modo script y línea temporal global de ejecuciones.
- **Actualizador de escritorio firmado**: Integración de Tauri v2 con verificación Ed25519, manifiestos duales (GitHub principal y espejo Gitee) y panel **Ajustes → Actualizaciones de escritorio** en los cinco idiomas.
- **Plano de control empresarial reforzado**: Renovación automática de `refreshToken` ante `401`, RBAC multi-tenant, persistencia Flyway V6/V7, flujo SSE autenticado en tiempo real, envío de tarjetas de aprobación por IM y ejecución remota asíncrona por SSH o sandbox en la nube.

## v0.1.0 — 2026-12-20

Notas completas: [docs/releases/en/0.1.0.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.1.0.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.1.0.md)

- **Espacio de trabajo de doble plano**: Primera versión formal que combina el plano local Rust (`:8081–:8084`), el plano opcional Java 21, la interfaz React 19 y la app de escritorio Tauri v2.
- **Modo personal sin Java**: Lanzador de binario único que sirve la web y los cuatro servicios locales Rust con apertura automática del navegador e inyección de puertos.
- **15 CLI iniciales y Arena**: Descubrimiento local, comparación lado a lado, debate por consenso, memoria local SQLite FTS5, revisión Git Diff, streaming paralelo en segundo plano e interfaz en cinco idiomas.
- **Planificador Cron local persistente**: Ejecutor en Rust (`~/.mateone/schedules.json`) con reglas Cron estándar de 5 campos, concurrencia acotada, retención de historial e hibernación tras fallos.
- **Instaladores firmados**: Paquetes macOS (Apple Silicon e Intel) firmados y notarizados por Apple, instalador NSIS para Windows x64 y paquetes `.deb` / `.rpm` para Linux x64.

## Actualización y descargas

- **De `v0.2.x` a `v0.3.0`**: Sin cambios incompatibles de base de datos (Flyway permanece en V1–V7); macOS y Windows pueden actualizar en un clic desde **Ajustes → Actualizaciones de escritorio** con verificación Ed25519 (GitHub principal y espejo Gitee).
- **De `v0.1.0` a `v0.2.x`**: Como `v0.1.0` no incluía actualizador integrado, instala la última versión directamente encima una sola vez. Tu identificador y los datos en `~/.mateone/` se conservan intactos.
- **Instaladores y sumas de verificación**: Consulta la [guía de escritorio](../start/desktop.md) para requisitos, verificación y espejos.
- **Código fuente y modo equipo**: Sigue la [guía de instalación](../start/install.md) para iniciar en local sin Java o con Docker Compose.
- **Empaquetado y publicación**: Revisa [Empaquetado de escritorio](../engineering/packaging.md) para firmas, notarización y publicación dual.
