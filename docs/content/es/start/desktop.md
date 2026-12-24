# Abre un proyecto en tu ordenador

Para los modelos del equipo basta el navegador. La aplicación de escritorio permite usar archivos locales, Git y Codex. Comprueba si el motor ya está activo antes de iniciarlo.

## Dónde descargar

[GitHub · Código fuente](https://github.com/mateaix/mateone) · [GitHub Releases · Versiones](https://github.com/mateaix/mateone/releases) · [Gitee Releases · Espejo](https://gitee.com/mateos/mateone/releases)

Descarga el paquete que corresponda a tu sistema y procesador, y verifica el hash con `SHA256SUMS.txt`:

| Sistema y CPU | Paquete | Nota del primer inicio |
| --- | --- | --- |
| macOS (Apple Silicon) | `.dmg` (`aarch64`) | Firmado con Developer ID y notarizado por Apple; arrastra MateOne a Aplicaciones. |
| macOS (Intel) | `.dmg` (`x86_64`) | Firmado con Developer ID y notarizado por Apple; arrastra MateOne a Aplicaciones. |
| Windows (64 bits) | `.exe` (NSIS) | Abre el instalador y comprueba `SHA256SUMS.txt`. |
| Linux (64 bits) | `.deb` / `.rpm` (`x86_64`) | Instala `.deb` con `apt` en Debian/Ubuntu o `.rpm` con `dnf` en Fedora/RHEL. |

**¿Falta el instalador o no reconoces al editor?** Detén la instalación y revisa la versión y la arquitectura. Prueba la [versión web desde el código fuente](install.md) o compila la aplicación de escritorio como se indica abajo.

Desde `v0.2.0`, **Ajustes → General y apariencia → Actualizaciones de escritorio** ofrece actualizaciones automáticas firmadas con Ed25519 desde GitHub Releases con respaldo en Gitee. Si vienes de `v0.1.0`, instala la última versión `v0.2.x` encima una vez; la configuración y `~/.mateone/` se conservan.

## Primer inicio

Para uso individual basta con pulsar **Omitir inicio de sesión (Modo local)**: no requiere Java ni base de datos, y podrás usar archivos locales, 30 CLI (16 ACP), Ollama/Magpie, memoria local y tareas Cron en segundo plano.

Para usar tu cuenta del equipo, revisa la dirección del servidor Java en la pantalla de acceso. Los modelos y el servidor Java se instalan aparte.

![Revisa los servicios locales en Ajustes.](../../../public/screens/es-settings.webp)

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
