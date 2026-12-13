# Conecta GPT-6.3 Astra por API

Comprueba el ID en el [catálogo de OpenAI](https://developers.openai.com/api/docs/models). Si prefieres usar tu sesión de Codex, abre [Herramientas locales](local.md).

## Elige el proveedor

Pulsa Añadir proveedor y busca OpenAI. Selecciona el servicio que emitió tu clave.

![OpenAI y Azure tienen configuraciones diferentes.](../../../public/screens/es-presets.png)

Usa el nombre OpenAI API y comprueba el dominio antes de escribir la clave.

![Introduce la clave solo en el campo API Key.](../../../public/screens/es-provider.png)

## Confirma el protocolo

Para OpenAI directo conserva `https://api.openai.com/v1` y `openai-responses`. No añadas `/responses` al final.

![En una pasarela de equipo respeta la ruta indicada.](../../../public/screens/es-protocol.png)

Usa `openai-chat` para `/chat/completions`, `openai-responses` para `/responses`, `anthropic` para Messages y `google-genai` para Google GenAI.

## Prueba y guarda

Prueba la conexión, revisa el protocolo detectado y el número de modelos. Deja desactivado el acceso remoto para uso privado. Guarda y selecciona `gpt-6.3-astra` en una conversación nueva.

![Ejemplo con un modelo detectado. Comprueba también el envío.](../../../public/screens/es-probe.png)

Si el servicio no ofrece una lista, confirma el ID y [añádelo manualmente](manage.md).

## Importa un archivo

Elige un JSON o pega este ejemplo. Introduce tu propia clave después, al editar la conexión.

```json
{
  "name": "OpenAI API",
  "protocolType": "openai-responses",
  "baseUrl": "https://api.openai.com/v1",
  "models": [
    "gpt-6.3-astra"
  ],
  "shareEnabled": false
}
```

![Revisa la dirección y los permisos antes de confirmar.](../../../public/screens/es-file.png)

Para varias fuentes usa una matriz. Si se interrumpe la importación, comprueba cuáles se guardaron antes de repetir.
