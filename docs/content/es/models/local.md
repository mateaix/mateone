# Codex y modelos locales

La CLI permite usar una herramienta de programación. La importación de aplicaciones conecta un servidor de modelos.

## Usa tu sesión de Codex

Ejecuta los comandos en tu terminal. Si hace falta, inicia sesión con `codex login`.

```bash
codex --version
codex login status
```

Vuelve a explorar las CLI locales. Activa Codex en el chat y selecciona Native CLI Auth.

![Auto conserva el modelo predeterminado de Codex.](../../../public/screens/es-cli.png)

Para localizar el ejecutable usa `command -v codex` o `where.exe codex` en Windows. Introduce su ruta y vuelve a explorar.

## Usa GPT-6.3 Astra

Si el modelo predeterminado de Codex es `gpt-6.3-astra`, cambia cualquier selección anterior a Auto. Elige Codex CLI en un chat nuevo y prueba con una consulta de solo lectura.

![Revisa la herramienta y el modo de autenticación.](../../../public/screens/es-native.png)

`codex -m gpt-6.3-astra` solo afecta a esa sesión de terminal.

## Importa un modelo local

Carga el modelo en Ollama o LM Studio. Abre la importación local y revisa dirección y cantidad antes de importar.

![En el ejemplo hay un modelo en Ollama.](../../../public/screens/es-local.png)

Puertos habituales de Magpie, Ollama, LM Studio y llama.cpp: 3425, 11434, 1234 y 8088. Si aparece desconectado, inicia el servicio. Si hay cero modelos, carga uno y repite. Guardar la fuente en la cuenta requiere acceso al servidor.
