# Instalación e inicio

Para uso personal no necesitas Java ni base de datos. Inicia la pila completa con Docker solo cuando tu equipo necesite cuentas compartidas, cuotas y aprobaciones.

[App de escritorio](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases)

## Inicia los servicios

### Uso personal desde el código fuente

Instala Git, Make, Rust estable, Node.js 22.12 o superior y npm. Si ya tienes el código, omite los dos comandos siguientes.

```bash
git clone https://github.com/mateaix/mateone.git
cd mateone
```

Ejecuta estos comandos desde la raíz del repositorio.

```bash
npm --prefix apps/web ci
make start
```

Mantén abierta la terminal. Abre [127.0.0.1:5173/chat?mode=local](http://127.0.0.1:5173/chat?mode=local), [conecta un modelo](../models/models.md) y envía «Responde solo OK» sin adjuntos. Una respuesta confirma la conexión. Una CLI local puede enviar consultas y código a la nube.

### Usar una versión publicada

En macOS o Linux (x86_64 o ARM64), comprueba que Releases incluye el archivo de la CLI, `mateone-web-dist.tar.gz` y `SHA256SUMS.txt`. Si están los tres, revisa el instalador y ejecútalo desde la raíz. Si falta alguno, usa el código fuente.

```bash
bash scripts/install.sh && "$HOME/.local/bin/mateone" start --open
```

### Equipo con Docker Compose

Para equipos, ejecuta esta alternativa desde la raíz en una red de desarrollo de confianza. Compose publica puertos de la base de datos y del motor. Cambia las credenciales en `.env` antes de iniciar.

```bash
test -f .env || cp .env.example .env
```

`POSTGRES_PASSWORD` · `MATEONE_JWT_SECRET` · `MATEONE_CRYPTO_KEY`

```bash
docker compose up --build -d
docker compose ps
```

Cuando estén activos todos los servicios, abre [MateOne](http://127.0.0.1:3000), inicia sesión o haz clic en **Omitir inicio de sesión (Modo local)**.

![Inicia sesión con tu cuenta o continúa en modo local](../../../public/screens/es-login.webp)

> Usa la configuración inicial en una red de desarrollo de confianza. Cambia las credenciales antes de exponer servicios. Los contenedores no montan tus proyectos ni descargan modelos automáticamente.

Si solo usas Docker, elige **Solo servidor** en Ajustes y envía un mensaje corto sin adjuntos para comprobar que el modelo responde.

## Conecta un proyecto local

Compose ocupa los puertos `8081–8084`. Para trabajar con un repositorio del equipo anfitrión, detén los contenedores con `docker compose stop` y usa el modo personal. En modo híbrido, aloja el servidor del equipo en otra máquina y usa el motor de escritorio. Comprueba que `/files` muestra el README antes de pedir cambios.

## Detén y reanuda

Pulsa Ctrl + C en la terminal de `mateone start` o del motor manual para detenerlo. En Docker usa `docker compose stop` para parar y `docker compose start` para continuar.

**¿Cómo vuelvo a abrirlo mañana?** Ejecuta de nuevo `make start`. Si cambiaste la interfaz, compílala primero. Make reutiliza `dist/index.html` si existe.

```bash
npm --prefix apps/web run build && make start
```
