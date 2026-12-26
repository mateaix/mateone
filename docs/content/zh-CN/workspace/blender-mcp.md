# 用 Blender 3D 与 MCP 完成复杂建模

MateOne 支持两条互补的 3D 创作路径：**无头 Blender CLI 脚本**适合从零生成建筑群、导出 `.blend`/`.glb` 与批量多机位渲染；**Blender 3D MCP（`uvx blender-mcp`）**适合实时连接打开中的 Blender 窗口，逐条检查场景对象、调整材质灯光和微调视角。

## 选择无头脚本还是实时 MCP

| 场景需求 | 推荐方式 | 说明 |
| --- | --- | --- |
| 从零搭建复杂古建、城市或园林 | Blender 无头 CLI | 模块化编写 `src/*.py`，结果可复现、易版本追溯 |
| 在已有 `.blend` 窗口中边看边调 | Blender 3D MCP | 通过 MCP 实时读写当前场景、材质、灯光和视口 |
| 交付多机位高清图与网页 3D 模型 | 两者配合 | 无头批量出图与导出 GLB，MCP 负责细部交互精修 |

## 安装并检查 Blender 与 uvx

在终端执行以下命令安装 Blender 并确认 `blender` 与 `uvx` 可用。本机如未安装 CLI 工具，先参考[本机工具](../models/local.md)完成基础接入。

```bash
brew install --cask blender
blender --version
uvx --version
```

Windows 或 Linux 用户可从 Blender 官网下载对应安装包，确保终端能直接运行 `blender --version`。若 `uvx` 不可用，可先安装 `uv` 包管理器，再重启 MateOne。

## 在 MateOne 接入 Blender 3D 建模 MCP

1. 打开 **更多 → 技能与插件 → MCP 工具**，搜索 **Blender**，找到内置模板 **Blender 3D 建模 MCP**。
2. 点击接入后保持传输方式为 `stdio`，启动命令为 `uvx blender-mcp`。
3. 也可以切换到「粘贴 JSON」模式，直接导入以下标准配置：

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

4. 在 Blender 端安装并启用配套的 `blender-mcp` 插件（来自官方仓库 [mcp-for-blender](https://github.com/ahujasid/mcp-for-blender)），打开 3D 视口侧栏（`N` 键）→ **BlenderMCP**，点击 **Connect to Claude / Start Server**，默认监听本地 `9876` 端口。
5. 回到 MateOne 的 MCP 列表，点击「测试连接」并确认状态在线；随后 `:8084/mcp` 网关会自动聚合该服务，供 Codex CLI、Claude Code 等引擎直接调用。

![在 MateOne 的 MCP 工具页一键接入 Blender 3D 建模 MCP 模板。](../../../public/tutorials/blender/mateone-blender-mcp.png)

## 使用 Blender 3D 创作应用完成圆明园复原

打开 **应用 → Blender 3D 创作**，点击「一键使用」。该应用内置 `blender-3d-studio` 技能，按 4 阶段工程化流程推进复杂构图：

1. **规划坐标系**：先产出 `PLAN.md` 与 `scene_spec.json`，锁定米制坐标、水面标高与机位，避免建筑穿模或悬空。
2. **模块化建模**：拆分 `src/materials.py`、`src/terrain_water.py`、`src/western_palace.py`、`src/chinese_palace.py`、`src/foliage_props.py`、`src/atmosphere.py` 与 `src/assemble_scene.py`，避免单文件堆砌。
3. **导出与多机位渲染**：保存 `scene/yuanmingyuan.blend`、导出可交互 `exports/yuanmingyuan.glb`，并渲染 3 张 `1280×720` 效果图。
4. **看图审片精修**：回读渲染图检查遮挡、光线与轮廓，自动补齐远山雾效并清掉挡镜头树冠后重渲染。

![在应用频道选择「Blender 3D 创作」，直接携带 4 阶段建模规范进入对话。](../../../public/tutorials/blender/mateone-blender-app.png)

以下是 MateOne 调用 Codex CLI 与 Blender 5.3.1 在真实 `Yuanmingyuan3D` 项目中经过两轮（首版构建 + 黄金夕阳审片精修）生成的 3 张实测成品图（最终 GLB 经 GPU 实例化优化，从 775 万降至 261 万三角面，16.5 MB）：

![圆明园全景鸟瞰：黄金落日长阴影、西岸正大光明殿、福海蓬岛瑶台与北岸西洋楼群，点缀秋季金黄银杏。](../../../public/tutorials/blender/yuanmingyuan-aerial.png)

![西洋楼大水法特写：黄金夕阳与远山暮色、巴洛克 60 刻度钟表山花、修长铜鹿雕塑与水雾喷泉涟漪。](../../../public/tutorials/blender/yuanmingyuan-dashuifa.png)

![福海蓬岛瑶台：格栅窗内暖金宫灯倒映暮色水面、峻峭太湖叠石、汉白玉拱桥与金黄银杏。](../../../public/tutorials/blender/yuanmingyuan-fuhai.png)

## 在工作台直接看图、转 3D 模型与保护 Git 体积

对话结束后，既可以直接点击回复里的文件链接胶囊（如「大水法特写」「WebGL 交互模型」），也可以打开右侧 **代码与终端 → 文件** 面板查看：

- **渲染图（`.png`/`.jpg`/`.webp`）**：直接显示分辨率与棋盘格预览，支持原尺寸切换。
- **交互 3D 模型（`.glb`/`.gltf`/`.obj`）**：内置 Three.js 视口，支持拖拽旋转、缩放、切换网格和线框、重置视角。
- **工程源文件（`.blend` 等大文件）**：显示文件类型卡片，提供「用系统应用打开」和「在访达中显示」。

托管项目的默认 `.gitignore` 会自动排除 `*.blend`、`*.glb`、`*.gltf`、`*.fbx`、`*.obj`、`*.exr` 等大体积二进制资产，避免拖垮自动快照和 Git 仓库体积；同时右侧文件树仍能正常列出并预览这些成品。

![在 MateOne 右侧检查面板直接预览圆明园 3D 模型与渲染图。](../../../public/tutorials/blender/mateone-3d-inspector.png)

## 常见问题排查

- **MCP 显示未连接或端口超时**：确认 Blender 窗口已打开且侧栏 **BlenderMCP** 服务正在监听 `9876` 端口；若只需批量出图，可以直接走无头 CLI，不必依赖弹窗连接。
- **找不到 `uvx` 或 `blender`**：在终端运行 `which uvx`、`which blender` 核对路径，重启 MateOne 桌面端或本地守护进程以继承最新 `PATH`。
- **Blender 5.x 渲染报错**：新版已调整部分材质与引擎接口，建议让智能体先运行 `blender --version` 再生成脚本，并在 `src/render_views.py` 里使用适配当前版本的引擎与 Principled BSDF 参数。
- **`.glb` 文件较大或加载偏慢**：可让智能体在导出时启用网格减面或 Draco 压缩，或在右侧通过「用系统应用打开」直接用 Blender 查看高模源文件。
