# Gestión de CLI locales

Codex edita archivos y Claude Code espera una respuesta. Comparamos cinco proyectos de código abierto para gestionar varias CLI locales con MateOne.

- [Orca · Comparar parches](#orca--comparar-parches)
- [T3 Code · Cambiar de dispositivo](#t3-code--cambiar-de-dispositivo)
- [AionUi · Detectar agentes locales](#aionui--detectar-agentes-locales)
- [cmux · Organizar terminales](#cmux--organizar-terminales)
- [Happy · Compartir una sesión](#happy--compartir-una-sesión)
- [MateOne · Repartir tareas](#mateone--repartir-tareas)

Los equipos de agentes integrados en MateOne funcionan sin instalar la aplicación Orca.

Estrellas aproximadas de GitHub al 13 de diciembre de 2026. Comparación basada en documentación y código de MateOne, sin pruebas de rendimiento.

## Orca · Comparar parches

[Orca](https://github.com/stablyai/orca) [★ 179.4k](https://github.com/stablyai/orca/stargazers) permite [probar varias soluciones](https://orca.dev/docs/recipes/parallel-agents) en árboles Git independientes. Ejecuta la misma prueba en cada uno, compara los cambios en el escritorio y comenta las líneas que quieras revisar antes de elegir una rama.

## T3 Code · Cambiar de dispositivo

[T3 Code](https://github.com/pingdotgg/t3code) [★ 99.3k](https://github.com/pingdotgg/t3code/stargazers) usa las CLI que ya tienen sesión iniciada. El ordenador, el navegador y el móvil comparten conversaciones al conectarse al mismo servidor.

Puedes aprobar un paso desde el móvil o pasar una tarea de Claude a Codex.

## AionUi · Detectar agentes locales

[AionUi](https://github.com/iOfficeAI/AionUi) [★ 34.8k](https://github.com/iOfficeAI/AionUi/stargazers) detecta herramientas instaladas como Claude Code y Codex. Permite sesiones paralelas con contextos independientes.

El líder reparte tareas y los miembros comparten resultados mediante un buzón y un tablero común.

## cmux · Organizar terminales

[cmux](https://github.com/manaflow-ai/cmux) [★ 29.2k](https://github.com/manaflow-ai/cmux/stargazers) muestra ramas, carpetas, puertos y avisos en la barra lateral de macOS. Salta desde una notificación al terminal que solicita tu intervención.

Puedes separar los miembros de Claude Code en paneles. Comprueba las carpetas antes de editar en paralelo.

## Happy · Compartir una sesión

[Happy](https://github.com/slopus/happy) [★ 25.1k](https://github.com/slopus/happy/stargazers) permite invitar a un compañero a la misma sesión. Ambos pueden observar y dirigir al agente desde sus dispositivos.

Para obtener parches independientes, usa sesiones y árboles de trabajo separados.

## MateOne · Repartir tareas

Verifica las rutas y el acceso de las [CLI locales](../models/local.md). Asigna un motor y permisos a cada asistente. Antes de editar en paralelo, asigna árboles distintos en el [equipo](../workspace/orca.md).

![Elige una plantilla y comprueba las funciones.](../../../public/screens/es-orca.png)

Un miembro corrige el temporizador y otro escribe la prueba. Borra Informe al inicio y Presupuesto a los seis segundos. Recupera Informe a los nueve. Presupuesto debe seguir disponible hasta los dieciséis. Comprueba los informes y repite la prueba sobre la versión corregida. [Conecta Magpie](../models/local.md#conectar-magpie) por separado para usar sus modelos.
