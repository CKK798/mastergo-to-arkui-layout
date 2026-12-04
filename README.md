# MasterGo → ArkUI Layout

将指定的 MasterGo 画板转为可追溯的布局 DSL 和切图，并按需在 HarmonyOS 项目中实现 ArkUI 布局。这个 Codex Skill 适用于 MasterGo MCP 不可用、但可通过浏览器查看设计稿的情况，也支持从已有的区域交付目录继续实施。

## 能做什么

- **设计交付** 记录所选文件、页面、图层和设计状态，提取可核验的标注和可导出的切图，附上素材清单及缺口说明。
- **ArkUI 实施** 支持局部对齐、保留原功能重绘视图，以及新建布局。修改已有页面时，沿用原路由、业务数据、状态绑定和事件触发条件。
- **独立验证** 分别记录视觉对齐、资源引用、构建结果和设备交互回归。设备或素材不可用时，标注待验证项。

## 安装

需要可使用技能和浏览器的 Codex 环境，以及有权查看的 MasterGo 设计稿。实施及构建还需要目标 HarmonyOS 项目和对应的 DevEco Studio 或 SDK。私有仓库的使用者需先获得仓库访问权限。

在目标项目根目录运行，可让该项目发现技能。

```bash
git clone https://github.com/CKK798/mastergo-to-arkui-layout.git .agents/skills/mastergo-to-arkui-layout
```

需要在多个项目使用时，可把完整技能目录放到 `~/.agents/skills/mastergo-to-arkui-layout`。安装后在 Codex 中打开目标项目，并通过 `$mastergo-to-arkui-layout` 调用。若技能未出现在选择器中，可重启 Codex。 [Codex 技能加载说明](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills)

## 快速使用

**只导出设计交付物**

```text
使用 $mastergo-to-arkui-layout 处理我附上的 MasterGo 图层链接。
导出该分组下的搜索输入态和空结果画板，只交付布局 DSL、切图和切图清单。
```

**对齐已有 ArkUI 页面**

```text
使用 $mastergo-to-arkui-layout，按所附画板对齐当前 HarmonyOS 项目的商城搜索页。
请先确认画板范围，再定位现有入口和对应组件。确认实施方式后做局部对齐，保留原有搜索、筛选和返回行为。
```

提供图层链接、画板名称或圈选截图有助于定位。若分组包含多个候选版本或状态，请指定要采用的画板。若已拿到交付包，也可以直接提供含 `design.dsl.json` 的区域目录。

## 工作流程

| 阶段 | 交付或确认项 |
| --- | --- |
| 1. 确认设计范围 | 核对文件、页面、图层和画板状态。多候选时确认选区。 |
| 2. 导出 DSL 和切图 | 保存标注、可用切图及证据缺口。只导出时可在此结束。 |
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
        └── media/            # 按可用性导出的独立切图
```

实际采用的切图应复制到消费它的模块资源目录。例如，商品模块的通用图片可放在 `feature/catalog/src/main/resources/base/media/`，页面通过 `$r('app.media.ic_catalog_search_empty')` 引用打包资源。整页设计导出可用于视觉对照。

设计稿受登录、权限或导出限制时，可提供有权使用的截图和素材。交付物会注明估算属性、缺少的资源以及因环境受限而无法实测的环节。

## 仓库导航

- [SKILL.md](SKILL.md) · 技能入口和完整执行流程
- [区域交付格式](references/design-artifacts.md) · DSL、证据和切图规范
- [ArkUI 实施与验证](references/arkui-layout.md) · 页面映射、交互基线和验证要求
- [Codex 技能元数据](agents/openai.yaml) · 技能展示与调用配置
