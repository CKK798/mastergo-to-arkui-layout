# MasterGo Vibe 导出与导入

适用于已确认的单张画板。交付目录结构沿用本技能的 `design.dsl.json`、`切图清单.md` 和 `media/`。使用时保留原有的页面映射、实施方式确认和 ArkUI 验证阶段。

## 导入已有 Vibe 包

需要 Python 3.9+。使用画板的精确图层 ID，可选填页面 ID 进一步校验。输出目录需为新目录。

```text
python scripts/import_vibe_bundle.py "<Vibe 数据包>" --layer "101:20" --page "101:10" --out "<新区域目录>"
python scripts/validate_bundle.py "<新区域目录>" --expected-layer "101:20"
```

转换只复制选定画板在节点树中引用且存在的切图。有整页预览时会保存导出器重建的 SVG。根节点以画板左上角为原点，子节点坐标相对父节点。推断字号标为 `estimated`，缺失属性或资源按证据记录。Vibe 包已过滤隐藏和画板外节点，缺失矢量和其他视觉差异需回到设计稿核对。

## 从本机浏览器导出并转换

需要 Node.js 22+、Python 3.9+ 和 Pillow。用户需通过环境允许的方式准备独立的 Chrome 或 Edge 调试会话，并亲自登录 MasterGo。脚本连接本机回环地址的 CDP 9222，复用对此文件有查看权限的会话。仅用于用户明确授权的本机浏览器，导出期间会导航目标 MasterGo 标签页。Node 脚本依赖 MasterGo 设计器的内部接口，接口变化或权限不足时可改用已有交付包，或接回技能原有的浏览器取证流程。

```text
python scripts/export_vibe_artboard.py "<含 page_id 和 layer_id 的 MasterGo 链接>" --vibe-out "<新的 Vibe 中间目录>" --out "<新区域目录>"
python scripts/validate_bundle.py "<新区域目录>" --expected-layer "101:20"
```

此入口支持导出器能识别的顶层画板及分区中的画板。链接指向无法识别的图层时会停止。对于普通子图层或复杂分组，可按已有浏览器流程先确认并获取该范围，或提供相应的交付包。

导出工具源自项目维护者自研的 `mastergo-vibe-export`。仓库中的命令保留了原有选区、模块资源入库、构建与回归规则。
