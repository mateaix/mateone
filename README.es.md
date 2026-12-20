[![MateOne · Varios agentes, un solo espacio.](docs/public/readme/es-cover.png)](docs/public/readme/es-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **Español** · [한국어](README.ko.md)　｜　[Conoce MateOne](docs/content/es/start/product.md) · [Inicio rápido](#inicio-rápido) · [App de escritorio](docs/content/es/start/desktop.md) · [Arquitectura dual](#arquitectura-dual)

[GitHub · Código fuente](https://github.com/mateaix/mateone) · [Versiones](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> **Código abierto integral (Rust + Java)** · **Modo personal sin Java** · **30 CLI (16 ACP)** · **Cero telemetría** · **5 idiomas** · **Apache 2.0**

**MateOne es el espacio de trabajo de ingeniería con IA totalmente de código abierto, sin un servidor en la nube cerrado detrás.** Compara modelos y CLI en paralelo en Arena, coordina **30 CLI locales** (incluso con Ollama, LM Studio o Magpie mediante el puente Rust), revisa cada diff de Git en tu equipo y escala a flujos de aprobación en equipo cuando lo necesites.

[Primera consulta](docs/content/es/start/intro.md) · [Conectar una CLI](docs/content/es/models/local.md) · [Revisar cambios](docs/content/es/workspace/review.md) · [Configurar aprobaciones](docs/content/es/workspace/workflow.md)

## MateOne de un vistazo

| Capacidad | Qué incluye de serie |
| --- | --- |
| **30 CLI locales + Puente Rust** | Detecta 9 CLI regionales y 21 globales (**16 con pool ACP** + Codex App Server), lee el modelo configurado (TOML/JSON/YAML), filtra **Solo ACP**, ejecuta pruebas individuales o en lote, descarta shims rotos y usa Ollama/LM Studio/Magpie/API propia en cualquier CLI. |
| **Arena PK profesional y debate** | Preajustes rápidos (`Local vs Nube`, `Modelo vs CLI`, `CLI vs CLI`), intercambio A ⇄ B, **Modo ciego** en PK + críticas + juez, **vista Diff** (`Solo diferencias` + bloques plegables), barra de velocidad/similitud/tokens/coste, **clasificación W-L-T**, copiar/descargar `.md`, `Alt+B` / `Alt+D`. |
| **Multimodal nativo de 4 protocolos** | Pegar o arrastrar imágenes con anotación en visor; el puente Rust traduce entre **OpenAI Chat ⇄ Responses ⇄ Anthropic ⇄ Gemini** y entrega imágenes nativas a `codex`, `opencode`, `aider` y pares ACP. |
| **Equipos de agentes y Worktrees** | Divide tareas en árboles Git aislados, revisa cambios por turno con reversión puntual y aprueba operaciones sensibles de forma interactiva. |
| **Detalles de producto** | Popover rápido de carpetas (Extra Dirs y Worktrees), barra fija Plan/Todo, tarjetas de aclaración interactivas, dictado por voz, cola durante el streaming, exportación Markdown / PNG 2×, mapa de calor de 12 semanas, barra lateral personalizable, `⌘F` / `⌘/` / `⌘±`. |
| **Local sin Java → Equipo abierto** | Modo local SQLite sin Java en tu portátil; escala a modo híbrido o Docker Compose (aprobaciones, tareas programadas, objetivos, PR, bots IM, RBAC, FinOps), 100 % abierto en este repositorio. |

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

Mantén abierta la terminal. Abre [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local), [conecta un modelo](docs/content/es/models/models.md) y envía «Responde solo OK» sin adjuntos. Una respuesta confirma la conexión. Una CLI local puede enviar consultas y código a la nube.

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

[MateOne](http://127.0.0.1:3000) · [Guía de instalación](docs/content/es/start/install.md) · [Modos de conexión](docs/content/es/start/settings.md)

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

[Prueba una revisión guiada](docs/content/es/start/intro.md) · [Comparar modelos](docs/content/es/workspace/arena.md)

## 2 · Investiga y corrige en tu proyecto

Abre el repositorio en la app de escritorio, elige cualquiera de tus **30 CLI locales** (Claude Code, Codex, Gemini CLI, Kimi Code, Qoder, Qwen Code, Aider, Copilot, Goose, Amp, Droid, Cline, Kiro, Augment, Kilo, Crush, Vibe, OpenHands, Rovo Dev, Roo Code, Plandex y más) y haz una consulta verificable en código.

```text
Busca el manejador de borrado, la notificación de deshacer y el código que limpia el temporizador.
Indica archivos y funciones. ¿Un segundo borrado cancela el primer temporizador?
Muestra la evidencia y escribe una prueba que falle antes de tocar la implementación.
```

Para una consulta puntual, adjunta archivos con `@` o pega capturas anotadas. Para cambios mayores, divide el trabajo en [Equipos de agentes](docs/content/es/workspace/orca.md) con árboles Git separados antes de iniciar **Plan & Run**.

[![Git Diff · Revisa cambios y comentarios junto al chat](docs/public/readme/es-diff.png)](docs/public/screens/es-diff.webp)

Usa `/diff` para confirmar si cada nota conserva su temporizador y si la prueba cubre ambos borrados. **`/review` envía de inmediato los cambios sin preparar.** Verifica qué datos puedes compartir antes de usar modelos en la nube.

[Herramientas locales](docs/content/es/models/local.md) · [Revisión de código](docs/content/es/workspace/review.md)

## 3 · Entrega en equipo

**¿Debe sobrevivir Deshacer al recargar la página?** Si ni la implementación ni las pruebas contemplan la recarga, todas las pruebas pasarán en verde pero el producto seguirá ambiguo.

1. Ejecuta en paralelo la revisión de textos y las pruebas de regresión.
2. Lleva ambos resultados a un paso de aprobación para que el responsable decida el comportamiento tras recargar.
3. Programa verificaciones recurrentes por separado con [tareas programadas](docs/content/es/workspace/agents.md).

Si vuelves más tarde, busca **Necesita tu intervención** en la bandeja de tareas o pospón dos horas las tareas de menor prioridad.

[![Workflow · Dos verificaciones convergen en una aprobación humana](docs/public/readme/es-approval.png)](docs/public/screens/es-approval.webp)

[Flujos con aprobación](docs/content/es/workspace/workflow.md) · [Tareas programadas](docs/content/es/workspace/agents.md)

## ¿Por qué doble plano de código abierto?

| Criterio | Wrappers de 1 CLI | Cliente abierto + nube cerrada | **MateOne (Doble plano abierto)** |
| --- | --- | --- | --- |
| **Código del servidor** | Sin backend | Servidor propietario cerrado | **100 % Apache 2.0 en este repo** |
| **Uso offline sin cuenta** | Solo terminal | Funciones de equipo bloqueadas | **Espacio completo (SQLite sin Java)** |
| **CLI compatibles** | 1 CLI | Normalmente 3–5 motores | **30 CLI (16 ACP + prueba en lote)** |
| **Puente Ollama/Magpie para CLI** | Variables manuales | Limitado | **Puente Rust multimodal de 4 protocolos** |
| **Arena PK y debate** | No | No | **Modo ciego, Diff, W-L-T, descarga `.md`** |
| **Telemetría** | Variable | Suele estar activa por defecto | **Cero SDK, cero seguimiento** |

## Elige un modo de conexión

| Entorno | Modo | Dónde ocurre el trabajo |
| --- | --- | --- |
| Solo en tu equipo (sin Java ni base de datos) | Local (sin Java) | El motor local lee la carpeta seleccionada y ejecuta las CLI instaladas. |
| Cuenta de equipo y repositorio local | Híbrido | Java gestiona cuentas, sesiones compartidas y aprobaciones; tu motor Rust local procesa archivos, Git y CLI. |
| Solo navegador o contenedores | Solo servidor | El servidor remoto usa únicamente los servicios y rutas a los que tiene acceso. |

[Ajustes de conexión](docs/content/es/start/settings.md) · [Datos locales y copias](docs/content/es/engineering/storage.md)

## Arquitectura dual

**¿Por qué ves los chats del equipo pero no tu repositorio local?** En modo híbrido, los chats viajan hacia Java y las operaciones locales hacia el motor Rust (`8081–8084`). Si `/diff` falla, revisa primero el directorio de trabajo y la salud de `agent-runtime`.

[![Espacio de trabajo, plano de control Java, plano Rust y almacenamiento](docs/public/architecture.es.png)](docs/public/architecture.es.svg)

[Seguir una petición](docs/content/es/engineering/architecture.md) · [Crear instaladores](docs/content/es/engineering/packaging.md) · [Architecture notes](ARCHITECTURE.md)

## Privacidad y cero telemetría

- **Sin SDK de analítica de terceros, sin balizas de telemetría y sin cuentas obligatorias.**
- Credenciales cifradas localmente con AES-256-GCM y registros de auditoría con cadena de hashes a prueba de manipulaciones.
- Visibilidad clara antes de enviar datos entre Ollama/LM Studio local, APIs en la nube o grupos Magpie.

## Más información

¿Usas Codex, Claude Code o Gemini CLI a la vez? Revisa la [comparativa entre Orca, T3 Code, AionUi, cmux, Happy y MateOne](docs/content/es/start/compare.md).

¿Ya usas Magpie? [Conecta su pasarela](docs/content/es/models/local.md#conectar-magpie) para sincronizar tus modelos y grupos de enrutamiento activos.

- **Uso diario** · [Guía en español](docs/content/es/start/home.md) · [30 CLI locales y puente](docs/CLI_AND_BRIDGE.md)
- **Despliegue y API** · [Instalación e inicio](docs/content/es/start/install.md) · [Referencia API](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribuir** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Toda la documentación](docs/README.md)

## Ayuda y contribuciones

[Informar de un error](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [Proponer una función](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [Avisar de vulnerabilidades en privado](SECURITY.md)

Indica el sistema, el modo, los pasos y el resultado esperado. Elimina claves, rutas privadas y código. Para empezar a contribuir, reproduce un problema de instalación y documenta la comprobación en [las cinco guías](docs/README.md).

MateOne se distribuye bajo licencia [Apache 2.0](LICENSE) (consulta [NOTICE](NOTICE)).
