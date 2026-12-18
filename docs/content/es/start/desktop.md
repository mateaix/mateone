# Abre un proyecto en tu ordenador

Para los modelos del equipo basta el navegador. La aplicación de escritorio permite usar archivos locales, Git y Codex. Comprueba si el motor ya está activo antes de iniciarlo.

## Dónde descargar

[GitHub · Código fuente](https://github.com/mateai/mateone) · [GitHub Releases · Versiones](https://github.com/mateai/mateone/releases)

Descarga el paquete que corresponda a tu sistema y procesador, y verifica el hash con `SHA256SUMS.txt`:

| Sistema y CPU | Paquete | Nota del primer inicio |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` (`aarch64`) | Arrastra a Aplicaciones; en versiones preliminares sin notarizar ejecuta una vez `xattr -dr com.apple.quarantine /Applications/MateOne.app` |
| macOS (Intel) | `.dmg` (`x86_64`) | Misma indicación para versiones preliminares sin notarizar |
| Windows (64 bits) | `.exe` (NSIS / `.msi`) | Si aparece SmartScreen en compilaciones sin firma, elige **Más información → Ejecutar de todas formas** |
| Linux (64 bits) | `.deb` / `.AppImage` (`x86_64`) | Instala `.deb` en Debian/Ubuntu o da permiso de ejecución al `.AppImage` |

Si tienes el código fuente, también puedes seguir los pasos inferiores o usar `mateone start --open`.

## Primer inicio

Para uso individual basta con pulsar **Omitir inicio de sesión (Modo local)**: no requiere Java ni base de datos, y podrás usar archivos locales, 15 CLI, Ollama/Magpie, memoria local y tareas Cron en segundo plano.

Para usar tu cuenta del equipo, revisa la dirección del servidor Java en la pantalla de acceso. Los modelos y el servidor Java se instalan aparte.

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
