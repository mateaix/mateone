# Descubre MateOne

Haz una pregunta, compara respuestas y pide a un agente que revise los cambios de tu proyecto desde el mismo espacio. Para empezar basta un modelo disponible.

![Nueva conversación · Elige el modelo o la CLI bajo el cuadro de texto](../public/screens/es-chat.png)

## Por dónde empezar

- Si tu equipo ya tiene un espacio, inicia sesión y abre una conversación. Si la lista está vacía, [conecta un modelo](#conecta-un-modelo).
- Para probar en tu equipo, [inicia los servicios con Docker](#instalación-e-inicio).
- Si ya usas un agente local, revisa la [conexión](#conexión-y-apariencia).

## Envía tu primer mensaje

Selecciona un modelo, pega este ejemplo y pulsa Intro. Usa Mayús + Intro para insertar una línea.

```text
Se puede deshacer la eliminación de una nota durante 10 segundos. Alguien elimina dos notas seguidas y recarga la página.
Escribe tres pruebas de aceptación. Indica la acción, la respuesta visible y el estado final.
```

Pregunta después cómo mostrar los dos temporizadores. Si tienes otro modelo, [compara las respuestas](#compara-respuestas).

## Explora el espacio

Busca conversaciones en la barra lateral y adjunta contexto en el cuadro central. Arriba a la derecha puedes abrir los archivos y la terminal. Las capturas muestran el modo local sin cuenta ni modelo conectado.

# Instalación e inicio

Si tu equipo te dio una dirección, ábrela directamente. Para una prueba personal puedes iniciar los servicios con Docker.

## Inicia los servicios

Instala Docker con Compose y abre la terminal en la raíz del repositorio, junto a `docker-compose.yml`.

```bash
docker compose up --build -d
docker compose ps
```

Cuando estén activos la base de datos, Java, Rust y la web, abre [MateOne](http://127.0.0.1:3000). Crea una cuenta o inicia sesión y busca los proveedores de modelos en Ajustes.

Si solo usas Docker, elige Solo servidor en Ajustes.

![Inicia sesión con tu cuenta o continúa en modo local](../public/screens/es-login.png)

> Usa la configuración inicial en una red de desarrollo de confianza. Cambia las credenciales antes de exponer servicios. Los contenedores no montan tus proyectos ni descargan modelos automáticamente.

## Conecta un proyecto local

Comprueba si la aplicación de escritorio ya inició el motor. Si no, instala Rust y ejecuta este comando desde la raíz. Deja la terminal abierta.

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

Selecciona el modo híbrido o local. El motor usa los puertos 8081–8084 de 127.0.0.1 y los contenedores usan 4900–4903.

## Detén y reanuda

Usa `docker compose stop` para parar y `docker compose start` para continuar. Para detener el motor manual, pulsa Ctrl + C en su terminal.

# Conexión y apariencia

Abre Ajustes abajo a la izquierda para elegir el idioma, el tema y dónde ejecutar las tareas.

![Ajustes generales · Apariencia y modo de conexión](../public/screens/es-settings.png)

## Elige un modo

- **Híbrido:** combina sesiones compartidas con archivos y herramientas de tu equipo local.
- **Solo servidor:** usa los servicios del equipo. El servidor remoto no ve directamente tus carpetas.
- **Local:** usa modelos o CLI instalados. Algunas funciones compartidas requieren el servidor.

## Comprueba el destino

Una CLI local puede llamar a la nube. Antes de adjuntar archivos o cambios, comprueba la dirección del modelo y la cuenta de la CLI. Para trabajar sin conexión, descarga los modelos y verifica que las herramientas no llamen a servicios externos.

## Ajusta la lectura

Selecciona el modo claro, oscuro o del sistema. Esta guía guarda sus propias preferencias de idioma y apariencia en el navegador.

# Conecta un modelo

Puedes usar un proveedor del equipo, una clave personal o un modelo que ya se ejecute en tu ordenador.

![Proveedores · Elige la fuente a la izquierda y comprueba la conexión a la derecha](../public/screens/es-models.png)

## Cuenta personal o de equipo

1. Abre los proveedores de modelos en Ajustes y elige la fuente del equipo.
2. Para tu propia clave, añade un proveedor e introduce la dirección y la clave en el formulario. No pegues claves en el chat.
3. Prueba la conexión, comprueba que el modelo esté visible y selecciónalo en una conversación nueva.

## Modelos locales

Inicia Ollama o LM Studio y prueba el modelo allí. Revisa el motor y actualiza la lista. También puedes escribir `/connect` y pedir que busque modelos locales.

## CLI de programación

Instala la CLI e inicia sesión en una terminal. Comprueba que aparece en la lista local. La autenticación nativa usa la cuenta de la CLI. Con Bridge, revisa el destino y la facturación.

# Chat y contexto

Adjunta solo los archivos, cambios o recuerdos necesarios para responder a tu pregunta.

## Adjunta un archivo

Elige el proyecto con el botón de carpeta y busca el archivo con `@`. Revisa su etiqueta y excluye claves y archivos de entorno.

## Usa comandos

Escribe `/` y lee la descripción antes de elegir. Algunos comandos se ejecutan al instante y otros preparan un borrador.

![Menú de comandos · Comprueba el tipo de acción](../public/screens/es-palette.png)

- `/files` abre el explorador y `/diff` muestra cambios de Git.
- `/plan` prepara un plan y `/test` ayuda a definir pruebas.
- `/new` abre otra conversación.

## Pide pruebas

Prueba con «Usa solo los dos archivos adjuntos. ¿Qué función genera el error de inicio de sesión? Indica qué información falta».

# Compara respuestas

Envía una pregunta a dos modelos. Cada lado realiza una petición y puede generar un cargo.

## Prepara los dos lados

Activa Arena bajo el cuadro de texto y elige los modelos A y B. Empieza con una tarea de texto para evitar ediciones simultáneas.

![Arena · Selecciona ambos modelos antes de enviar](../public/screens/es-arena.png)

## Evalúa el resultado

Usa el [ejemplo de las notas](#envía-tu-primer-mensaje). ¿Qué nota se recupera? ¿Los tiempos son independientes? ¿Qué ocurre al recargar?

## Continúa la conversación

Adopta la respuesta más clara y pide una tabla de estados. Si falla un lado, comprueba sus permisos y cuota antes de repetir.

# Revisa cambios

Necesitas el motor local y un repositorio Git con cambios pendientes.

## Confirma la carpeta

Selecciona la raíz y compara `/diff` con `git status --short`. Los archivos sin seguimiento pueden faltar en las diferencias.

## Solicita la revisión

Descarta secretos y datos privados antes de usar `/review`. Para un solo archivo, selecciónalo con `@` y pide análisis sin ediciones.

## Verifica los hallazgos

Pide el archivo, las condiciones y los pasos de reproducción. Lee el código, ejecuta las pruebas y revisa `/diff` antes de confirmar.

# Agentes y horarios

Guarda instrucciones en un asistente y programa tareas periódicas.

## Crea un asistente

Escribe `/hire` y pide un revisor que detecte requisitos omitidos y enlaces rotos. Revisa su perfil y modelo en la barra lateral y prueba un párrafo.

## Programa una tarea

Con `/task`, indica cuándo, qué fuente usar y qué entregar. Por ejemplo, resume los asuntos pendientes cada lunes. Comprueba el horario, la zona y los permisos en Automatizaciones.

## Prueba una ejecución

Ejecuta ahora y revisa el historial. Pausa la programación antes de modificar las instrucciones o la fuente.

# Flujos y aprobaciones

Guarda tareas repetitivas como flujos. Necesitas acceso al servidor y permisos de ejecución.

## Empieza con un ejemplo

Crea un flujo para las notas de versión. Recopila cambios, revisa omisiones y solicita confirmación humana. Prueba primero con texto de ejemplo.

Edita el JSON en el formulario. El ejemplo ejecuta Rust Audit y Java Audit antes de esperar aprobación en Human Gate. La acción depende de la configuración del nodo.

## Define las dependencias

Puedes revisar redacción y compatibilidad en paralelo. Espera ambos resultados antes de resumir y añade una aprobación antes de acciones que requieran una decisión humana.

## Sigue la ejecución

Elige el flujo guardado y ejecútalo. Lee los resultados antes de aprobar. Si algo falla, comprueba la entrada y los permisos del primer nodo con error.

# Solución de problemas

Identifica si el fallo afecta a la página, al modelo o al acceso a archivos.

## La página no abre

Comprueba el puerto 3000 con `docker compose ps`. Si falla el acceso a la cuenta, revisa `docker compose logs --tail=60 mateone-java`.

## No aparecen modelos

Revisa el modo, el proveedor, la visibilidad y la cuota. Prueba los modelos locales en su aplicación y luego [verifica la conexión](#conecta-un-modelo).

## Faltan archivos locales

Comprueba el puente y el motor en sus puertos predeterminados.

```bash
curl http://127.0.0.1:8081/health
curl http://127.0.0.1:8082/health
```

Si no responde el puerto 8082, [inicia el motor](#conecta-un-proyecto-local). Si ambos responden, revisa la carpeta y los permisos de lectura.

## Comunica un problema

Incluye el sistema, modo, pasos y resultado esperado. Oculta claves, correos, rutas privadas y código en las capturas y registros.
