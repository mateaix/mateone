[![MateOne · Varios agentes, un solo espacio.](docs/public/readme/en-cover.png)](docs/public/readme/en-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **Español** · [한국어](README.ko.md)　｜　[Conoce MateOne](docs/content/es/start/product.md) · [Inicio rápido](#inicio-rápido) · [App de escritorio](docs/content/es/start/desktop.md) · [Arquitectura dual](#arquitectura-dual)

> Modo personal sin Java (~15 s) · 15 CLI de programación locales · Interfaz en 5 idiomas · Apache 2.0

**MateOne es un espacio de trabajo con IA de código abierto.** Compara dos revisiones de una especificación en el navegador. En el escritorio, pide a un compañero que inspeccione tu repositorio local, revise diferencias Git o divida análisis y pruebas entre varios agentes.

¿Usas Codex, Claude Code o Gemini CLI a la vez? Revisa la [comparativa entre Orca, T3 Code, AionUi, cmux, Happy y MateOne](docs/content/es/start/compare.md).

¿Ya usas Magpie? [Conecta su pasarela](docs/content/es/models/local.md#conectar-magpie) para sincronizar tus modelos y grupos de enrutamiento activos.

> «La especificación dice diez segundos para deshacer un borrado. Mi botón desapareció a los seis.»

## 1 · Compara propuestas

**Borras Informe a los 0 segundos y Presupuesto a los 6. A los 9 segundos pulsas Deshacer. ¿Qué nota recuperas?**

Abre **Arena** y pide a ambos modelos que describan la pantalla a los 6, 9 y 10 segundos para detectar al instante en qué momento desaparece el primer botón.

| Diseño posible | Qué ocurre tras recuperar Presupuesto a los 9 s |
| --- | --- |
| La última notificación reemplaza a la anterior | Informe perdió su botón a los 6 s, cuatro segundos antes de tiempo. |
| Cada nota tiene su propio temporizador | Queda un segundo para recuperar Informe. Restaurar Presupuesto no corta ese plazo. |

[![Arena · Elige dos modelos para la misma consulta](docs/public/screens/es-arena.png)](docs/public/screens/es-arena.png)

Si cada nota necesita diez segundos completos, el criterio de aceptación queda claro: **recupera Presupuesto a los nueve segundos; Informe debe conservar su botón hasta el segundo diez.**

Cuando respondan ambos modelos, pulsa **Start Consensus Debate** para que critiquen sus supuestos (por ejemplo, qué pasa al recargar la página) antes de adoptar una decisión.

[Prueba una revisión guiada](docs/content/es/start/intro.md) · [Comparar modelos](docs/content/es/workspace/arena.md)

## 2 · Investiga y corrige en tu proyecto

Abre el repositorio en la app de escritorio y entrega la regla confirmada a un agente de código para ir directo al código fuente.

```text
Busca el manejador de borrado, la notificación de deshacer y el código que limpia el temporizador.
Indica archivos y funciones. ¿Un segundo borrado cancela el primer temporizador?
Muestra la evidencia y escribe una prueba que falle antes de tocar la implementación.
```

Para una consulta puntual, adjunta los archivos relevantes con `@`. Para cambios mayores, divide el trabajo en [Equipos de agentes](docs/content/es/workspace/orca.md) y asigna árboles Git separados antes de iniciar **Plan & Run**.

[![Git Diff · Revisa cambios y comentarios junto al chat](docs/public/screens/es-diff.png)](docs/public/screens/es-diff.png)

Usa `/diff` para confirmar si cada nota conserva su temporizador y si la prueba cubre ambos borrados. **`/review` envía de inmediato los cambios sin preparar.** Verifica qué datos puedes compartir antes de usar modelos en la nube.

[Herramientas locales](docs/content/es/models/local.md) · [Revisión de código](docs/content/es/workspace/review.md)

## 3 · Entrega en equipo

**¿Debe sobrevivir Deshacer al recargar la página?** Si ni la implementación ni las pruebas contemplan la recarga, todas las pruebas pasarán en verde pero el producto seguirá ambiguo.

1. Ejecuta en paralelo la revisión de textos y las pruebas de regresión.
2. Lleva ambos resultados a un paso de aprobación para que el responsable decida el comportamiento tras recargar.
3. Programa verificaciones recurrentes por separado con [tareas programadas](docs/content/es/workspace/agents.md).

Si vuelves más tarde, busca **Necesita tu intervención** en la bandeja de tareas o pospón dos horas las tareas de menor prioridad.

[![Workflow · Dos verificaciones convergen en una aprobación humana](docs/public/screens/es-approval.png)](docs/public/screens/es-approval.png)

[Flujos con aprobación](docs/content/es/workspace/workflow.md) · [Tareas programadas](docs/content/es/workspace/agents.md)

## Inicio rápido

Elige el modo de arranque que mejor encaje contigo.

### Opción A · Uso personal en tu equipo (sin Java, sin base de datos)

Chat, 15 CLI de código locales, Ollama/Magpie, revisión de archivos y Git Diff, memoria local, compañeros y tareas Cron en segundo plano se ejecutan directamente en tu ordenador.

- **App de escritorio (`.dmg` / `.exe` / `.deb`)**: descárgala desde [GitHub Releases](https://github.com/mateai/mateone/releases) y revisa las notas del primer inicio en la [guía de escritorio](docs/content/es/start/desktop.md).
- **Binario único por terminal**:

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

Desde el repositorio fuente:

```bash
make start      # Compila la web si falta y abre http://127.0.0.1:5173/chat?mode=local
make dev-local  # Desarrollo local con Vite HMR + Rust (sin JDK)
```

### Opción B · Despliegue para equipos (cuentas, cuotas y aprobaciones)

Con imágenes precompiladas sin esperar compilación local:

```bash
docker compose -f docker-compose.prebuilt.yml up -d
```

O compila e inicia toda la pila desde el repositorio fuente:

```bash
cp .env.example .env
docker compose up --build -d
```

```bash
make doctor     # Comprueba herramientas, puertos, Ollama y CLI locales
make dev        # Pila completa (Rust :8081-8084 + Java :18080 + Web :5173)
```

Al abrir [MateOne](http://127.0.0.1:3000), inicia sesión (o elige **Omitir inicio de sesión (Modo local)**), [conecta un modelo](docs/content/es/models/models.md) y envía tu primera consulta. Si solo ejecutas contenedores sin motor local, selecciona **Solo servidor**.

## Elige un modo de conexión

| Entorno | Modo | Dónde ocurre el trabajo |
| --- | --- | --- |
| Solo en tu equipo (sin Java ni base de datos) | Local (sin Java) | Todo corre en `~/.mateone/`: 15 CLI, Ollama/Magpie, Git Diff, memoria local, compañeros y tareas Cron. |
| Cuenta de equipo y repositorio local | Híbrido | Java gestiona cuentas, sesiones compartidas y aprobaciones; tu motor Rust local procesa archivos, Git y CLI. |
| Solo navegador o contenedores | Solo servidor | El servidor remoto usa únicamente los servicios y rutas a los que tiene acceso. |

[Ajustes de conexión](docs/content/es/start/settings.md) · [Datos locales y copias](docs/content/es/engineering/storage.md)

## Arquitectura dual

**¿Por qué ves los chats del equipo pero no tu repositorio local?** En modo híbrido, los chats viajan hacia Java y las operaciones locales hacia el motor Rust (`8081–8084`). Si `/diff` falla, revisa primero el directorio de trabajo y la salud de `agent-runtime`.

[![Espacio de trabajo, plano de control Java, plano Rust y almacenamiento](docs/public/architecture.png)](docs/public/architecture.svg)

[Seguir una petición](docs/content/es/engineering/architecture.md) · [Crear instaladores](docs/content/es/engineering/packaging.md) · [Architecture notes](ARCHITECTURE.md)

## Más información

- **Uso diario** · [Guía en español](docs/content/es/start/home.md) · [CLI locales y modelos](docs/content/es/models/local.md)
- **Despliegue y API** · [Instalación e inicio](docs/content/es/start/install.md) · [Referencia API](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribuir** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Toda la documentación](docs/README.md)

MateOne se distribuye bajo licencia [Apache 2.0](LICENSE) (consulta [NOTICE](NOTICE)).
