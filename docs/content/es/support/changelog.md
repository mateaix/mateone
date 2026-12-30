# Registro de cambios

Consulta las novedades y notas de actualización de cada versión oficial de MateOne. Para el historial completo e instaladores, visita [GitHub Releases](https://github.com/mateaix/mateone/releases), [Gitee Releases](https://gitee.com/mateos/mateone/releases) o el archivo [CHANGELOG.md](https://github.com/mateaix/mateone/blob/main/CHANGELOG.md) del repositorio.

## v0.3.3 — 2026-12-30

Notas completas: [docs/releases/en/0.3.3.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.3.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.3.md)

- **Knowledge Vault local compatible con Obsidian**: Sincronización bidireccional Markdown + `[[wikilink]]` en `~/.mateone/vault/`, depuración DLP previa, recuperación híbrida (BM25 + Semantic + PPR + ACT-R + MMR), evolución automática de bajo riesgo con bandeja de conflictos, grafo interactivo, cristalización SSH/DB y 3 nuevas herramientas MCP (**`89`** en total en `:8084/mcp`).
- **FFI nativa macOS CG/AX y resúmenes MCP estructurados**: `computer_list_windows` baja de `20,000 ms` a **`21.3 ms`** (**`4.6 ms`** filtrado), `computer_get_window_state` a **`15.5 ms`** y `computer_status` a **`4.9 ms`**; 43 herramientas MCP de automatización incluyen resumen JSON estructurado.
- **Rediseño SSH y 7 mejoras del monitor de host**: Divulgación progresiva centrada en host, SFTP dual al 100% con terminal inferior compartido plegable (`Ctrl+\``), pestañas multiterminal en vista única por defecto, además de cabecera sin duplicados, filtro de montajes virtuales, logs/diagnóstico IA en contenedores, rutas inteligentes por SO, botón `Start` de servicios, corrección del bucle de sondeo y conexión en 1 clic.
- **Profundización en Código/Git, Multibases y API Studio**: Búsqueda global difusa tipo IDEA, menús contextuales y barra IA por selección, Worktrees plegables y Diff por ventanas de 180 líneas, Rust `spawn_blocking` + `porcelain=v2` (`317 ms` → `194 ms`), precarga deduplicada de `status` y `preferredFilePath`; SQL con resaltado y preguntas IA; correcciones de `User-Agent`/`gzip`/cURL Chrome/`queryParams` en API Studio (12/12 APIs reales) y visor JSON en color con plegado y búsqueda.
- **`UiWorkbenchShell` y paleta Quiet Mineral & Ink**: Cabeceras reutilizables unificadas y tokens semánticos en los 5 temas (sin `#38bdf8` ni `*-400` sin contraste en claro), junto a la nueva documentación Diátaxis en 5 idiomas (236 páginas).

## v0.3.2 — 2026-12-29

Notas completas: [docs/releases/en/0.3.2.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.2.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.2.md)

- **Estudio de Código y Git en Rust puro**: Commit y Diff dual virtualizado (clic derecho eliminar/`.gitignore`), grafo SVG, lector multipestaña (Blame, caché LRU de 8 pestañas, cierre masivo), panel PR unificado, refresco automático y 14 asociaciones «Abrir con».
- **Multibases de datos y auditoría en 3 capas**: Soporte sin OpenSSL para PostgreSQL, MySQL, SQLite, ClickHouse, Redis, MSSQL y MongoDB con autodetección, SQL multipestaña, rejilla virtualizada, diagrama ER, inspección, guardia AST, enmascarado, tokens TOCTOU, libro SHA-256 y 7 herramientas MCP `db_*`.
- **Estudio API y QA, contenedores y registros**: Cliente HTTP, comparación HAR, criterios PRD, vista Docker/K8s y registros unificados con TraceID y atribución IA.
- **Caja de herramientas offline ⌘K**: Seis utilidades locales (JWT, Cron, JSON Diff, Regex, códec/timestamp, puertos) con minimización en píldora y pantalla completa integrada.
- **Artifacts 3D y estado de dispositivos**: Entorno aislado, pines 3D Three.js PBR, 11 herramientas MCP `artifact_*` (**86** en total), sincronización SSE, emparejamiento QR y WOL.
- **Bucle `/goal`, UX y rendimiento**: Simplifica páginas heredadas en `/goal` y `/workflow` integrado; añade 4 modos de permiso, mejoras de bandeja, reanudación tras cierre forzoso, precalentamiento Codex, vista previa Office/PPTX, tema verde descanso, impresión PDF nativa y tablas CJK.

## v0.3.1 — 2026-12-27

Notas completas: [docs/releases/en/0.3.1.md](https://github.com/mateaix/mateone/blob/main/docs/releases/en/0.3.1.md) · [中文](https://github.com/mateaix/mateone/blob/main/docs/releases/zh-CN/0.3.1.md)

- **Banco de trabajo SSH y operaciones automatizadas (`/ssh`)**: Crates en Rust puro (sin dependencias C) con sincronización automática de config SSH, llavero/SSH Agent, JumpHost y reenvío de puertos, terminal WebGL multipestaña/dividido, SFTP con carga por arrastre y editor LF/CRLF, guardia de riesgo con Revisión Adversarial, auditoría SQLite, reproducción de sesiones, ejecución por lotes y 13 herramientas MCP `ssh_*`.
- **Conexión remota y pasarela doméstica**: Motor Rust de un solo puerto para acceder remotamente al espacio de trabajo y terminal de tu equipo doméstico, con puerta de emparejamiento, Wake-on-LAN (WOL), claves SSH entre nodos, telemetría sin bloqueos, proxy sin búfer y arranque automático.
- **Automatización de navegador (extensión + Chrome aislado + 3 objetivos)**: Extensión MV3 integrada (emparejamiento de 6 dígitos, autenticación WS en primer fotograma, políticas de dominio, bloqueo de redirecciones, redacción de pestañas, carga segura, observabilidad y recorte rápido) junto con Chrome aislado vía CDP, fallback automático, normalización de URL y 18 herramientas MCP `browser_*`.
- **Computer Use y automatización Android ADB**: Paridad total de 13 funciones en macOS, Windows y Linux, apertura visible de apps con alias localizados, inspección de ventanas/AX, capturas de escritorio, secuencias de ratón/teclado, salvaguardas, pausa y Android ADB (18 `computer_*` + 7 `android_*`; 73 herramientas MCP en total).
- **Bucle nativo MCP para modelos directos**: Los modelos en la nube, locales y BYOK ahora invocan herramientas MCP locales mediante ensamblaje SSE de `tool_calls`, preferencia por `structuredContent`, recorte de imágenes base64 grandes y fallback automático.
- **Pasarela cloud, pulido UI y dependencias**: Mejoras en enrutamiento/alias/descuentos, logotipos de origen en el selector de modelos, ajustes de barra de título en 3 SO, truncado de prompts iniciales, correcciones P0 del planificador y actualización de dependencias.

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

- **De `v0.3.2` a `v0.3.3`**: Totalmente compatible con `~/.mateone/`; `~/.mateone/vault/` se inicializa automáticamente preservando la memoria SQLite existente y `:8084/mcp` amplía a **`89`** herramientas.
- **De `v0.3.0` a `v0.3.1`**: El identificador y los datos en `~/.mateone/` se mantienen compatibles; en macOS actualizar con el mismo certificado conserva permisos de accesibilidad/grabación (TCC) y `chrome-extension/` viene integrado.
- **De `v0.2.x` a `v0.3.0`**: Sin cambios incompatibles de base de datos (Flyway permanece en V1–V7); macOS y Windows pueden actualizar en un clic desde **Ajustes → Actualizaciones de escritorio** con verificación Ed25519 (GitHub principal y espejo Gitee).
- **De `v0.1.0` a `v0.2.x`**: Como `v0.1.0` no incluía actualizador integrado, instala la última versión directamente encima una sola vez. Tu identificador y los datos en `~/.mateone/` se conservan intactos.
- **Instaladores y sumas de verificación**: Consulta la [guía de escritorio](../start/quickstart.md) para requisitos, verificación y espejos.
- **Código fuente y modo equipo**: Sigue la [guía de instalación](../start/quickstart.md) para iniciar en local sin Java o con Docker Compose.
- **Empaquetado y publicación**: Revisa [Empaquetado de escritorio](architecture-dev.md) para firmas, notarización y publicación dual.
