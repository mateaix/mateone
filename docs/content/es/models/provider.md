# Conectar un proveedor de API

Usa una clave y un ID del mismo proyecto. Sustituye `gpt-6.3-astra` en el ejemplo JSON por un ID disponible para tu cuenta. Las capturas son ilustrativas. Si ya usas Codex, [conecta la CLI](local.md).

## Elige el proveedor

**Más → Modelos y Pool → Añadir proveedor** → OpenAI

Pulsa Añadir proveedor y busca OpenAI. Selecciona el servicio que emitió tu clave.

![OpenAI y Azure tienen configuraciones diferentes.](../../../public/screens/es-presets.webp)

Usa el nombre OpenAI API y comprueba el dominio antes de escribir la clave.

![Introduce la clave solo en el campo API Key.](../../../public/screens/es-provider.webp)

## Confirma el protocolo

Para OpenAI directo conserva `https://api.openai.com/v1` y `openai-responses`. No añadas `/responses` al final.

![En una pasarela de equipo respeta la ruta indicada.](../../../public/screens/es-protocol.webp)

Usa `openai-chat` para `/chat/completions`, `openai-responses` para `/responses`, `anthropic` para Messages y `google-genai` para Google GenAI.

## Prueba y guarda

Prueba la conexión, revisa el protocolo detectado y el número de modelos. Deja desactivado el acceso remoto para uso privado. Guarda y selecciona el ID verificado en una conversación nueva.

![Ejemplo con un modelo detectado. Comprueba también el envío.](../../../public/screens/es-probe.webp)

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

![Revisa la dirección y los permisos antes de confirmar.](../../../public/screens/es-file.webp)

Para varias fuentes usa una matriz. Si se interrumpe la importación, comprueba cuáles se guardaron antes de repetir.

**¿Puedo entrecomillar la opción de compartir?** Usa el booleano JSON `false`. El importador interpreta la cadena no vacía `"false"` como verdadera. Comprueba la opción antes de guardar.
