# Instalación e inicio

Si tu equipo te dio una dirección, ábrela directamente. Para una prueba personal puedes iniciar los servicios con Docker.

[App de escritorio](desktop.md) · [GitHub](https://github.com/mateaix/mateone) · [Releases](https://github.com/mateaix/mateone/releases) (Acceso público no disponible)

## Inicia los servicios

Instala Docker con Compose y abre la terminal en la raíz del repositorio, junto a `docker-compose.yml`.

```bash
docker compose up --build -d
docker compose ps
```

Cuando estén activos la base de datos, Java, Rust y la web, abre [MateOne](http://127.0.0.1:3000). Crea una cuenta o inicia sesión y busca los proveedores de modelos en Ajustes.

Si solo usas Docker, elige Solo servidor en Ajustes.

![Inicia sesión con tu cuenta o continúa en modo local](../../../public/screens/es-login.png)

> Usa la configuración inicial en una red de desarrollo de confianza. Cambia las credenciales antes de exponer servicios. Los contenedores no montan tus proyectos ni descargan modelos automáticamente.

Si usas solo Docker, elige Solo servidor. Ver el formulario confirma que se cargó la web. Envía un mensaje corto sin adjuntos para comprobar también que el modelo responde.

## Conecta un proyecto local

Comprueba si la aplicación de escritorio ya inició el motor. Si no, instala Rust y ejecuta este comando desde la raíz. Deja la terminal abierta.

```bash
cd rust
cargo run -p mateone-cli -- daemon --bridge-port 8081 --runtime-port 8082 --relay-port 8083 --mcp-port 8084
```

Selecciona el modo híbrido o local. El motor usa los puertos 8081–8084 de 127.0.0.1 y los contenedores usan 4900–4903.

## Detén y reanuda

Usa `docker compose stop` para parar y `docker compose start` para continuar. Para detener el motor manual, pulsa Ctrl + C en su terminal.
