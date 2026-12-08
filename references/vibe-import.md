# MasterGo Vibe 导出与导入

使用本机 CDP 读取已确认的单张画板，或把已有 Vibe 包转为区域交付包。交付包沿用 `design.dsl.json`、`切图清单.md` 和 `media/`。如有重建预览，会另存为 `references/vibe-preview.svg`。

## 检查 MasterGo 链接

只读检查需要 Python 3.9+、Node.js 22+，以及当前运行环境可访问且获得授权的本机 CDP 会话。浏览器可见的标签页和 CDP 可附加的目标是两种状态。先用用户或环境已提供的调试参数检查已有会话，未提供参数时探测回环地址 `127.0.0.1:9222`。

```text
python scripts/export_vibe_artboard.py "<MasterGo 文件、页面或画板链接>" --check
```

指定已授权会话的端口，或指定该浏览器的用户数据根目录来读取它自己的 `DevToolsActivePort`，两种方式选一。用户数据根目录是包含该文件的目录。后一种方式使用浏览器 WebSocket，适用于浏览器已启用其内置远程调试且仅提供 WebSocket 的会话。

```text
python scripts/export_vibe_artboard.py "<MasterGo 链接>" --check --cdp-port 9333
python scripts/export_vibe_artboard.py "<MasterGo 链接>" --check --cdp-user-data-dir "<已授权浏览器的用户数据根目录>"
```

分享短链接先在有查看权限的浏览器中打开，取得最终的 `https://mastergo.com/file/<ID>` 链接再检查。

- `READY` 表示已找到指定画板。记录画板名称、图层 ID、尺寸后可继续。
- `SELECTION_REQUIRED` 会列出当前文件的页面，或指定页面中可读的画板。把用户选定的页面和图层 ID 用于后续导出。
- `TARGET_NOT_OPEN` 表示本次 CDP 已能列出目标，但这个文件不在该会话中。核对设计稿打开的浏览器实例和用户数据目录。用户可在已授权会话手动打开链接，或允许导出时使用 `--open`。
- `CDP_UNAVAILABLE` 表示调试连接未能建立或读取目标。检查 `phase`、`transport`、`port` 和 `detail`。若该端口或用户数据目录未经确认，先核对配置。若出现调试授权窗口，由用户在浏览器中处理，再按同一参数重试。沙盒终端返回 `EACCES` 或 `EPERM` 时，使用当前环境允许的本机只读执行方式复查。主机返回 `ECONNREFUSED` 表示所选端口拒绝连接。若已有实例已获调试授权且用户数据根目录有 `DevToolsActivePort`，用 `--cdp-user-data-dir` 复查。以上状态无法说明普通浏览器有没有打开该文件。
- `NODE_UNSUPPORTED` 表示需要 Node.js 22 或更新版本。`LOGIN_REQUIRED` 和 `ACCESS_DENIED` 分别提示登录和查看权限。编辑器数据还不可读时会报告 `EDITOR_NOT_READY`。
- `PAGE_NOT_READY` 表示目标页面尚未就绪。可在调试浏览器里切到该页面。`PAGE_NOT_FOUND` 和 `LAYER_NOT_ARTBOARD` 表示要核对链接、页面或画板范围。

检查仅读取已经打开的标签页，输出一行 JSON。可读取选区或候选时返回 `0`，无法连接或读取时返回 `1`，参数有误时返回 `2`。检查过程不会创建输出目录或导航标签页。

如果设计稿已在普通 Chrome 或 Edge 中打开且没有调试端点，先说明这次检查的状态。支持该功能的浏览器可由用户通过 `chrome://inspect/#remote-debugging` 或 `edge://inspect` 的远程调试页面授权现有实例，再对该用户数据根目录运行检查。另一种方式是经用户同意另开一个独立调试实例。保持浏览器原有登录数据和设置，由用户完成调试授权。用户已选择浏览器取证、调试被拒绝，或恢复 CDP 仍不可行时，说明阻塞与可取得的证据范围，再从现有授权标签页取证或使用本地导出包。 [Chrome 现有会话调试](https://developer.chrome.com/docs/devtools/agents/get-started/configuration) · [Edge 现有会话调试](https://learn.microsoft.com/en-us/microsoft-edge/web-ai/devtools-mcp-server#auto-connect-to-a-running-edge-instance)

## 从本机浏览器导出

完整导出另外需要 Pillow。已有会话通过检查后，复用检查时的 `--cdp-port` 或 `--cdp-user-data-dir`。仅在用户选择独立实例且尚未启动时，使用专用用户数据目录和本机回环地址。请用户在该实例登录 MasterGo，并确认文件查看权限。 [Chrome 调试会话说明](https://developer.chrome.com/blog/remote-debugging-port)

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
