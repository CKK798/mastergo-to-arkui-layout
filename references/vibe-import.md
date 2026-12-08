# MasterGo Vibe 导出与导入

使用本机 CDP 读取已确认的单张画板，或把已有 Vibe 包转为区域交付包。交付包沿用 `design.dsl.json`、`切图清单.md` 和 `media/`。如有重建预览，会另存为 `references/vibe-preview.svg`。

## 检查 MasterGo 链接

只读检查需要 Python 3.9+、Node.js 22+，以及可从当前运行环境访问的本机 CDP 调试会话。

```text
python scripts/export_vibe_artboard.py "<MasterGo 文件、页面或画板链接>" --check
```

分享短链接先在有查看权限的浏览器中打开，取得最终的 `https://mastergo.com/file/<ID>` 链接再检查。

- `READY` 表示已找到指定画板。记录画板名称、图层 ID、尺寸后可继续。
- `SELECTION_REQUIRED` 会列出当前文件的页面，或指定页面中可读的画板。把用户选定的页面和图层 ID 用于后续导出。
- `TARGET_NOT_OPEN` 表示调试浏览器中没有这个文件。用户可在已授权的浏览器中打开链接，或允许导出时使用 `--open` 打开新标签页。
- `NODE_UNSUPPORTED` 表示需要升级 Node.js。`CDP_UNAVAILABLE`、`LOGIN_REQUIRED`、`ACCESS_DENIED` 分别提示检查调试会话、登录和查看权限。浏览器未能显示可识别的登录或权限提示时，会报告 `EDITOR_NOT_READY`。
- `PAGE_NOT_READY` 表示目标页面尚未就绪。可在调试浏览器里切到该页面。`PAGE_NOT_FOUND` 和 `LAYER_NOT_ARTBOARD` 表示要核对链接、页面或画板范围。

检查仅读取已经打开的标签页，输出一行 JSON。可读取选区或候选时返回 `0`，无法连接或读取时返回 `1`，参数有误时返回 `2`。检查过程不会创建输出目录或导航标签页。

## 从本机浏览器导出

完整导出另外需要 Pillow。先按本机环境允许的方式启动独立的 Chrome 或 Edge 调试会话，使用专用浏览器数据目录和本机回环地址上的 `9222` 端口。请用户在该会话中登录 MasterGo，并确认对目标文件有查看权限。 [Chrome 调试会话说明](https://developer.chrome.com/blog/remote-debugging-port)

例如，Windows PowerShell 可以用以下参数启动已安装的 Chrome 或 Edge。将占位内容替换为该浏览器的可执行文件路径。

```powershell
& "<Chrome 或 Edge 可执行文件路径>" --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 "--user-data-dir=$env:LOCALAPPDATA\MasterGo-CDP"
```

```text
python scripts/export_vibe_artboard.py "<含 page_id 和 layer_id 的 MasterGo 链接>" --vibe-out "<新的 Vibe 中间目录>" --project-root "<HarmonyOS 项目绝对根路径>" --region "<区域名>"
python scripts/validate_bundle.py "<新区域目录>" --expected-layer "101:20"
```

脚本按 [交付路径](design-artifacts.md#交付路径) 将最终包写入项目同级的 `_DSL_Icon` 目录。用户指定其他最终目录时，使用 `--out "<新区域目录>"`。`--vibe-out` 只用于中间文件，须和最终目录分开。

导出只处理已确认的单张画板。已有就绪页面时直接复用，必要时会导航目标标签页。用户同意在调试会话里新开标签页时，可在导出命令加 `--open`。导出会尽早输出画板摘要，随后输出采集、素材、Vibe 构建和导入的耗时。局部层级或复杂分组可使用浏览器可见功能确认并取证。设计器接口或权限使 CDP 无法访问时，也可从已有区域包接续。

如果 Agent 在云端运行，用户可以在有授权浏览器的电脑执行上述命令，再提供区域目录。此路径只需要把最终区域包交给 Agent。

## 导入已有 Vibe 包

离线导入只需要 Python 3.9+。按画板精确 ID 导入，可用 `--page` 进一步校验页面。输出目录须为新目录。也可用 `--out "<新区域目录>"` 指定用户选择的位置。

```text
python scripts/import_vibe_bundle.py "<Vibe 数据包>" --layer "101:20" --page "101:10" --project-root "<HarmonyOS 项目绝对根路径>" --region "<区域名>"
python scripts/validate_bundle.py "<新区域目录>" --expected-layer "101:20"
```

旧混合包可能只在 `otherBoards` 记录组件画板摘要。有原始数据时，把 `raw/pages/` 和可用的 `assets/` 复制到一个新目录，再执行下面的重建命令，并把新目录交给导入器。重建会复用已有图片清单及素材。缺少素材时校验会记录具体缺口。缺少原始节点数据时，重新导出指定画板。

```text
node tools/mastergo-vibe/mg-build-vibe.mjs --all-boards "--out=<新 Vibe 目录>"
```

区域包只复制目标画板实际引用且存在的素材。根节点以画板左上角为原点，子节点坐标相对父节点。通用采集限制写入 `limitations`，具体缺图、缺失或推断的属性由校验器报告为 `partial`。 [区域交付格式](design-artifacts.md)

导出工具源自项目维护者自研的 `mastergo-vibe-export`。
