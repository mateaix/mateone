# Instalación e inicio

Para uso personal no necesitas Java ni base de datos. Inicia la pila completa con Docker solo cuando tu equipo necesite cuentas compartidas, cuotas y aprobaciones.

[App de escritorio](desktop.md) · [GitHub](https://github.com/mateai/mateone) · [Releases](https://github.com/mateai/mateone/releases)

## Inicia los servicios

### Inicio personal (sin Java, ~15 segundos)

Instala el binario único para ejecutar chat, 15 CLI locales, Ollama, revisión de diferencias Git y tareas Cron en segundo plano directamente en tu equipo:

```bash
curl -fsSL https://raw.githubusercontent.com/mateai/mateone/main/scripts/install.sh | bash
mateone start --open
```

Se abrirá [http://127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local) directamente sin pedir registro.

### Equipo o contenedores (Docker Compose)

Usa imágenes precompiladas para evitar compilar en local (también admite solo `mateone-rust + mateone-web` sin Java):

```bash
cp .env.example .env
docker compose -f docker-compose.prebuilt.yml up -d
```

O compila desde el código fuente en la raíz del repositorio:

```bash
docker compose up --build -d
docker compose ps
```

Cuando estén activos todos los servicios, abre [MateOne](http://127.0.0.1:3000), inicia sesión o haz clic en **Omitir inicio de sesión (Modo local)**.

![Inicia sesión con tu cuenta o continúa en modo local](../../../public/screens/es-login.png)

> Usa la configuración inicial en una red de desarrollo de confianza. Cambia las credenciales antes de exponer servicios. Los contenedores no montan tus proyectos ni descargan modelos automáticamente.

Si solo usas Docker, elige **Solo servidor** en Ajustes y envía un mensaje corto sin adjuntos para comprobar que el modelo responde.

## Conecta un proyecto local

Tanto `mateone start` como la app de escritorio arrancan el motor local automáticamente. Si ejecutas la web en Docker y necesitas abrir carpetas locales, instala Rust y ejecuta esto en la raíz:

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

Selecciona modo híbrido y recarga. Tanto el motor local como los contenedores usan por defecto los puertos **8081–8084**, y `mateone start` comunica al navegador cualquier cambio de puerto automáticamente.

## Detén y reanuda

Pulsa Ctrl + C en la terminal de `mateone start` o del motor manual para detenerlo. En Docker usa `docker compose stop` para parar y `docker compose start` para continuar.
