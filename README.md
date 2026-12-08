# MasterGo → ArkUI Layout

将指定的 MasterGo 画板转为可追溯的布局 DSL 和切图，并按需在 HarmonyOS 项目中实现 ArkUI 布局。这个 Agent Skill 适用于 MasterGo MCP 不可用、但可通过浏览器查看设计稿的情况，也支持从已有的区域交付目录继续实施。

## 能做什么

- **设计交付** 记录所选文件、页面、图层和设计状态，提取可核验的标注和可导出的切图，附上素材清单及缺口说明。
- **ArkUI 实施** 支持局部对齐、保留原功能重绘视图，以及组件化新建布局。修改已有页面时沿用原模块的组织与交互契约；新建或从零重生成时按轻量 MVVM 提供可替换的数据和事件接入点。
- **独立验证** 分别记录视觉对齐、资源引用、构建结果和设备交互回归。设备或素材不可用时，标注待验证项。

## 安装

准备支持 Agent Skills 的工具。直接从 MasterGo 导出时，优先复用用户已授权的本机 CDP 会话。可指定回环端口，或用已有实例的用户数据根目录读取 `DevToolsActivePort`。无法恢复 CDP 时，可说明原因并通过已有浏览器标签页取证。修改 ArkUI 布局需要能读写目标 HarmonyOS 项目，构建和设备回归使用该项目实际配置的 DevEco 工具链。使用已有区域交付包时，可以直接跳过浏览器导出。

在目标项目根目录克隆仓库，并将完整技能目录放到所用工具的技能路径。私有仓库的使用者需先取得仓库访问权限。

| 工具 | 项目级安装路径 |
| --- | --- |
| Codex | `.agents/skills/mastergo-to-arkui-layout/` |
| Claude Code | `.claude/skills/mastergo-to-arkui-layout/` |
| GitHub Copilot（VS Code） | `.github/skills/mastergo-to-arkui-layout/` |
| Cursor | `.cursor/skills/mastergo-to-arkui-layout/` |

以 Codex 的项目级目录为例。使用其他工具时，把目标路径替换为对应表项。

```bash
git clone --branch v1.0.0 --single-branch https://github.com/CKK798/mastergo-to-arkui-layout.git .agents/skills/mastergo-to-arkui-layout
```

