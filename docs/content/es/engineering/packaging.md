# Crear instaladores

Usa el mismo sistema y procesador que el equipo de destino. En Mac, prueba primero la aplicación y usa el DMG para instalarla en otro equipo.

## Preparar el entorno

Comprueba Node.js 22.12 o posterior, npm, Rust estable y los [requisitos de Tauri](https://v2.tauri.app/start/prerequisites/). Trabaja desde la raíz del repositorio.

![Elige el formato según el sistema.](../../../public/diagrams/desktop-build.es.png)

[SVG](../../../public/diagrams/desktop-build.es.svg) · [PNG](../../../public/diagrams/desktop-build.es.png)

```bash
node --version
npm --version
rustc -vV
npm --prefix apps/web ci
npm --prefix apps/desktop install
```

Usa el valor host de rustc para ambos ejecutables. Revisa la versión en `apps/desktop/src-tauri/tauri.conf.json`.

## Incluir el motor

mateone-desktop controla la ventana. El ejecutable mateone gestiona Git, archivos y modelos. Ejecuta estos pasos en una sola terminal con las rutas predeterminadas de Cargo. Si falla la compilación, evita copiar una versión anterior.

**macOS / Linux**

```bash
target=$(rustc -vV | sed -n 's/^host: //p')
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli --target "$target" &&
mkdir -p apps/desktop/src-tauri/binaries &&
cp "rust/target/$target/release/mateone" "apps/desktop/src-tauri/binaries/mateone-$target"
```

**Windows PowerShell**

```powershell
$target = (rustc -vV | Select-String '^host: ').Line.Substring(6)
cargo build --release --manifest-path rust/Cargo.toml -p mateone-cli --target $target
if ($LASTEXITCODE -ne 0) { throw "Rust build failed" }
New-Item -ItemType Directory -Force -Path apps/desktop/src-tauri/binaries
Copy-Item "rust/target/$target/release/mateone.exe" "apps/desktop/src-tauri/binaries/mateone-$target.exe"
```

Tauri busca binaries/mateone con el sufijo de la plataforma. Conserva .exe en Windows. Repite este paso cada vez que cambie el motor.

En macOS o Linux comprueba que el binario copiado muestra su versión antes de empaquetarlo.

```bash
"apps/desktop/src-tauri/binaries/mateone-$target" version
```

## Elegir formato

Ejecuta solo el bloque de tu sistema. Tauri compila e incorpora apps/web/dist. Java y la base de datos se instalan aparte.

**macOS**

```bash
npm --prefix apps/desktop run build -- --target "$target" --bundles app,dmg
```

**Windows PowerShell**

```powershell
npm --prefix apps/desktop run build -- --target $target --bundles nsis
```

**Linux**

```bash
npm --prefix apps/desktop run build -- --target "$target" --bundles deb
```

Con `--target` busca en `apps/desktop/src-tauri/target/<target>/release/bundle/`. Abre macos/ y dmg/ en Mac, nsis/ en Windows o deb/ en Linux. Para MSI usa `--bundles msi`.

## Probar antes de distribuir

Instala en un equipo sin servidor de desarrollo ni motor activo. Comprueba los cuatro servicios en Ajustes y prueba `/files`. Crea un chat y vuelve a abrir la aplicación para verificar los [datos locales](storage.md). En un Mac con chip de Apple comprueba también lo siguiente.

```bash
bundle=apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle
file "$bundle"/macos/MateOne.app/Contents/MacOS/*
hdiutil verify "$bundle"/dmg/*.dmg
codesign --verify --deep --strict --verbose=2 "$bundle/macos/MateOne.app"
```

La verificación del DMG no valida la firma de la aplicación. Si falla la firma, revisa el orden de firma y el ejecutable incluido antes de recompilar. Antes de publicar una etiqueta oficial, comprueba tres puntos más:

- **Versiones y lockfile**: Alinea la versión entre `tauri.conf.json`, `apps/desktop/package.json`, `rust/Cargo.toml`, `apps/web/package.json` y `java/pom.xml`, guarda `apps/desktop/package-lock.json` y no cambies `identifier` tras el lanzamiento.
- **Cierre limpio y CLI**: Abre la app desde el lanzador gráfico para confirmar que detecta CLI instaladas con Homebrew/npm y comprueba que al salir no quedan procesos `mateone`.
- Verifica la firma y notarización de macOS o el editor de Windows en un equipo limpio. Si el sistema bloquea el instalador, revisa los archivos y recompila con la firma correcta.

[Tauri · Sidecar](https://v2.tauri.app/develop/sidecar/) · [macOS](https://v2.tauri.app/distribute/sign/macos/) · [Windows](https://v2.tauri.app/distribute/windows-installer/) · [AppImage](https://v2.tauri.app/distribute/appimage/)

## Resolver errores

Si falta el motor, revisa el sufijo y CARGO_TARGET_DIR. Para aislar errores de la interfaz ejecuta `npm --prefix apps/web run build`. Si solo funciona en el equipo de desarrollo, comprueba si reutiliza servicios según la [arquitectura](architecture.md).

## Empaquetado automático, firma y limpieza

Para generar los instaladores oficiales `v0.2.x` de macOS (arm64/x64 firmados con Developer ID), Windows (x64 NSIS) y Linux (x64) con pasos fijos, usa el script unificado. Verifica la versión en los manifiestos, firma el sidecar, `.app` y `.dmg`, genera el manifiesto de actualización firmado con Ed25519 `latest.json` y `release-artifacts/SHA256SUMS.txt` y elimina los archivos temporales y cachés al finalizar. Consulta `apps/desktop/PACKAGING.md` y `apps/desktop/CODESIGNING.md` para configurar certificados y limpieza.

```bash
bash scripts/desktop-release.sh --all
bash scripts/desktop-notarize-macos.sh
bash scripts/desktop-clean.sh
bash scripts/desktop-publish-github.sh --push-tags
```
