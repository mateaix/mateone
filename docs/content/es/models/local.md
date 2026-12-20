# Codex y modelos locales

Usa los ajustes de CLI para cualquiera de las **30 herramientas locales** (16 con pool ACP: Codex, Claude Code, Gemini, Kimi, Aider, Copilot, Goose, Kiro, Augment, Kilo, Crush, Vibe, OpenHands, Rovo Dev, Roo Code, Plandex y más), con filtro Solo ACP, detección automática de modelo, pruebas en lote y envío nativo de imágenes. Usa la importación local para servidores de modelos.

## Usa tu sesión de Codex

**Más → Modelos y Pool → Pares CLI locales** → Codex → **En chat**

Ejecuta los comandos en tu terminal. Si hace falta, inicia sesión con `codex login`.

```bash
codex --version
codex login status
```

Vuelve a explorar las CLI locales. Activa Codex en el chat y selecciona Auth CLI nativa.

![Auto conserva el modelo predeterminado de Codex.](../../../public/screens/es-cli.webp)

Para localizar el ejecutable usa `command -v codex` o `where.exe codex` en Windows. Introduce su ruta y vuelve a explorar.

## Usa GPT-6.3 Astra

Si el modelo predeterminado de Codex es `gpt-6.3-astra`, cambia cualquier selección anterior a Auto. Elige Codex CLI en un chat nuevo y prueba con una consulta de solo lectura.

![Revisa la herramienta y el modo de autenticación.](../../../public/screens/es-native.webp)

`codex -m gpt-6.3-astra` solo afecta a esa sesión de terminal.

## Importa un modelo local

Carga el modelo en Ollama o LM Studio. Abre la importación local y revisa dirección y cantidad antes de importar.

![En el ejemplo hay un modelo en Ollama.](../../../public/screens/es-local.webp)

Puertos habituales de Magpie, Ollama, LM Studio y llama.cpp: 3425, 11434, 1234 y 8088. Con Docker también se detectan automáticamente Ollama y LM Studio del anfitrión. Si aparece desconectado, inicia el servicio. Si hay cero modelos, carga uno y repite. Guardar la fuente en la cuenta requiere acceso al servidor.

En el equipo que aloja el servicio, ejecuta la consulta correspondiente. Los ejemplos usan puertos predeterminados. Una lista vacía indica que el servicio respondió sin devolver modelos.

```bash
# Ollama
curl -fsS http://127.0.0.1:11434/api/tags

# LM Studio
curl -fsS http://127.0.0.1:1234/v1/models
```

Si la lista aparece en la terminal pero no en la aplicación, revisa la URL del puente en [Conexión](../start/settings.md).

## Conectar Magpie

Abre Magpie y activa un modelo. En Proveedores, importa Magpie desde las aplicaciones locales. Si ya aparece, sincroniza los modelos y prueba uno en un chat nuevo. La URL compatible con OpenAI es `http://127.0.0.1:3425/v1`. Ajusta el puerto y las credenciales si hace falta. Comprueba si la ruta usa la nube antes de enviar código. Instala las CLI aparte.

[Magpie · Conectar Magpie](https://usemagpie.ai/docs/integrate)
