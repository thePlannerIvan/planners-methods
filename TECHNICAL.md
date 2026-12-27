# Methods 技术说明

[返回使用指南](README.md)

## 5 类默认页型与建议复审周期

`wiki/` 保持扁平目录，按相对链接互连；5 类之外允许按需新增小写 kebab-case 类型：

| `type` | 放什么 | `domain` 与建议 `stale_after` |
| --- | --- | --- |
| `method` | 跨项目复用的单点分析框架或策略工具 | 通常留空；12 个月 |
| `recipe` | 提案或汇报的整体叙事推进节奏 | 通常留空；12 个月 |
| `expression` | 单页或局部多页的商业呈现规律（常配 `applies_to: [bypage]`） | 通常留空；12 个月 |
| `platform` | 平台生态机制与一线投放实操体感 | 推荐填 `domain`（如 `[小红书]`）；3–6 个月 |
| `category` | 单个核心品类的消费决策与渠道规律（单品牌留在 `cases/`） | 推荐填 `domain`（如 `[运动户外]`）；6–12 个月 |

完整提炼原则、写作底线与过期复审流程见 [references/schema-and-extraction.md](references/schema-and-extraction.md)，统一术语见 [GLOSSARY.md](GLOSSARY.md)。

## 极简 Frontmatter 格式

```yaml
# wiki/<slug>.md
---
type: method                    # 必填（不可为 case）：method | recipe | expression | platform | category
domain: []                      # platform / category 推荐填写，通用页留空
title: 页面标题                  # 推荐（缺省取 H1）
status: active                  # active | draft | superseded | archived
authority: human                # human（人工确认保护） | synthesized（模型草稿）
applies_to: [proposal, bypage]  # 可选：下游按场景预筛
tags: [品类升级, 定位诊断]         # 可选：检索标签
sources:                        # 推荐：对应 cases/*.md 路径
  - cases/sample-case.md
last_verified: 2026-12-01       # 可选
stale_after: 2027-06-01         # 可选
---
```

> 配置查找顺序：`--wiki-dir <dir>` → `PLANNERS_METHODS_DIR` → `~/.config/planners-methods/config.json`。架构决策见 `docs/adr/`。

## 单入口 CLI 速查（`scripts/methods.mjs`）

stdout 默认输出 JSON（加 `--text` 输出文本），stderr 输出诊断；退出码：`0` 成功、`1` 校验有硬错、`2` 参数或运行异常。

```bash
# 1. 初始化与挂载
node scripts/methods.mjs init ~/my-methods-wiki --name "My Working Methods" --use --source-root ~/projects
node scripts/methods.mjs use ~/my-methods-wiki
node scripts/methods.mjs config --text

# 2. 扫描历史项目与抽取正文（.md/.txt/.html/.pptx/.docx/.pdf）
node scripts/methods.mjs scan --only-pending --text
node scripts/methods.mjs extract path/to/deck.pptx --text

# 3. 先看目录选页（主入口，支持 --type / --domain / --applies-to / --optional）
node scripts/methods.mjs list --wiki-dir examples/starter-bundle --text
node scripts/methods.mjs list --applies-to bypage --optional --text

# 4. 辅助查词与多跳追溯（平台/品类页需命中元数据才上榜，默认展开前 5 条邻页）
node scripts/methods.mjs query "品类升级" --wiki-dir examples/starter-bundle --text
node scripts/methods.mjs query "种草" --domain 小红书 --wiki-dir examples/starter-bundle --text

# 5. 统一校验与生成离线阅读页
node scripts/methods.mjs check --text
node scripts/methods.mjs render --text

# 查看完整帮助
node scripts/methods.mjs --help
node scripts/methods.mjs <command> --help
```

## 目录结构与测试

```text
planners-methods/
├── SKILL.md                             # Agent 入口指南与五分支流程
├── GLOSSARY.md                          # 领域词表
├── package.json                         # Node >= 20，零 npm 依赖
├── references/schema-and-extraction.md  # 完整协议、提炼原则、写作规范与复审流程
├── scripts/                             # 单入口 CLI（methods.mjs）与零依赖模块（lib/）
├── assets/                              # 离线阅读页样式、交互脚本与通用界面样式变量
├── examples/starter-bundle/             # 脱敏教学示例库（1 案例 + 3 方法页 + 1 反思便签）
├── evals/                               # 黑盒回归与文档卫生测试（npm test）
├── docs/adr/                            # 架构决策记录（ADR 0001..0003）
└── LICENSE / NOTICE / TRADEMARK.md / COMMERCIAL.md
```

```bash
npm test              # 运行全部黑盒回归与文档卫生测试
npm run check:example # 校验内置脱敏示例库
```

## 兼容入口

已有逐页撰写流程可继续使用 [Bypage](https://github.com/thePlannerIvan/planners-bypage)。

## English Summary

Planners Methods is an open-source, zero-dependency personal working-method wiki engine inspired by Karpathy's LLM Wiki workflow with minimal, forgiving Markdown frontmatter conventions. It keeps the public engine completely separate from your private Markdown bundle, distills historical projects into 5 starter types (`method`, `recipe`, `expression`, `platform`, `category`), protects human-verified judgements (`authority: human`) with expiry co-review, routes primarily via a compact catalog (`list` / `index.md`) backed by domain-gated auxiliary `query`, and compiles a self-contained offline HTML viewer.
