# MasterGo → ArkUI Layout

将指定的 MasterGo 画板转为可追溯的布局 DSL 和 UI 摘要，按需导出切图或在 HarmonyOS 项目中实现 ArkUI 布局。支持授权的 MasterGo MCP、浏览器和已有区域交付包。

## 能做什么

- **UI 分析与设计交付** 按确认范围获取布局数据，生成可离线查看的 Markdown 摘要，保存可核验的标注、所需切图和证据缺口。
- **ArkUI 实施** 支持局部对齐、保留原功能重绘视图，以及新建布局。修改已有页面时，沿用原路由、业务数据、状态绑定和事件触发条件。
- **独立验证** 分别记录视觉对齐、资源引用、构建结果和设备交互回归。设备或素材不可用时，标注待验证项。

## 安装

准备支持 Agent Skills 的工具。直接从 MasterGo 导出时，可使用已配置并有读取权限的 MasterGo MCP，也可使用有查看权限的浏览器会话。已有交付包可以离线分析。修改 ArkUI 布局需要能读写目标 HarmonyOS 项目，构建和设备回归使用该项目实际配置的 DevEco 工具链。

在目标项目根目录克隆仓库，并将完整技能目录放到所用工具的技能路径。私有仓库的使用者需先取得仓库访问权限。

| 工具 | 项目级安装路径 |
| --- | --- |
| Codex | `.agents/skills/mastergo-to-arkui-layout/` |
| Claude Code | `.claude/skills/mastergo-to-arkui-layout/` |
| GitHub Copilot（VS Code） | `.github/skills/mastergo-to-arkui-layout/` |
| Cursor | `.cursor/skills/mastergo-to-arkui-layout/` |

以 Codex 的项目级目录为例。使用其他工具时，把目标路径替换为对应表项。

```bash
git clone https://github.com/CKK798/mastergo-to-arkui-layout.git .agents/skills/mastergo-to-arkui-layout
```

安装后，从工具的技能选择器调用 `mastergo-to-arkui-layout`，也可在请求中直接指定技能名。查看 [Codex](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills)、[Claude Code](https://code.claude.com/docs/en/skills)、[GitHub Copilot](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference) 和 [Cursor](https://cursor.com/changelog/2-4) 的 Agent Skills 说明。

技能结构兼容上述工具。现有端到端使用记录来自 Codex，其他工具的浏览器导出、构建和设备回归取决于其运行环境与权限。

## 快速使用

**只分析 UI 或导出设计交付物**

```text
使用 mastergo-to-arkui-layout 技能处理我附上的搜索空结果画板链接。
分析图层结构、关键尺寸和样式，只交付 UI 摘要和布局 DSL。
```

需要切图时，在请求中指定画板和所需素材，或要求一起交付该区域的切图及清单。

**对齐已有 ArkUI 页面**

```text
使用 mastergo-to-arkui-layout 技能，按所附画板对齐当前 HarmonyOS 项目的商城搜索页。
请先确认画板范围，再定位现有入口和对应组件。确认实施方式后做局部对齐，保留原有搜索、筛选和返回行为。
```

提供图层链接、画板名称或圈选截图有助于定位。若分组包含多个候选版本或状态，请指定要采用的画板。若已拿到交付包，也可以直接提供含 `design.dsl.json` 的区域目录。

## 工作流程

| 阶段 | 交付或确认项 |
| --- | --- |
| 1. 确认设计范围 | 核对文件、页面、图层和画板状态。多候选时确认选区。 |
| 2. 获取设计数据 | 小范围图层直接读取，复杂区域按确认范围分区提取。交付 DSL，按需生成摘要和切图，并记录证据缺口。 |
| 3. 确认实施方式 | 从实际路由定位页面，确认局部对齐、重绘视图或新建布局。 |
| 4. 实施布局 | 复用项目组件和设计资源，按消费模块归档应用使用的切图。 |
| 5. 验证 | 核对视觉、构建和设备交互，记录构建配置及待验证项。 |
| 6. 清理 | 对本次替换或导入的应用资源扫描引用，列出候选，获确认后删除。 |

## 交付物与资源归档

默认把交付包放在项目根目录的上一级，格式为 `<项目目录名>_DSL_Icon/<区域名>/`。调用时可指定其他输出目录。

```text
Workspace/
├── example-app/
└── example-app_DSL_Icon/
    └── mall-search/
        ├── design.dsl.json    # 设计来源、画板状态、布局和属性证据
        ├── 切图清单.md        # 素材来源、用途、尺寸及缺口
        ├── ui-summary.md     # 可选的 UI 摘要
        ├── raw/              # 可选的原始 MCP JSON
        └── media/            # 按需导出的独立切图
```

实际采用的切图应复制到消费它的模块资源目录。例如，商品模块的通用图片可放在 `feature/catalog/src/main/resources/base/media/`，页面通过 `$r('app.media.ic_catalog_search_empty')` 引用打包资源。整页设计导出可用于视觉对照。

设计稿受登录、权限或导出限制时，可提供有权使用的截图和素材。交付物会注明估算属性、缺少的资源以及因环境受限而无法实测的环节。

## 离线校验与摘要

使用 Python 3.9+ 运行以下命令。没有已确认的选区 ID 时可省略 `--expected-layer`。

```bash
python scripts/validate_bundle.py "/path/to/region" --expected-layer "101:20"
```

退出码 `0` 表示校验通过，`1` 表示存在估算或资料缺口，`2` 表示结构、选区或文件引用存在错误。校验器只读取本地交付包。

已确认画板和状态后，可以生成 Markdown 摘要快速定位设计节点。以下命令将摘要输出到终端。需要保存时可输出为 `ui-summary.md`。

```bash
python scripts/summarize_bundle.py "/path/to/region" --max-depth 3 --max-nodes 30
```

## 仓库导航

- [SKILL.md](SKILL.md) · 技能入口和完整执行流程
- [区域交付格式](references/design-artifacts.md) · DSL、证据和切图规范
- [ArkUI 实施与验证](references/arkui-layout.md) · 页面映射、交互基线和验证要求
- [离线校验器](scripts/validate_bundle.py) · 检查交付包的结构、选区和切图文件
- [UI 摘要工具](scripts/summarize_bundle.py) · 从本地布局 DSL 读取指定节点范围
- [可选的 Codex 技能元数据](agents/openai.yaml) · 技能展示与调用配置
