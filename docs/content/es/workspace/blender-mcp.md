# Crea escenas 3D complejas con Blender y MCP

MateOne admite dos flujos 3D complementarios: **scripts CLI de Blender sin interfaz** para escenas modulares reproducibles, exportación `.blend`/`.glb` y renders por lotes; y **Blender 3D MCP (`uvx blender-mcp`)** para controlar en vivo una ventana abierta de Blender, inspeccionar objetos y ajustar materiales o encuadres.

## Elegir scripts sin interfaz o MCP en vivo

| Objetivo | Opción recomendada | Motivo |
| --- | --- | --- |
| Construir palacios, ciudades o jardines desde cero | CLI de Blender sin interfaz | Scripts `src/*.py` modulares, reproducibles y fáciles de versionar |
| Ajustar visualmente un `.blend` abierto | Blender 3D MCP | Lee y modifica objetos, materiales, luces y vista en tiempo real |
| Entregar renders HD y modelos 3D web | Ambos combinados | CLI para exportación masiva y MCP para retoques finos |

## Instalar y verificar Blender y uvx

Ejecuta estos comandos en la terminal para instalar Blender y comprobar que `blender` y `uvx` responden. Para configurar herramientas CLI locales, consulta [Herramientas locales](../models/local.md).

```bash
brew install --cask blender
blender --version
uvx --version
```

En Windows o Linux, instala Blender desde el sitio oficial y verifica `blender --version`. Si falta `uvx`, instala `uv` y reinicia MateOne.

## Conectar Blender 3D MCP en MateOne

1. Abre **Más → Habilidades y complementos → Herramientas MCP**, busca **Blender** y elige la plantilla integrada **Blender 3D MCP**.
2. Mantén el transporte en `stdio` y el comando en `uvx blender-mcp`.
3. También puedes usar el modo Pegar JSON e importar este bloque exacto:

```json
{
  "mcpServers": {
    "blender": {
      "command": "uvx",
      "args": ["blender-mcp"]
    }
  }
}
```

4. Activa el complemento de [mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) en Blender, abre la barra lateral (`N`) → **BlenderMCP** e inicia el servidor local en el puerto `9876`.
5. En MateOne, pulsa **Probar conexión** y confirma que está en línea. El gateway `:8084/mcp` lo agrega automáticamente para Codex CLI, Claude Code y otros motores.

![Conecta la plantilla integrada Blender 3D MCP desde el panel MCP de MateOne.](../../../public/tutorials/blender/mateone-blender-mcp.png)

## Reconstruir Yuanmingyuan con la app Blender 3D Studio

Abre **Apps → Blender 3D Studio** y pulsa **Usar ahora**. Activa la habilidad integrada `blender-3d-studio` con un flujo de 4 etapas:

1. **Plan maestro de coordenadas**: Crea `PLAN.md` y `scene_spec.json` con unidades métricas, cota del agua y cámaras para evitar colisiones o piezas flotantes.
2. **Scripts modulares `bpy`**: Divide `src/materials.py`, `src/terrain_water.py`, `src/western_palace.py`, `src/chinese_palace.py`, `src/foliage_props.py`, `src/atmosphere.py` y `src/assemble_scene.py`.
3. **Exportación y renders multiángulo**: Guarda `scene/yuanmingyuan.blend`, exporta `exports/yuanmingyuan.glb` y renderiza tres vistas de `1280×720`.
4. **Revisión visual y mejora**: Inspecciona los PNG generados, corrige árboles que tapen cámaras o cielos planos, añade montañas brumosas y vuelve a renderizar.

![Inicia Blender 3D Studio desde el canal de Apps con el flujo de 4 etapas.](../../../public/tutorials/blender/mateone-blender-app.png)

Resultados reales generados dentro de MateOne con Codex CLI y Blender 5.3.1 en el proyecto `Yuanmingyuan3D` tras dos pasadas (escena inicial + atardecer dorado; el GLB se optimizó de 7,75 M a 2,61 M de triángulos con instancing, 16,5 MB):

![Vista aérea de Yuanmingyuan al atardecer dorado con sombras largas, ginkgos de otoño, el lago Fuhai y los pabellones occidentales.](../../../public/tutorials/blender/yuanmingyuan-aerial.png)

![Primer plano de Dashuifa: sol bajo y niebla, reloj barroco de 60 marcas, ciervo de bronce estilizado y chorros de agua con bruma.](../../../public/tutorials/blender/yuanmingyuan-dashuifa.png)

![Isla Pengdao Yaotai en el lago Fuhai: faroles cálidos reflejados en el agua, rocas Taihu escarpadas, ginkgo dorado y puente arqueado.](../../../public/tutorials/blender/yuanmingyuan-fuhai.png)

## Previsualizar renders, girar modelos 3D y proteger Git

Al terminar un turno, abre **Código y terminal → Archivos** en el panel derecho:

- **Renders (`.png`/`.jpg`/`.webp`)**: Vista previa sobre tablero con resolución y zoom 1:1.
- **Modelos 3D (`.glb`/`.gltf`/`.obj`)**: Visor Three.js interactivo con rotación, zoom, malla, alambre y reinicio de cámara.
- **Escenas fuente (`.blend` y binarios)**: Tarjeta con botones **Abrir con app del sistema** y **Mostrar en carpeta**.

Los proyectos gestionados añaden automáticamente `*.blend`, `*.glb`, `*.gltf`, `*.fbx`, `*.obj` y `*.exr` a `.gitignore` para no inflar el historial Git, manteniéndolos visibles en el árbol de archivos.

![Inspecciona los modelos 3D y renders de Yuanmingyuan directamente en MateOne.](../../../public/tutorials/blender/mateone-3d-inspector.png)

## Solución de problemas

- **MCP aparece sin conexión**: Comprueba que Blender esté abierto con el servidor **BlenderMCP** activo en el puerto `9876`. Para renders por lotes basta con el CLI sin interfaz.
- **No se encuentra `uvx` o `blender`**: Revisa `which uvx` y `which blender` en tu terminal y reinicia MateOne para actualizar `PATH`.
- **Errores de API en Blender 5.x**: Pide al agente verificar `blender --version` primero y adaptar los sockets de Principled BSDF y el motor en `src/render_views.py`.
- **El archivo `.glb` pesa demasiado**: Reduce vegetación lejana o activa compresión Draco al exportar, o usa **Abrir con app del sistema** para inspeccionar el `.blend` completo.
