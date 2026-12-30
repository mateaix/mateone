[![MateOne · Varios agentes, un solo espacio.](docs/public/readme/es-cover.png)](docs/public/readme/es-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **Español** · [한국어](README.ko.md)　｜　[Conoce MateOne](docs/content/es/start/product.md) · [Inicio rápido](#inicio-rápido) · [App de escritorio](docs/content/es/start/quickstart.md) · [Arquitectura dual](#arquitectura-dual)

[GitHub · Código fuente](https://github.com/mateaix/mateone) · [Versiones](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> **Cliente y servidor abiertos (Rust + Java)** · **Local sin Java** · **30 CLI (16 ACP)** · **Sin telemetría** · **5 idiomas** · **Apache 2.0**

**Ejecuta cualquier CLI de programación con cualquier modelo: compáralos lado a lado, protege secretos en local y despliega todo en tu propio servidor.**

Conecta **30 CLI locales** (Claude Code, Codex, Gemini, Kimi, Aider y más) a tus suscripciones, claves API o Ollama/Magpie mediante un puente Rust integrado que oculta secretos antes de salir de tu equipo. Compara respuestas en Arena, trabaja en worktrees Git aislados, revisa diffs en local y activa el servidor Java Apache 2.0 solo cuando tu equipo necesite RBAC, aprobaciones por IM y control de gasto.

[Primera consulta](docs/content/es/start/quickstart.md) · [Conectar una CLI](docs/content/es/models/supported-clis.md) · [Revisar cambios](docs/content/es/workspace/diff-review.md) · [Configurar aprobaciones](docs/content/es/workspace/automation-and-goals.md)

![Demo real de MateOne v0.3.3 — 30 CLI de IA y Diff, Código y Git, Multi-DB en Rust con enmascarado, revisión SSH, API en color, Bóveda de conocimiento y Artifacts interactivos](docs/public/readme/mateone-demo.gif)

## Cómo trabaja un equipo de IA dentro de MateOne

Un objetivo se divide en tres árboles Git aislados, converge en una revisión humana y produce un único parche verificado.

[![Orquestación multiagente — Un objetivo, tres worktrees aislados, un parche verificado](docs/public/readme/es-orchestration.png)](docs/public/readme/es-orchestration.svg)

## MateOne de un vistazo

| Área | Qué funciona hoy |
| --- | --- |
| **Apps de escenario, proyectos y ejecución sin terminal** | Incluye 11 apps con iconos 3D, paquetes combinados y creador `/app` con enlace en un clic a compañeros. Cada proyecto tiene carpeta propia, instantáneas Git locales automáticas y copias aisladas, **arranque en un clic** (Node, Python, HTML estático o Blender — registros en vivo y cierre limpio con `SIGTERM` sin abrir terminal), **horarios sin Cron** (`Diario 08:30`, `Laborables 09:00`, `Cada hora`) y detección/instalación de `Node.js`, `Python 3`, `uv/uvx`, `Git` y `Blender 3D` (`brew`/`winget`). El panel derecho previsualiza imágenes y modelos 3D `.glb` con Three.js. |
| **30 CLI locales + Puente Rust** | Detecta 9 CLI regionales y 21 globales (16 con pool ACP + Codex App Server), lee el modelo configurado (TOML/JSON/YAML) y descarta shims rotos. Permite filtrar **Solo ACP**, probar en lote y usar Ollama, LM Studio, Magpie o tu propia API en cualquier CLI. |
| **Arena comparativa y debate** | Preajustes `Local vs Nube`, `Modelo vs CLI` y `CLI vs CLI` con intercambio A ⇄ B. El **modo ciego** oculta nombres en críticas y juez; incluye vista Diff, barra de velocidad/tokens/coste, **clasificación W-L-T** y copia/descarga `.md` (`Alt+B` / `Alt+D`). |
| **Multimodal de 4 protocolos** | Pegar o arrastrar imágenes con anotación en visor. El puente Rust traduce entre **OpenAI Chat ⇄ Responses ⇄ Anthropic ⇄ Gemini** y entrega imágenes nativas a `codex`, `opencode`, `aider` y pares ACP. |
| **Equipos de agentes y Worktrees** | Trabaja en árboles Git aislados con visor **Split / Unified** (filtro y actualización automática), bloques de código con ajuste/envío a terminal, vista previa de reversión, tarjetas planas de herramientas y aprobaciones. |
| **Flujo diario** | Selector de modelo de doble panel y barra de esfuerzo, vista previa HTML en sandbox y tarjetas de entregables (Markdown/HTML/PDF), Squad paralelo en chat, compañeros y grupos en vivo (historial, temporizador y herramientas), habilidades proactivas y playground MCP (`team_*` / `plugin_*`), Cron visual, **8 plataformas IM** y mapa de calor de 12 semanas. |
| **Equipo personal → Servidor empresarial** | Empieza en SQLite local sin Java. Cambia a modo híbrido o Docker Compose para RBAC multi-tenant, persistencia Flyway V6/V7, consola de Gobernanza, flujo SSE en vivo, envío real de aprobaciones IM, descarga SSH/sandbox y ROI agregado. |
| **Banco SSH y pasarela doméstica** | Banco SSH en Rust puro (`/ssh`, sin deps C): sincronización `~/.ssh/config`, llavero/SSH Agent, JumpHost, terminal WebGL multipestaña/dividido, SFTP por arrastre y editor LF/CRLF, guardia de riesgo con **Revisión Adversarial**, auditoría SQLite, reproducción de sesiones, ejecución por lotes y 13 herramientas MCP `ssh_*`. Acceso remoto doméstico por un solo puerto con Wake-on-LAN (WOL), desbloqueo por emparejamiento y claves SSH. |
| **Navegador, Computer Use y Android ADB** | Integra la extensión MV3 (`apps/chrome-extension`) y Chrome aislado vía CDP con fallback automático y normalización de URL. Computer Use en macOS / Windows / Linux (paridad de 13 funciones, apertura visible con alias localizados y salvaguardas) más Android ADB exponen 43 herramientas MCP de automatización (89 en `:8084/mcp`), invocables desde CLI y modelos directos Cloud/Local/BYOK. |
| **Actualización automática firmada** | Desde `v0.2.0`, la app de escritorio incluye actualizaciones integradas verificadas con Ed25519 vía GitHub Releases y respaldo en Gitee (`docs/releases/latest-gitee.json`). |
| **Banco Código y Git en Rust puro (`/git`)** | 4 pestañas sin IDE (`mateone-git-studio`): Commit y Diff dual (clic derecho para eliminar, descartar y añadir a `.gitignore`), historial SVG, lector multipestaña virtualizado (Blame, `⌘P`/`⌘⇧F`/`⌘F`/`⌘⇧O`, cerrar todas/otras por clic derecho, caché LRU de 8 pestañas) y PR unificado con actualización automática tras cada commit. |
| **Artifacts, autoaprobación, tema verde y exportación** | Estudio `/artifacts` (`mateone-artifact-engine`, `/a/{ref}/`, 3D PBR Three.js), modos de permiso `Predeterminado / Auto / Acceso total / Plan`, tema verde descanso visual y escala tipográfica (`90%–125%`), **tablas CJK** con pantalla completa, exportación HTML GFM completa e impresión PDF nativa (`desktop_print_webview`). Paquete web principal reducido **−56.8% gzip**. |
| **Multibases de datos, API/QA y herramientas (`v0.3.2`)** | [Banco multibases de datos](docs/content/es/workspace/workbench-tools.md) sin OpenSSL (7 motores, diagrama ER, auditoría en 3 capas, 7 herramientas MCP `db_*`), [Estudio API/QA y registros unificados](docs/content/es/workspace/workbench-tools.md), **herramientas offline ⌘K** integradas a pantalla completa, asociación «Abrir con» hacia [Código y Git](docs/content/es/workspace/diff-review.md), [estado y dispositivos](docs/content/es/workspace/automation-and-goals.md), bucle `/goal`, flujos integrados, reanudación tras cierre forzoso y precalentamiento Codex. |
| **Knowledge Vault, FFI nativa y mejoras `v0.3.3`** | **Knowledge Vault** local compatible con Obsidian (`~/.mateone/vault/`, grafo `[[wikilink]]`, DLP, recuperación híbrida y 3 herramientas MCP nuevas hasta **`89`**), FFI nativa macOS CG/AX (hasta 1000× más rápido) con resúmenes JSON, SSH centrado en host, SFTP dual al 100% (`Ctrl+\``) y 7 mejoras del monitor, búsqueda global tipo IDEA, optimización de grandes Worktrees, visor JSON en color, `UiWorkbenchShell` y paleta **Quiet Mineral & Ink** en 5 temas. Ver [notas v0.3.3](docs/releases/en/0.3.3.md). |

## Inicio rápido

### Uso personal desde el código fuente

Instala Git, Make, Rust estable, Node.js 22.12 o superior y npm. Si ya tienes el código, omite los dos comandos siguientes.

```bash
git clone https://github.com/mateaix/mateone.git
cd mateone
```

Ejecuta estos comandos desde la raíz del repositorio.

```bash
npm --prefix apps/web ci
make start
```

Mantén abierta la terminal. Abre [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local), [conecta un modelo](docs/content/es/start/quickstart.md) y envía «Responde solo OK» sin adjuntos. Una respuesta confirma la conexión. Una CLI local puede enviar consultas y código a la nube.

### Equipo con Docker Compose

Para equipos, ejecuta esta alternativa desde la raíz en una red de desarrollo de confianza. Compose publica puertos de la base de datos y del motor. Cambia las credenciales en `.env` antes de iniciar.

```bash
test -f .env || cp .env.example .env
```

`POSTGRES_PASSWORD` · `MATEONE_JWT_SECRET` · `MATEONE_CRYPTO_KEY`

```bash
docker compose up --build -d
docker compose ps
```

[MateOne](http://127.0.0.1:3000) · [Guía de instalación](docs/content/es/start/quickstart.md) · [Modos de conexión](docs/content/es/support/config-schema.md)

> «La especificación dice diez segundos para deshacer un borrado. Mi botón desapareció a los seis.»

## 1 · Compara propuestas

**Borras Informe a los 0 segundos y Presupuesto a los 6. A los 9 segundos pulsas Deshacer. ¿Qué nota recuperas?**

Abre **Arena** (o elige un duelo rápido `Local vs Nube`, `Modelo vs CLI`, `CLI vs CLI`) y pide a ambos lados que describan la pantalla a los 6, 9 y 10 segundos. Usa `Alt+B` para el **modo ciego** y `Alt+D` para comparar con **Solo diferencias**.

| Diseño posible | Qué ocurre tras recuperar Presupuesto a los 9 s |
| --- | --- |
| La última notificación reemplaza a la anterior | Informe perdió su botón a los 6 s, cuatro segundos antes de tiempo. |
| Cada nota tiene su propio temporizador | Queda un segundo para recuperar Informe. Restaurar Presupuesto no corta ese plazo. |

[![Arena · Elige dos modelos para la misma consulta](docs/public/readme/es-arena.png)](docs/public/screens/es-arena.webp)

Si cada nota necesita diez segundos completos, el criterio de aceptación queda claro: **recupera Presupuesto a los nueve segundos; Informe debe conservar su botón hasta el segundo diez.**

Al finalizar, revisa la barra de resumen (velocidad, similitud, tokens y coste), registra un **Empate** o adopta el ganador para actualizar la **clasificación W-L-T**, exporta o guarda el informe `.md`, o inicia **Start Consensus Debate** para revisar supuestos antes de decidir.

[Prueba una revisión guiada](docs/content/es/start/quickstart.md) · [Comparar modelos](docs/content/es/workspace/arena.md)

## 2 · Investiga y corrige en tu proyecto

Abre el repositorio en la app de escritorio, elige cualquiera de tus **30 CLI locales** (Claude Code, Codex, Gemini CLI, Kimi Code, Qoder, Qwen Code, Aider, Copilot, Goose, Amp, Droid, Cline, Kiro, Augment, Kilo, Crush, Vibe, OpenHands, Rovo Dev, Roo Code, Plandex y más) y haz una consulta verificable en código.

```text
Busca el manejador de borrado, la notificación de deshacer y el código que limpia el temporizador.
Indica archivos y funciones. ¿Un segundo borrado cancela el primer temporizador?
Muestra la evidencia y escribe una prueba que falle antes de tocar la implementación.
```

Para una consulta puntual, adjunta archivos con `@` o pega capturas anotadas. Para cambios mayores, divide el trabajo en [Equipos de agentes](docs/content/es/workspace/automation-and-goals.md) con árboles Git separados antes de iniciar **Plan & Run**.

![Equipo Agente · Delega en árboles Git aislados](docs/public/readme/es-team.png)

Usa `/diff` junto al chat para confirmar si cada nota conserva su temporizador y si la prueba cubre ambos borrados. **`/review` envía de inmediato los cambios sin preparar.** Verifica qué datos puedes compartir antes de usar modelos en la nube.

[![Git Diff · Revisa cambios y comentarios junto al chat](docs/public/readme/es-diff.png)](docs/public/screens/es-diff.webp)

[Herramientas locales](docs/content/es/models/supported-clis.md) · [Revisión de código](docs/content/es/workspace/diff-review.md)

## 3 · Entrega en equipo

**¿Debe sobrevivir Deshacer al recargar la página?** Si ni la implementación ni las pruebas contemplan la recarga, todas las pruebas pasarán en verde pero el producto seguirá ambiguo.

1. Ejecuta en paralelo la revisión de textos y las pruebas de regresión.
2. Lleva ambos resultados a un paso de aprobación para que el responsable decida el comportamiento tras recargar.
3. Programa verificaciones recurrentes por separado con [tareas programadas](docs/content/es/workspace/automation-and-goals.md).

Si vuelves más tarde, busca **Necesita tu intervención** en la bandeja de tareas o pospón dos horas las tareas de menor prioridad.

[![Workflow · Dos verificaciones convergen en una aprobación humana](docs/public/readme/es-approval.png)](docs/public/screens/es-approval.webp)

[Flujos con aprobación](docs/content/es/workspace/automation-and-goals.md) · [Tareas programadas](docs/content/es/workspace/automation-and-goals.md)

## En qué se diferencia MateOne

| Criterio | Wrappers de 1 CLI | Cliente abierto + nube cerrada | **MateOne** |
| --- | --- | --- | --- |
| **Código del servidor** | Sin backend | Servidor propietario cerrado | **Apache 2.0 en este repo (Rust + Java)** |
| **Uso offline sin cuenta** | Solo terminal | Funciones de equipo bloqueadas | **Espacio completo (SQLite sin Java)** |
| **CLI compatibles** | 1 CLI | Normalmente 3–5 motores | **30 CLI (16 ACP + prueba en lote)** |
| **Puente Ollama/Magpie para CLI** | Variables manuales | Limitado | **Puente Rust multimodal de 4 protocolos** |
| **Arena y debate** | No | No | **Modo ciego, Diff, W-L-T, descarga `.md`** |
| **Telemetría** | Variable | Suele estar activa por defecto | **Sin SDK de analítica ni envío en segundo plano** |

## Elige un modo de conexión

| Entorno | Modo | Dónde ocurre el trabajo |
| --- | --- | --- |
| Solo en tu equipo (sin Java ni base de datos) | Local (sin Java) | El motor local lee la carpeta seleccionada y ejecuta las CLI instaladas. |
| Cuenta de equipo y repositorio local | Híbrido | Java gestiona cuentas, sesiones compartidas y aprobaciones; tu motor Rust local procesa archivos, Git y CLI. |
| Solo navegador o contenedores | Solo servidor | El servidor remoto usa únicamente los servicios y rutas a los que tiene acceso. |

[Ajustes de conexión](docs/content/es/support/config-schema.md) · [Datos locales y copias](docs/content/es/security/data-privacy.md)

## Arquitectura dual

**¿Por qué ves los chats del equipo pero no tu repositorio local?** En modo híbrido, los chats viajan hacia Java y las operaciones locales hacia el motor Rust (`8081–8084`). Si `/diff` falla, revisa primero el directorio de trabajo y la salud de `agent-runtime`.

[![Espacio de trabajo, plano de control Java, plano Rust y almacenamiento](docs/public/architecture.es.png)](docs/public/architecture.es.svg)

[Seguir una petición](docs/content/es/support/architecture-dev.md) · [Crear instaladores](docs/content/es/support/architecture-dev.md) · [Architecture notes](ARCHITECTURE.md)

## Privacidad y datos locales

- **Sin telemetría de uso.** Ni el código ni los binarios incluyen SDK de analítica de terceros ni obligan a usar una cuenta en la nube.
- **Claves cifradas y trazabilidad.** Las credenciales se cifran en local con AES-256-GCM y los registros usan cadena de hashes SHA-256.
- **Destino visible antes de enviar.** El compositor indica si la llamada se queda en Ollama/LM Studio local o sale hacia una API externa o Magpie.

## Más información

¿Usas Codex, Claude Code o Gemini CLI a la vez? Revisa la [comparativa entre Orca, T3 Code, AionUi, cmux, Happy y MateOne](docs/content/es/start/product.md).

¿Ya usas Magpie? [Conecta su pasarela](docs/content/es/models/supported-clis.md) para sincronizar tus modelos y grupos de enrutamiento activos.

- **Uso diario** · [Guía en español](docs/content/es/start/home.md) · [13 Guías prácticas (Prompts y Revisión)](docs/content/es/playbooks/prompt-engineering.md) · [Revisión Adversarial](docs/content/es/playbooks/adversarial-review.md) · [30 CLI locales y puente](docs/CLI_AND_BRIDGE.md) · [Blender 3D y MCP](docs/content/es/workspace/blender-mcp.md)
- **Despliegue y API** · [Instalación e inicio](docs/content/es/start/quickstart.md) · [Referencia API](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribuir** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [v0.3.1 Release Notes](docs/releases/en/0.3.1.md) · [v0.3.0 Release Notes](docs/releases/en/0.3.0.md) · [Security](SECURITY.md) · [Toda la documentación](docs/README.md)

## Ayuda y contribuciones

[Informar de un error](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [Proponer una función](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [Avisar de vulnerabilidades en privado](SECURITY.md)

Indica el sistema, el modo, los pasos y el resultado esperado. Elimina claves, rutas privadas y código. Para empezar a contribuir, reproduce un problema de instalación y documenta la comprobación en [las cinco guías](docs/README.md).

MateOne se distribuye bajo licencia [Apache 2.0](LICENSE) (consulta [NOTICE](NOTICE)).
