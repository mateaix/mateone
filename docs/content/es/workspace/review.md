# Revisa cambios

Necesitas el motor local y un repositorio Git con cambios pendientes.

## Confirma la carpeta

Selecciona la raíz y compara `/diff` con `git status --short`. Los archivos sin seguimiento pueden faltar en las diferencias.

![Alterna entre los cambios preparados y sin preparar.](../../../public/screens/es-diff.webp)

## Solicita la revisión

> Al seleccionar `/review` se envían de inmediato los **cambios sin preparar**, incluso si ves la pestaña de cambios preparados. Para revisar estos últimos, inspecciona `git diff --cached` y pega solo las líneas necesarias sin datos sensibles en un mensaje normal.

Descarta secretos y datos privados antes de usar `/review`. Para un solo archivo, selecciónalo con `@` y pide análisis sin ediciones.

```bash
git status --short
git diff --stat
git diff --cached --stat
```

**Ejemplo** Con `MM undo.ts` hay cambios preparados y sin preparar. `?? undo.test.ts` aún no se sigue en Git. Revisa el contenido de la prueba y adjúntala por separado.

## Verifica los hallazgos

Pide el archivo, las condiciones y los pasos de reproducción. Lee el código, ejecuta las pruebas y revisa `/diff` antes de confirmar.

## Comentar líneas del cambio

En Diff, selecciona una línea y usa Mayús + clic para ampliar el intervalo. Guarda la nota con Cmd/Ctrl + Intro. Pásala al cuadro de texto para comprobar la ruta antes de enviarla. Preparar el mensaje de commit no ejecuta Git.
