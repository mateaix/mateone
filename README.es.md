[![MateOne · Varios agentes, un solo espacio.](docs/public/readme/es-cover.png)](docs/public/readme/es-cover.svg)

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **Español** · [한국어](README.ko.md)　｜　[Conoce MateOne](docs/content/es/start/product.md) · [Inicio rápido](#inicio-rápido) · [App de escritorio](docs/content/es/start/desktop.md) · [Arquitectura dual](#arquitectura-dual)

[GitHub · Código fuente](https://github.com/mateaix/mateone) · [Versiones](https://github.com/mateaix/mateone/releases) · [Issues](https://github.com/mateaix/mateone/issues)

> Modo personal sin Java · Integración con 15 CLI · Interfaz en 5 idiomas · Apache 2.0

**MateOne reúne la comparación de modelos, los agentes de programación locales y las aprobaciones de equipo en un espacio de trabajo de código abierto.** Contrasta dos interpretaciones de un requisito en Arena, localiza el código con tu CLI habitual y revisa las diferencias de Git antes de aceptar los cambios.

[Primera consulta](docs/content/es/start/intro.md) · [Conectar una CLI](docs/content/es/models/local.md) · [Revisar cambios](docs/content/es/workspace/review.md) · [Configurar aprobaciones](docs/content/es/workspace/workflow.md)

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

Abre **Arena** y pide a ambos modelos que describan la pantalla a los 6, 9 y 10 segundos para detectar al instante en qué momento desaparece el primer botón.

| Diseño posible | Qué ocurre tras recuperar Presupuesto a los 9 s |
| --- | --- |
| La última notificación reemplaza a la anterior | Informe perdió su botón a los 6 s, cuatro segundos antes de tiempo. |
| Cada nota tiene su propio temporizador | Queda un segundo para recuperar Informe. Restaurar Presupuesto no corta ese plazo. |

[![Arena · Elige dos modelos para la misma consulta](docs/public/readme/es-arena.png)](docs/public/screens/es-arena.webp)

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

## Más información

¿Usas Codex, Claude Code o Gemini CLI a la vez? Revisa la [comparativa entre Orca, T3 Code, AionUi, cmux, Happy y MateOne](docs/content/es/start/compare.md).

¿Ya usas Magpie? [Conecta su pasarela](docs/content/es/models/local.md#conectar-magpie) para sincronizar tus modelos y grupos de enrutamiento activos.

- **Uso diario** · [Guía en español](docs/content/es/start/home.md) · [CLI locales y modelos](docs/content/es/models/local.md)
- **Despliegue y API** · [Instalación e inicio](docs/content/es/start/install.md) · [Referencia API](docs/API.md) · [Architecture](ARCHITECTURE.md)
- **Contribuir** · [Contributing](CONTRIBUTING.md) · [Governance](GOVERNANCE.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Support](SUPPORT.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Toda la documentación](docs/README.md)

## Ayuda y contribuciones

[Informar de un error](https://github.com/mateaix/mateone/issues/new?template=bug_report.yml) · [Proponer una función](https://github.com/mateaix/mateone/issues/new?template=feature_request.yml) · [Avisar de vulnerabilidades en privado](SECURITY.md)

Indica el sistema, el modo, los pasos y el resultado esperado. Elimina claves, rutas privadas y código. Para empezar a contribuir, reproduce un problema de instalación y documenta la comprobación en [las cinco guías](docs/README.md).

MateOne se distribuye bajo licencia [Apache 2.0](LICENSE) (consulta [NOTICE](NOTICE)).
