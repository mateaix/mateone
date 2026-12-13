# Abre un proyecto en tu ordenador

Para los modelos del equipo basta el navegador. La aplicación de escritorio permite usar archivos locales, Git y Codex. Comprueba si el motor ya está activo antes de iniciarlo.

## Dónde descargar

[GitHub · Código fuente](https://github.com/mateaix/mateone) · [GitHub Releases · Versiones](https://github.com/mateaix/mateone/releases)

Las dos direcciones públicas devuelven 404. No se pudo verificar ningún instalador público. Si tu equipo te dio un paquete, elige el de tu sistema y procesador. También puedes usar el código fuente.

## Primer inicio

Para usar tu cuenta, revisa el servidor Java en la pantalla de acceso. Para probar herramientas locales, continúa sin iniciar sesión. Los modelos y el servidor Java se instalan por separado.

![Revisa los servicios locales en Ajustes.](../../../public/screens/es-settings.png)

Elige el modo híbrido para combinar tu cuenta con archivos locales. Abre un chat, elige una carpeta y escribe `/files`. Consulta [Codex](../models/local.md) o [Solución de problemas](../support/help.md).

## Ejecuta desde el código fuente

Instala Node.js, npm, Rust y los [requisitos de Tauri](https://v2.tauri.app/start/prerequisites/). Ejecuta los comandos en la raíz del repositorio.

```bash
npm --prefix apps/web ci
npm --prefix apps/desktop install
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli
```

Tras compilar el motor, usa los comandos para tu sistema.

**macOS / Linux**

```bash
target=$(rustc -vV | sed -n 's/^host: //p')
mkdir -p apps/desktop/src-tauri/binaries
cp rust/target/release/mateone "apps/desktop/src-tauri/binaries/mateone-$target"
npm --prefix apps/desktop run dev
```

**Windows PowerShell**

```powershell
$target = (rustc -vV | Select-String '^host: ').Line.Substring(6)
New-Item -ItemType Directory -Force -Path apps/desktop/src-tauri/binaries
Copy-Item rust/target/release/mateone.exe "apps/desktop/src-tauri/binaries/mateone-$target.exe"
npm --prefix apps/desktop run dev
```

La aplicación inicia el servidor web. Deja libre el puerto 5173. Para crear el paquete ejecuta `npm --prefix apps/desktop run build` y revisa `apps/desktop/src-tauri/target/release/bundle/`.

[Crear instaladores](../engineering/packaging.md) · [Arquitectura](../engineering/architecture.md) · [Datos locales](../engineering/storage.md)
