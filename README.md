# Planners Methods

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-2563eb)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-2F6F4F)](package.json)

**给个人与策略团队打造一座“随实战越用越锋利”的私有工作方法图谱：把散落在历史方案、调研纪要与一线踩坑里的隐性经验，蒸馏成纯净 Markdown 知识包与离线阅读页，写提案时自动召回、遇反例时持续升维，且你的私有方法永远与开源引擎彻底隔离。**

> 作者：阿祖不看 TVC（小红书同名）· [demyth.info](https://demyth.info) · [Lawyif@163.com](mailto:Lawyif@163.com)

---

## 一句话看懂：它帮你做什么

长期做商业策略、营销提案、产品或专业咨询，最值钱的经验往往不在公开教科书里，而在几十份真实项目文档与一线体感里——**怎么解 Brief、怎么拆解业务僵局、平台种草与搜索承接怎么打通、品类价格带博弈有哪些坑、汇报页序怎么排才说服决策层**。直接堆进提示词越写越乱，存成普通笔记又很少真正翻出来用。

**Planners Methods** 基于 **Karpathy LLM Wiki 演进流 + Google OKF 最小知识包协议**，把你的隐性方法沉淀成一套活的知识图谱，同时严格实现**开源方法引擎与私有知识包彻底解耦**——本仓库只分发开源引擎、零依赖 CLI、离线阅读编译器与脱敏教学示例，你自己的真实案例与实战方法独立保存在本地任意目录，绝不泄露进 Skill 仓库：

```text
历史项目目录（Brief / 调研纪要 / 过程稿 / 终版 PPT & PDF）
  → 1. scan / extract 降噪提取：屏蔽媒体缓存与未下载云占位符，Wiki-blind 独立解码单项目底稿（cases/）
  → 2. 5 颗种子活图谱（wiki/）：去项目化蒸馏为 method / recipe / expression / platform / category 互链活页
  → 3. 人机共创与权威锁（authority: human）：亲验判断受锁保护严禁静默覆写，超期或遇实战反例主动共审升维
  → 4. 离线浏览页（wiki-viewer.html）& 目录先路由调用：零外链单文件全景查阅，写方案时供 proposal / bypage 优先通览目录挑页直读
```

- **引擎与私有知识包彻底解耦**：知识包是 100% 纯净无私有锚点的标准 Markdown（随时用 Obsidian / Typora / `planners-note` 直接打开修改），通过 `--wiki-dir` → `PLANNERS_METHODS_DIR` → `~/.config/planners-methods/config.json` 三层优先级自动发现挂载。
- **两层硬分离 + 目录先路由（Catalog-First）**：单项目与单品牌专属经验严格封存在 `cases/`，`wiki/` 止步于 `category`（恪守一核心品类一页）与 `platform`；不造主观数字 `confidence`，直接以 `sources` 真实案例数呈现 `1案样本` / `N案验证`。消费时优先通过 `list`（或 `index.md`）一眼挑出 3–5 篇活页直读全文，彻底规避全文分词误导，并保留带领域/标签准入与 Top 5 邻居收敛的 `query` 作辅助查词。
- **人类权威锁 + 过期鲜度共审**：模型自动蒸馏的初稿标为 `authority: synthesized` 可持续合并改写；经你亲验确认的活页升格为 `authority: human`，严禁任何自动流程静默覆写。同时承认平台与市场会变，到期或遭遇新反例时由门禁主动列队提醒人机拍板：刷新有效、修订升级或双索引退场。

---

## 什么时候选我 vs 选别的 Skill

| 你的当下需求 | 用哪个 Skill | 分工 |
| --- | --- | --- |
| 想把历史项目与实战复盘沉淀成私有工作方法图谱，在日常讨论或写方案时按需查方法、查红线、持续演进 | **本 Skill (`planners-methods`)** | 专注跨项目可迁移的方法引擎、历史项目蒸馏、权威锁共审与离线图谱阅读 |
| 拿着当次项目的 Brief 和调研材料，要先讨论策略方向、排出可编辑的提案主线 | [`planners-proposal`](https://github.com/thePlannerIvan/planners-proposal) | 负责单次提案的策略共创与 Storyline 主线（已安装本 Skill 时可自动可选召回你的策略方法与红线） |
| 已有确认的主线或原始资料，要展开成适合做 PPT 的完整逐页文案与配图 | [`planners-bypage`](https://github.com/thePlannerIvan/planners-bypage) | 负责逐页上屏文案展开与排版交接（已安装本 Skill 时可自动可选召回你的页面表达语法） |
| 想在浏览器里用所见即所得编辑器打开任意 `.md` 改字、划词批注或逐条点选红绿修订 | [`planners-note`](https://github.com/thePlannerIvan/planners-note) | 专注纯净 `.md` 实时协同编辑；也可直接用来审改你的知识包活页 |
| 要为当次提案建立来源台账、或以独立上下文回源核查成稿数字与口径 | [`planners-fact-check`](https://github.com/thePlannerIvan/planners-fact-check) | 负责单次项目的一手事实核查与交付硬门禁（**红线分工**：本 Skill 的方法页只启发思路，绝不替代事实核查） |
| 要对社媒笔记/评论/访谈做定性编码分析，或对结构化表格做定量统计与离线报告 | [`planners-quali-box`](https://github.com/thePlannerIvan/planners-quali-box) / [`planners-quanti-box`](https://github.com/thePlannerIvan/planners-quanti-box) | 负责单次项目的原始一手研究分析；项目复盘后，可将其中可迁移的分析手法回流沉淀进本 Skill |

---

## 30 秒上手与安装

### 通用 Agent 平台（Claude Code / Codex / Antigravity / Cursor，Node.js >= 20，零 npm 依赖）

**安装提示词（直接发给你的 Agent）**：

```text
请帮我安装 planners-methods Skill：使用 npx skills add https://github.com/thePlannerIvan/planners-methods --skill planners-methods -y 安装，装完后帮我运行一次 node scripts/methods.mjs --help 确认环境就绪。
```

或自己手动在终端运行一条命令（零第三方 npm 依赖，开箱即用）：

```bash
npx skills add https://github.com/thePlannerIvan/planners-methods --skill planners-methods -y
```

### 四步跑通你的第一个私有方法库

1. **初始化并绑定你的私有知识包**：为自己选定一个独立本地目录（例如 `~/my-methods-wiki`），运行初始化命令建好 `cases/` + `wiki/` + `inbox/` + 双索引骨架并绑定为当前活动库，可顺带登记历史项目根目录。
2. **把历史方案目录交给 AI 扫描提炼**：让 AI 先做云盘安全降噪盘点（自动屏蔽音视频与缓存，跳过未下载云占位符），按 `process-rich` / `deliverable-led` / `notes-only` 分流精读，先独立解码 `cases/` 再去项目化蒸馏初版 5 种子活图谱。
3. **打开离线 `wiki-viewer.html` 浏览并升格人类权威锁**：一键编译零外链单文件阅读页在浏览器全景审阅、搜索与看双向图谱，和 AI 讨论修正边界后，把经你认可的活页升格为受保护的 `authority: human`。
4. **写方案时目录先路由调用，会后用 `inbox/` 持续沉淀**：日常破题或使用 `planners-proposal` / `planners-bypage` 时优先拉取目录卡片挑选 3–5 篇相关方法与误用红线直读；实战中发现新变体或反例，随手投入 `inbox/`，定期集中吸收与复审过期页。

### 装完怎么对 AI 开口？（直接复制）

**① 初始化与从历史项目建库**：

```text
使用 $planners-methods 在 ~/my-methods-wiki 初始化并绑定我的个人工作方法知识包，先盘点我指定的历史项目目录，全自动提炼出初版案例底稿与去项目化活方法页，跑通 check 校验并编译离线阅读页给我审阅。
```

**② 写方案时按需查方法与误用红线**：

```text
用 $planners-methods 帮我查一下关于「品类升级诊断」和「小红书种草承接」的活方法页、适用作用域与误用红线，再结合我现在这份 Brief 给我三条破题思路。
```

**③ 挑战旧认知、升格权威锁与会后沉淀**：

```text
刚复盘完一个新项目，发现之前那篇关于渠道与内容协同的判断遇到了反例：请用 $planners-methods 调出相关活页和我讨论升维边界，确认后升格为 authority: human 权威锁，顺便把这次实战的新踩坑记录进 inbox/。
```

---

<details>
<summary>开发者说明：5 核心种子、六大领词、OKF 契约、CLI 速查、目录结构与测试（普通用户可忽略）</summary>

### 5 核心种子页型（Seed Types）与宽容涌现

`wiki/` 不预设硬编码子目录，使破题思路、误用红线与页面表达能够按主题自然共置并通过相对链接织图；解析器支持在 5 种子之外按需涌现 lowercase kebab-case 新页型，`check` 仅对单次出现的自定义页型发软提示：

| `type` | 定位与职责 | `domain` 与建议鲜度周期（`stale_after`） |
| --- | --- | --- |
| `method` | 可跨项目灵活调用的单点分析框架或策略工具 | 通常留空（通用）；12 个月 |
| `recipe` | 提案或汇报的叙事推进节奏与多方法串联编排 | 通常留空（通用）；12 个月 |
| `expression` | 单页或局部多页的商业呈现语法（常配 `applies_to: [bypage]`） | 通常留空（通用）；12 个月 |
| `platform` | 高时效平台生态、流量机制与一线运营实操体感 | 推荐填 `domain`（如 `[小红书]`、`[抖音]`）；3–6 个月 |
| `category` | 品类/行业消费决策结构、价格带博弈与渠道认知（单品牌专属留在 `cases/`） | 推荐填 `domain`（如 `[运动户外]`）；6–12 个月 |

### 六大演进领词（6 Leading Words）与 Wiki-blind 蒸馏

每一次解码、蒸馏、反例挑战与同族归并（Meta-Synthesis）由六组正面领词约束（完整规程见 [references/schema-and-extraction.md](references/schema-and-extraction.md)，统一词表见 [GLOSSARY.md](GLOSSARY.md)）：

1. **`De-contextualized`（去语境化）**：单项目客户专名与单品牌经验封存在 `cases/`，`wiki/` 只留跨项目可迁移机制且止步于 `category` / `platform`。
2. **`Practitioner Delta`（一线增量）**：只沉淀失效边界、反直觉取舍与一线暗礁，滤除教科书式泛泛定义。
3. **`Canonical Naming`（规范命名）**：单页聚焦单一主题，使用实践者高频术语并用 `aliases` 收录别名。
4. **`Falsifiable Hypothesis`（可证伪假设）**：写明适用前提与置顶误用红线，以真实 `sources` 条数诚实暴露 `1案样本` / `N案验证`。
5. **`Counterexample Synthesis`（反例驱动升维）**：遇冲突不另开平行页也不粗暴覆盖，而是追问边界升维；4–5 篇同族活页提炼共享母页并双索引退场旧页。
6. **`Argumentative Progression`（论证推进）**：`recipe` 与 `expression` 写清认知推进的逻辑转折与视觉承接，而非静态目录清单。

### OKF 最小 Frontmatter 契约

```yaml
# wiki/<slug>.md 活方法页
---
type: method                    # 必填（严禁为 case）；5 核心种子：method | recipe | expression | platform | category
domain: []                      # 可选；platform / category 推荐必填，通用页留空
title: 页面标题                  # 推荐（缺省回退 H1）
status: active                  # active | draft | superseded | archived
authority: human                # human（权威锁） | synthesized（模型编译草稿）
applies_to: [proposal, bypage]  # 可选：下游精准过滤标签
tags: [品类升级, 定位诊断]         # 可选：自由检索词
sources:                        # 推荐：支撑本页的 cases/*.md 相对路径（条数即样本底数）
  - cases/sample-case.md
last_verified: 2026-12-01       # 可选：最近经人确认日期
stale_after: 2027-06-01         # 可选：鲜度复审到期日
---
```

> 发现链优先级：`--wiki-dir <dir>` → 环境变量 `PLANNERS_METHODS_DIR` → `~/.config/planners-methods/config.json`。核心架构裁决见 `docs/adr/`。

### 统一单入口 CLI 速查（`scripts/methods.mjs`）

stdout 默认输出结构化 JSON（加 `--text` 输出人类可读文本），stderr 输出诊断；退出码：`0` 成功、`1` 门禁存在硬错、`2` 参数或运行异常。

```bash
# 1. 初始化并绑定独立知识包（可同时登记历史项目源根目录）
node scripts/methods.mjs init ~/my-methods-wiki --name "My Working Methods" --use --source-root ~/projects

# 切换活动知识包 / 查看三层发现链解析状态
node scripts/methods.mjs use ~/my-methods-wiki
node scripts/methods.mjs config --text

# 2. 多源根云盘安全降噪盘点 & 轻量正文抽取（.md/.txt/.html/.pptx/.docx/.pdf）
node scripts/methods.mjs scan --only-pending --text
node scripts/methods.mjs extract path/to/deck.pptx --text

# 3. 目录先路由主入口（Catalog-First，可加 --type / --domain / --applies-to / --optional）
node scripts/methods.mjs list --wiki-dir examples/starter-bundle --text
node scripts/methods.mjs list --applies-to bypage --optional --text

# 4. 辅助定向查词与多跳追溯（场域页启用标题/别名/领域/标签准入，默认返回前 5 条 1 跳邻居）
node scripts/methods.mjs query "品类升级" --wiki-dir examples/starter-bundle --text
node scripts/methods.mjs query "种草" --domain 小红书 --wiki-dir examples/starter-bundle --text

# 5. 运行统一确定性门禁体检（硬错退 1；软治理含过期人类权威页 human_review_due 与体量软提示 catalog_bloat_hint）
node scripts/methods.mjs check --text

# 6. 编译零网络外链、自适应暗色主题的单文件离线阅读页（默认输出 <wiki-dir>/wiki-viewer.html）
node scripts/methods.mjs render --text

# 查看完整帮助与子命令选项
node scripts/methods.mjs --help
node scripts/methods.mjs <command> --help
```

### 仓库目录结构

```text
planners-methods/
├── SKILL.md                             # Agent 入口契约、单入口工具表与五分支非线性剧本
├── GLOSSARY.md                          # 领域统一词表（方法引擎 / 知识包 / 类型种子 / 权威锁等）
├── package.json                         # Node >= 20，零 npm 第三方依赖
├── references/
│   └── schema-and-extraction.md         # OKF+Karpathy 契约、5 种子页型、六大领词、分流启发式与共审规程
├── scripts/
│   ├── methods.mjs                      # 统一单入口 CLI（init/use/config/scan/extract/list/query/check/render）
│   └── lib/                             # bundle / config / check / list / query / scan / render 零依赖实现
├── assets/
│   ├── workbench-tokens.css             # 统一工作台视觉令牌（支持双宿主暗色主题）
│   ├── viewer.css                       # 离线阅读页样式
│   └── viewer.js                        # 离线阅读页交互脚本（搜索、筛选、作用域/样本标识与双向图谱）
├── examples/
│   └── starter-bundle/                  # 完全脱敏教学知识包（1 案例 + 3 互链活页 + 1 收件便签）
├── evals/                               # 全黑盒回归与文档卫生测试套件（run-all.mjs）
├── docs/adr/                            # 架构决策记录（ADR 0001..0003）
├── agents/openai.yaml                   # Agent 元信息清单
├── LICENSE                              # AGPL-3.0-only
├── NOTICE                               # 来源与署名边界说明
├── TRADEMARK.md                         # 项目名称与商标政策
└── COMMERCIAL.md                        # 商业合作与闭源授权说明
```

### 本地测试与示例校验

```bash
# 运行全部黑盒回归与文档卫生测试（node evals/run-all.mjs）
npm test

# 校验内置脱敏教学夹具
npm run check:example
```

</details>

---

## 品牌边界、开源协议与商业合作

- **许可协议**：以 [AGPL-3.0-only](LICENSE) 发布，允许商业使用；若分发修改版或通过网络提供修改版服务，须按协议公开对应源码。
- **署名与商标**：请保留 [NOTICE](NOTICE) 中的作者与来源识别（`阿祖不看 TVC · demyth.info`）；来源识别保留在 Skill 文档与离线阅读页，默认不写入最终客户交付物。修改或衍生版本请标注 fork 且不得暗示官方背书，详见 [TRADEMARK.md](TRADEMARK.md)。
- **商业支持**：团队私有工作方法知识库建设、历史项目资产蒸馏或闭源商业授权，请联系 `Lawyif@163.com` 或访问 [demyth.info](https://demyth.info)，详见 [COMMERCIAL.md](COMMERCIAL.md)。

## 相关项目

Planner's Desk 开源商业策略与内容工作流套件：

- [Planners Proposal](https://github.com/thePlannerIvan/planners-proposal) —— 商业提案策略共创与 Storyline 主线工作台
- [Planners Bypage](https://github.com/thePlannerIvan/planners-bypage) —— 逐页 PPT 文案展开、配图与核查工作台
- [Planners Note](https://github.com/thePlannerIvan/planners-note) —— 纯净无锚点 ProseMirror 所见即所得 Markdown 协作编辑器
- [Planners Board](https://github.com/thePlannerIvan/planners-board) —— 通用商业矢量视觉画布、图表/架构图插槽与 PPTX/PDF 工作台
- [Planners Fact Check](https://github.com/thePlannerIvan/planners-fact-check) —— 来源台账与独立上下文事实核查交付门禁
- [Planners Review Core](https://github.com/thePlannerIvan/planners-review-core) —— 双宿主审阅通信桥与独立静态 HTML 空间批注底座
- [Planners Quali Box](https://github.com/thePlannerIvan/planners-quali-box) —— 社媒/访谈/开放题定性分析工具箱与离线报告
- [Planners Quanti Box](https://github.com/thePlannerIvan/planners-quanti-box) —— 通用定量决策分析与出版级离线报告
- [Slide Copy](https://github.com/thePlannerIvan/slide-copy) —— 商业幻灯片与 PPT 上屏文案核心规范
- [Storytelling](https://github.com/thePlannerIvan/storytelling) —— 高认知引力商业叙事与故事推进引擎
- [Sparkling](https://github.com/thePlannerIvan/sparkling) —— 高认知摩擦力业务破局研讨工作流

## English Summary

Planners Methods is an open-source, zero-dependency working-method wiki engine inspired by Karpathy's LLM Wiki workflow and Google OKF's minimal bundle conventions. It cleanly separates the public engine from your private Markdown Knowledge Bundle, distills historical projects into 5 orthogonal seed types (`method`, `recipe`, `expression`, `platform`, `category`) governed by 6 Leading Words, protects human-verified craft via Authority Lock with staleness co-review, provides Catalog-First routing (`list`) alongside domain-gated multi-hop `query` for downstream proposal workflows, and compiles a self-contained zero-external-link offline HTML viewer.
