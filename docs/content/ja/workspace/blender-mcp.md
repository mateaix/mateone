# Blender 3D と MCP で複雑な 3D シーンを作る

MateOne は 2 つの 3D ワークフローを使い分けられます。ゼロから建築群や庭園を再現して `.blend` / `.glb` と複数アングルの画像を書き出すなら **ヘッドレス Blender CLI**、開いている Blender 画面をリアルタイムに操作・微調整するなら **Blender 3D MCP（`uvx blender-mcp`）** が適しています。

## ヘッドレス実行とライブ MCP の使い分け

| 目的 | 推奨方式 | 理由 |
| --- | --- | --- |
| 宮殿・都市・庭園をゼロから構築 | ヘッドレス Blender CLI | `src/*.py` のモジュール構成で再現性と履歴管理が高い |
| 開いている `.blend` を確認しながら調整 | Blender 3D MCP | 現在のオブジェクト・材質・ライト・視点を即座に操作できる |
| 高解像度レンダと Web 3D の両方を納品 | 両方を併用 | CLI で一括書き出し、MCP で細部を対話的に仕上げる |

## Blender と uvx をインストールして確認

ターミナルで以下のコマンドを実行し、`blender` と `uvx` が使えることを確認します。ローカル CLI の基本設定は[ローカルツール](../models/local.md)を参照してください。

```bash
brew install --cask blender
blender --version
uvx --version
```

Windows や Linux では公式サイトから Blender を導入し、`blender --version` が通ることを確認してください。`uvx` が無い場合は `uv` を入れてから MateOne を再起動します。

## MateOne で Blender 3D MCP を接続する

1. **その他 → スキルとプラグイン → MCP ツール** を開き、**Blender** を検索して **Blender 3D MCP** テンプレートを選択します。
2. 転送方式は `stdio`、コマンドは `uvx blender-mcp` のまま追加します。
3. JSON 貼り付けモードで以下の設定を直接読み込むこともできます。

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

4. Blender 側に [mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) のアドオンを有効化し、3D ビューのサイドバー（`N`）→ **BlenderMCP** からローカルサーバー（既定ポート `9876`）を起動します。
5. MateOne で接続テストを実行し、オンライン表示を確認します。`:8084/mcp` ゲートウェイに自動集約され、Codex CLI や Claude Code からそのまま利用できます。

![MateOne の MCP ツール画面から Blender 3D MCP テンプレートを追加します。](../../../public/tutorials/blender/mateone-blender-mcp.png)

## Blender 3D アプリで円明園を再現する

**アプリ → Blender 3D 创作**（Blender 3D Studio）を開いて「すぐ使う」をクリックします。組み込みの `blender-3d-studio` スキルにより、次の 4 段階で制作が進みます。

1. **座標と全体計画**：`PLAN.md` と `scene_spec.json` にメートル座標・水面標高・カメラ位置を先に定義し、めり込みや浮きを防ぎます。
2. **モジュール分割**：`src/materials.py`、`src/terrain_water.py`、`src/western_palace.py`、`src/chinese_palace.py`、`src/foliage_props.py`、`src/atmosphere.py`、`src/assemble_scene.py` に分割します。
3. **書き出しと多視点レンダ**：`scene/yuanmingyuan.blend` と操作可能な `exports/yuanmingyuan.glb` を出力し、`1280×720` の画像を 3 枚生成します。
4. **画像確認と改善**：出力 PNG を確認し、遮蔽した樹木や平坦な空を自動修正して再レンダリングします。

![アプリ一覧から Blender 3D Studio を選び、4 段階のワークフローで開始します。](../../../public/tutorials/blender/mateone-blender-app.png)

MateOne 上で Codex CLI と Blender 5.3.1 を使って実際に生成した `Yuanmingyuan3D` の出力例です。

2 ラウンド（初期生成＋黄金の夕景ブラッシュアップ）で出力した実測画像です。GPU インスタンシングにより GLB は 775 万→261 万三角面（16.5 MB）に最適化されています。

![円明園の俯瞰図：黄金の夕陽と長い影、秋のイチョウ、正大光明殿、福海の蓬島瑶台、西洋楼エリア。](../../../public/tutorials/blender/yuanmingyuan-aerial.png)

![大水法の近景：夕陽と遠山の霞、バロック様式の時計破風、細身のブロンズ鹿、水煙を伴う噴水。](../../../public/tutorials/blender/yuanmingyuan-dashuifa.png)

![福海の蓬島瑶台：暖色の宮灯が映る水面、切り立った太湖石、イチョウと大理石の太鼓橋。](../../../public/tutorials/blender/yuanmingyuan-fuhai.png)

## 画像・3D モデルのプレビューと Git 容量の保護

生成後、右側の **コードとターミナル → ファイル** タブを開くと次を直接確認できます。

- **レンダリング画像（`.png`/`.jpg`/`.webp`）**：解像度表示と等倍切替付きでプレビュー。
- **3D モデル（`.glb`/`.gltf`/`.obj`）**：Three.js で回転・拡大縮小・グリッド・ワイヤーフレーム・視点リセットに対応。
- **元データ（`.blend` 等）**：**既定アプリで開く** と **フォルダで表示** の専用カードを表示。

管理プロジェクトの `.gitignore` には `*.blend`、`*.glb`、`*.gltf`、`*.fbx`、`*.obj`、`*.exr` が自動追加されるため、Git スナップショットが肥大化せず、ファイルツリーからのプレビューはそのまま維持されます。

![MateOne の右側インスペクターで 3D モデルとレンダ画像を直接確認します。](../../../public/tutorials/blender/mateone-3d-inspector.png)

## トラブルシューティング

- **MCP がオフラインになる**：Blender が起動しており **BlenderMCP** が `9876` 番ポートで待機しているか確認します。一括書き出しだけならヘッドレス CLI で動作します。
- **`uvx` / `blender` が見つからない**：シェルで `which uvx` と `which blender` を確認し、MateOne を再起動して `PATH` を反映します。
- **Blender 5.x の API エラー**：先に `blender --version` を確認させ、Principled BSDF のソケット名やレンダエンジン設定を `src/render_views.py` に合わせます。
- **`.glb` が重く表示が遅い**：遠景の樹木を間引くか Draco 圧縮を有効にして再出力するか、**既定アプリで開く** で Blender 本体の `.blend` を確認します。
