# Conexión y apariencia

Abre Ajustes abajo a la izquierda para elegir idioma, tema y modo de ejecución, ya sea uso personal sin Java o conexión a un servidor de equipo.

![Ajustes generales · Apariencia y modo de conexión](../../../public/screens/es-settings.webp)

## Elige un modo

- **Local (sin Java):** ideal para uso individual (`mateone start --open` o `/chat?mode=local` entran directamente). Chat, 30 CLI locales, Ollama/Magpie, diferencias Git, memoria local, compañeros y tareas Cron en segundo plano funcionan en tu equipo sin telemetría.
- **Híbrido:** combina cuentas del equipo y aprobaciones con archivos y CLI de tu ordenador.
- **Solo servidor:** usa únicamente servicios del equipo; el servidor remoto no accede directamente a tus carpetas locales.

| Capacidad | Local (sin Java) | Híbrido / Servidor de equipo |
| --- | --- | --- |
| Chat, Arena y debate de consenso | Incluido | Incluido |
| Archivos locales, `/diff` y 30 CLI | Incluido | Incluido (Híbrido) |
| Compañeros, memoria local y tareas Cron | Incluido (`~/.mateone/`) | Incluido (compartido) |
| Cuentas, cuotas compartidas y aprobaciones | — | Incluido |

Envía primero texto sin adjuntos y luego abre una carpeta con `/files`. Si solo falla la carpeta, revisa el motor local antes de tocar las credenciales.

Si las pruebas dan resultados diferentes, [consulta la ayuda](../support/help.md).

## Comprueba el destino

Una CLI local puede llamar a la nube. Antes de adjuntar archivos o diferencias, revisa la dirección del modelo y la cuenta de la CLI. Para trabajar sin conexión, descarga antes los pesos y verifica que no salgan peticiones externas.

## Ajusta la lectura

Al abrir MateOne por primera vez se detecta automáticamente el idioma del navegador, y puedes cambiar entre los 5 idiomas cuando quieras. También puedes elegir modo claro, oscuro, High Contrast Dark, Midnight OLED o del sistema. Desde el botón de lectura en la barra superior ajustas el tamaño del texto (`90%–125%` con `⌘-` / `⌘+` / `⌘0`) y el estilo de las burbujas (Relleno, Borde o Mínimo); en el menú Más personalizas la navegación lateral y en Monitor ves el mapa de actividad de 12 semanas. Esta guía guarda sus preferencias por separado.

**¿Por qué cambió el idioma al reiniciar?** Una preferencia más reciente de Runtime puede sustituir la del navegador. Conecta el Runtime correcto, vuelve a elegir el idioma y abre el mismo espacio.

## Entornos integrados

En Ajustes → General y apariencia → Entornos integrados puedes revisar disponibilidad, versión y ruta de `Node.js`, `Python 3`, `uv / uvx`, `Git` y `Blender 3D` sin abrir la terminal.

- **Instalación en un clic:** en macOS (`brew`) y Windows (`winget`) basta pulsar **Instalar** junto al entorno que falte; si no hay gestor de paquetes, se ofrece el enlace oficial de descarga.
- **Instalación directa en proyectos:** si un proyecto requiere `node`, `python3` o `blender` al iniciarse, la barra de ejecución muestra el botón **Instalar** y vuelve a comprobar automáticamente al terminar.
