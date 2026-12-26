# Build Complex 3D Scenes with Blender & MCP

MateOne supports two complementary 3D workflows: **headless Blender CLI scripts** for reproducible multi-zone scenes, `.blend`/`.glb` exports, and batch renders; and **Blender 3D MCP (`uvx blender-mcp`)** for live control over an open Blender window to inspect objects, tune shaders, and adjust framing interactively.

## Choose Headless Scripts or Live MCP

| Goal | Recommended path | Why |
| --- | --- | --- |
| Build a complex palace, city, or garden from scratch | Headless Blender CLI | Modular `src/*.py` scripts stay reproducible and version-friendly |
| Tweak an open `.blend` scene visually in real time | Blender 3D MCP | Reads and edits live objects, materials, lights, and viewport |
| Deliver high-res renders plus web 3D models | Both together | Batch renders and GLB exports via CLI; fine edits via MCP |

## Install and Verify Blender & uvx

Run these commands in a terminal to install Blender and verify both `blender` and `uvx`. For local CLI setup basics, see [Local tools](../models/local.md).

```bash
brew install --cask blender
blender --version
uvx --version
```

On Windows or Linux, install Blender from the official site and confirm `blender --version` works in your shell. If `uvx` is missing, install `uv` and restart MateOne.

## Connect Blender 3D MCP in MateOne

1. Open **More → Skills & Plugins → MCP Tools**, search for **Blender**, and pick the built-in **Blender 3D MCP** template.
2. Keep the transport set to `stdio` and the command set to `uvx blender-mcp`.
3. Alternatively, switch to Paste JSON mode and import the exact block below:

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

4. Install and enable the companion Blender add-on from [mcp-for-blender](https://github.com/ahujasid/mcp-for-blender), open the 3D Viewport sidebar (`N`) → **BlenderMCP**, and start the local server on port `9876`.
5. Back in MateOne, run **Test Connection** until it reports online. The `:8084/mcp` gateway automatically aggregates the server for Codex CLI, Claude Code, and other engines.

![Add the built-in Blender 3D MCP template in MateOne's MCP Tools panel.](../../../public/tutorials/blender/mateone-blender-mcp.png)

## Reconstruct Yuanmingyuan with the Blender 3D Studio App

Open **Apps → Blender 3D Studio** and click **Use Now**. It equips the built-in `blender-3d-studio` skill and enforces a 4-stage pipeline for complex compositions:

1. **Masterplan coordinates**: Write `PLAN.md` and `scene_spec.json` with metric axes, water elevation, and camera positions so nothing floats or clips.
2. **Modular bpy scripts**: Split `src/materials.py`, `src/terrain_water.py`, `src/western_palace.py`, `src/chinese_palace.py`, `src/foliage_props.py`, `src/atmosphere.py`, and `src/assemble_scene.py`.
3. **Export and multi-angle renders**: Save `scene/yuanmingyuan.blend`, export interactive `exports/yuanmingyuan.glb`, and render three `1280×720` views.
4. **Visual critique pass**: Inspect the rendered PNGs, fix occluded cameras or flat skies, add atmospheric mountains, and re-render.

![Launch Blender 3D Studio from the Apps channel with the 4-stage pipeline attached.](../../../public/tutorials/blender/mateone-blender-app.png)

Real outputs generated inside MateOne using Codex CLI and Blender 5.3.1 in the `Yuanmingyuan3D` project:

![Aerial overview of Yuanmingyuan at golden sunset with long shadows, autumn ginkgos, Fuhai lake island, and Western Mansion.](../../../public/tutorials/blender/yuanmingyuan-aerial.png)

![Dashuifa close-up with low sunset glow, Baroque 60-tick clock pediment, slender bronze stag, misted fountain jets, and misty hills.](../../../public/tutorials/blender/yuanmingyuan-dashuifa.png)

![Fuhai lake view of Pengdao Yaotai with warm lantern glow reflecting across dusk water, craggy Taihu rocks, golden ginkgo, and marble arch bridge.](../../../public/tutorials/blender/yuanmingyuan-fuhai.png)

## Inspect Renders, Rotate 3D Models, and Protect Git

After each turn finishes, open **Code & Terminal → Files** on the right side:

- **Renders (`.png`/`.jpg`/`.webp`)**: Built-in checkerboard preview with resolution readout and 1:1 zoom toggle.
- **Interactive 3D (`.glb`/`.gltf`/`.obj`)**: Lazy-loaded Three.js viewer with orbit drag, zoom, grid toggle, wireframe toggle, and camera reset.
- **Source scenes (`.blend` and other binaries)**: Clean deliverable card with **Open in system app** and **Reveal in folder** buttons.

Managed projects automatically add `*.blend`, `*.glb`, `*.gltf`, `*.fbx`, `*.obj`, and `*.exr` to `.gitignore` so large binaries never bloat auto-snapshots or Git history, while remaining visible and previewable inside the File Tree.

![Inspect the generated Yuanmingyuan 3D scene and renders directly in MateOne.](../../../public/tutorials/blender/mateone-3d-inspector.png)

## Troubleshooting

- **MCP shows offline or times out**: Confirm Blender is running with the **BlenderMCP** sidebar server active on port `9876`. For unattended batch rendering, prefer headless CLI scripts.
- **`uvx` or `blender` not found**: Check `which uvx` and `which blender` in your shell, then restart MateOne so the runtime picks up the updated `PATH`.
- **Blender 5.x API errors**: Have the agent check `blender --version` first and align Principled BSDF sockets and render engine settings in `src/render_views.py`.
- **Large `.glb` files load slowly**: Ask the agent to decimate distant foliage or enable Draco compression on export, or click **Open in system app** to inspect the full `.blend` directly in Blender.