安装后，从工具的技能选择器调用 `mastergo-to-arkui-layout`，也可在请求中直接指定技能名。查看 [Codex](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills)、[Claude Code](https://code.claude.com/docs/en/skills)、[GitHub Copilot](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference) 和 [Cursor](https://cursor.com/changelog/2-4) 的 Agent Skills 说明。

技能结构兼容上述工具。现有端到端使用记录来自 Codex，其他工具的浏览器导出、构建和设备回归取决于其运行环境与权限。

## 快速使用

**只导出设计交付物**

```text
使用 mastergo-to-arkui-layout 技能处理我附上的 MasterGo 画板链接。
请先报告选中的画板，然后只交付 DSL、切图和切图清单。
```

**对齐已有 ArkUI 页面**

```text
使用 mastergo-to-arkui-layout 技能，按所附画板对齐当前 HarmonyOS 项目的商城搜索页。
请在原页面入口做局部对齐，保留已有的搜索、筛选和返回行为。
```

**接续已有交付包**

```text
使用 mastergo-to-arkui-layout 技能，从我提供的 Vibe 包导入图层 101:20，交付 DSL 和切图。
```

也可以提供包含 `design.dsl.json` 的区域目录来继续实施。分组里有多个候选版本或状态时，技能会列出候选画板供选择。

## 工作流程

```mermaid
flowchart TD
    A["提供 MasterGo 链接、Vibe 包或区域包"]
    A --> B["1. 确认画板和设计状态"]
    B --> C{"2. 交付包来源"}
    C -->|MasterGo 链接| D{"CDP 能读取目标画板？"}
    D -->|已就绪| E["精确采集并先给画板摘要"]
    D -->|需要授权| F["确认新开调试会话或标签页"]
    F -->|连接成功| E
    F -->|跳过或失败| G["有查看权限的浏览器取证，或接收本地离线包"]
    E --> H["生成 DSL、切图、清单及可用预览"]
    G --> H
    C -->|Vibe 包| H
    C -->|区域包| I["校验选区、DSL 和素材"]
    H --> I
    I -->|有结构或引用错误| J["修正后校验"]
    J --> I
    I -->|仅导出| K["交付区域包及缺口"]
    I -->|实施布局| L["3. 定位真实入口，确认对齐、重绘或新建"]
    L --> M["4. 实施 ArkUI 布局"]
    M --> N["5. 验证视觉、构建和原有交互"]
    N --> O["6. 已有页面按确认清理闲置资源"]
```

| 阶段 | 交付或确认项 |
| --- | --- |
| 1. 确认设计范围 | 核对文件、页面、图层和画板状态。多候选时确认选区。 |
| 2. 导出 DSL 和切图 | 保存标注、可用切图及证据缺口。只导出时可在此结束。 |
| 3. 确认实施方式 | 从实际路由定位页面，确认局部对齐、重绘视图或新建布局。 |
| 4. 实施布局 | 复用项目组件和设计资源，按消费模块归档应用使用的切图。 |
| 5. 验证 | 核对视觉、构建和设备交互，记录构建配置及待验证项。 |
| 6. 清理 | 对本次替换或导入的应用资源扫描引用，列出候选，获确认后删除。 |

## 交付物与资源归档

默认把交付包放在目标 HarmonyOS 项目的同级目录。导出或导入时传 `--project-root "<项目绝对根路径>" --region "<区域名>"`，路径格式为 `<项目目录名>_DSL_Icon/<区域名>/`。用户指定其他目录时传 `--out`。浏览器取证可先运行路径解析工具。 [交付路径](references/design-artifacts.md#交付路径)

```text
Workspace/
├── example-app/
└── example-app_DSL_Icon/
    └── mall-search/
        ├── design.dsl.json    # 设计来源、画板状态、布局和属性证据
        ├── 切图清单.md        # 素材来源、用途、尺寸及缺口
        └── media/            # 按可用性导出的独立切图
```

实际采用的切图应复制到消费它的模块资源目录。例如，商品模块的通用图片可放在 `feature/catalog/src/main/resources/base/media/`，页面通过 `$r('app.media.ic_catalog_search_empty')` 引用打包资源。整页设计导出可用于视觉对照。

设计稿受登录、权限或导出限制时，可提供有权使用的截图和素材。交付物会注明估算属性、缺少的资源以及因环境受限而无法实测的环节。

## 离线校验

使用 Python 3.9+ 运行以下命令。没有已确认的选区 ID 时可省略 `--expected-layer`。

```bash
python scripts/validate_bundle.py "/path/to/region" --expected-layer "101:20"
```

退出码 `0` 表示校验通过，`1` 表示存在估算或资料缺口，`2` 表示结构、选区或文件引用存在错误。校验器只读取本地交付包。

## 离线 UI 摘要

使用已有区域交付包时，可按图层 ID 查看尺寸、样式、坐标基准和证据缺口。摘要只读取本地 DSL，通过标准输出提供 Markdown。

```bash
python scripts/summarize_bundle.py "/path/to/region" --layer "101:20" --max-depth 3 --max-nodes 30
```

省略 `--layer` 时会概览整个区域。布局和资源的最终核对仍以完整 DSL 和设计证据为准。

## 进阶用法

能执行本地命令的 Agent 可以使用 [MasterGo Vibe 导出与导入](references/vibe-import.md) 中的命令行入口，连接用户已登录并授权使用的本机浏览器，按链接中的图层 ID 导出单张画板。已经拥有 Vibe 数据包时，可直接离线转换为本技能的 DSL 与切图清单。两种入口均可接续原有 ArkUI 流程。

## 仓库导航

- [SKILL.md](SKILL.md) · 技能入口和完整执行流程
- [区域交付格式](references/design-artifacts.md) · DSL、证据和切图规范
- [ArkUI 实施与验证](references/arkui-layout.md) · 页面映射、交互基线和验证要求
- [离线校验器](scripts/validate_bundle.py) · 检查交付包的结构、选区和切图文件
- [离线 UI 摘要工具](scripts/summarize_bundle.py) · 按图层查看现有交付包
- [可选的 Codex 技能元数据](agents/openai.yaml) · 技能展示与调用配置
