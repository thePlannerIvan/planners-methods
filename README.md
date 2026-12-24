# <img src="assets/planners-desk.svg" width="32" height="32" alt="" /> Planners Methods

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-2563eb)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-zero-2F6F4F)](package.json)

**把你过去做过的方案、调研纪要和一线踩坑经验，整理成一座随实战越用越顺手的个人 Markdown 方法库——写新方案前一眼挑出对口的方法和避坑红线，遇到新反例随时修正，你的私有经验与开源工具彻底分离。**

> [Planner’s Desk](https://demyth.info/skills/) · 作者：阿祖不看 TVC（小红书同名）· [demyth.info](https://demyth.info) · [Lawyif@163.com](mailto:Lawyif@163.com)

---

<p align="center">
  <a href="https://demyth.info/skills/#planners-methods" title="点击观看 1080p 有声完整产品演示">
    <img src="https://demyth.info/skills/media/planners-methods-preview-v1.webp" alt="Planners Methods 产品交互演示：把你的经验，炼成方法库" width="100%" />
  </a>
</p>

<p align="center">
  <em>把你的经验，炼成方法库：历史方案沉淀为活方法，关键判断由人锁定 · <a href="https://demyth.info/skills/#planners-methods">观看 1080p 有声完整演示 ↗</a></em>
</p>

## 一句话看懂：它解决什么问题

做商业策略、营销提案或专业咨询，真正拉开差距的经验很少在教科书里，全散落在几十份历史方案和复盘纪要里——怎么解 Brief、平台投放有哪些坑、不同品类怎么破局、复杂商业页面怎么排。全塞进系统提示词只会越写越乱，存成普通笔记又很少真正翻出来用。

**Planners Methods** 参考 **Karpathy LLM Wiki 思路**，配合简洁无冗余字段、允许自由扩展的极简 Markdown 元数据约定，把这些隐性经验变成一套会生长的本地 Markdown 方法库。本仓库只包含零依赖工具、协议与脱敏示例；你自己的真实案例和方法独立存在本地任意目录，绝不混入开源仓库：

```text
历史项目目录（Brief / 调研纪要 / 过程稿 / 终版 PPT & PDF）
  → 1. scan / extract 扫描抽取：自动屏蔽媒体缓存与未下载云文件，先写出单项目底稿（cases/）
  → 2. 整理成 5 类方法页（wiki/）：去项目化提炼为 method / recipe / expression / platform / category，用相对链接互连
  → 3. 人工确认与定期复审（authority: human）：你认可的判断不会被自动覆盖，到期或遇新反例会提醒你一起更新
  → 4. 离线阅读页（wiki-viewer.html）& 先看目录选页：单文件全景浏览，写提案时先扫目录挑 3–5 篇直读全文
```

- **工具与私有内容彻底分离**：你的方法库是 100% 标准 Markdown，随时可以用 Obsidian、Typora 或 `planners-note` 直接打开改字；通过 `--wiki-dir` → 环境变量 `PLANNERS_METHODS_DIR` → `~/.config/planners-methods/config.json` 自动挂载。
- **案例与方法分开，先看目录再读全文**：单品牌细节留在 `cases/`，方法页止步于品类（一核心品类一页）和平台，并用真实案例条数标明 `1案样本` / `N案验证`。日常使用先用 `list`（或直接看 `index.md`）按标签挑 3–5 篇读全文，需要精确搜词或追关联页时再补跑 `query`。
- **保护人工判断，也接受经验会过期**：模型初稿标 `authority: synthesized` 可自由迭代；你确认过的页面标 `authority: human`，自动流程不会静默改写。平台和市场会变，到期或遇到反例时 `check` 会提醒你拍板：继续有效、顺手改掉，还是归档移入 `archive-index.md`。

---

## 什么时候选我 vs 选别的 Skill

| 你的当下需求 | 用哪个 Skill | 分工 |
| --- | --- | --- |
| 把历史项目与复盘沉淀成个人方法库，写方案前查方法、避坑并持续迭代 | **本 Skill (`planners-methods`)** | 负责跨项目可复用的方法整理、目录检索、人工复审与离线阅读页 |
| 拿着当前项目的 Brief 和资料，讨论策略方向、排出提案主线 | [`planners-proposal`](https://github.com/thePlannerIvan/planners-proposal) | 负责单次提案共创与 Storyline 主线（安装本 Skill 后会自动提醒先查方法目录） |
| 已有确认的主线或资料，要展开成适合做 PPT 的逐页文案与配图 | [`planners-bypage`](https://github.com/thePlannerIvan/planners-bypage) | 负责逐页上屏文案展开与交接（安装本 Skill 后会自动提醒先查页面表达目录） |
| 在浏览器里像文档软件一样打开 `.md` 改字、划词批注或逐条点选修订 | [`planners-note`](https://github.com/thePlannerIvan/planners-note) | 专注 Markdown 实时协同编辑，也可直接用来审改你的方法页 |
| 为当前提案建立来源台账、或以独立上下文回源核查数字与口径 | [`planners-fact-check`](https://github.com/thePlannerIvan/planners-fact-check) | 负责单次项目的一手事实核查（**边界**：方法页只启发思路，不替代事实核查） |
| 对社媒笔记/访谈做定性编码，或对表格做定量分析与离线报告 | [`planners-quali-box`](https://github.com/thePlannerIvan/planners-quali-box) / [`planners-quanti-box`](https://github.com/thePlannerIvan/planners-quanti-box) | 负责单次项目的一手研究；复盘后可把可复用手法回流进本 Skill |

---

## 30 秒上手与安装

### 通用 Agent 平台（Claude Code / Codex / Antigravity / Cursor，Node.js >= 20，零 npm 依赖）

**直接发给你的 Agent 安装**：

```text
请帮我安装 planners-methods Skill：使用 npx skills add https://github.com/thePlannerIvan/planners-methods --skill planners-methods -y 安装，装完后帮我运行一次 node scripts/methods.mjs --help 确认环境就绪。
```

或在终端手动执行：

```bash
npx skills add https://github.com/thePlannerIvan/planners-methods --skill planners-methods -y
```

### 四步跑通你的第一个私有方法库

1. **初始化并绑定目录**：选一个本地目录（如 `~/my-methods-wiki`），初始化建好骨架并绑定为当前方法库，顺带登记历史项目根目录。
2. **让 AI 扫描历史项目**：先过滤掉音视频、缓存和未下载云文件，按资料密度分流精读，先写出单项目底稿 `cases/`，再提炼出 5 类初版方法页。
3. **打开离线阅读页审阅并锁定**：生成零外链的 `wiki-viewer.html` 在浏览器里全景翻看和搜图谱，和 AI 讨论修掉不认同的地方，把你认可的判断锁成 `authority: human`。
4. **写新方案前看目录，做完项目随手记反思**：写提案或逐页稿前先扫一眼 `list` 挑 3–5 篇读全文；实战中遇到反例或新坑随手丢进 `inbox/`，有空再集中吸收与复审过期页。

### 装完怎么对 AI 开口？（直接复制）

**① 初始化并从历史项目建库**：

```text
用 $planners-methods 在 ~/my-methods-wiki 初始化并绑定我的个人工作方法库，扫描我指定的历史项目目录，提炼初版案例底稿和去项目化方法页，跑通 check 校验后生成离线阅读页给我看。
```

**② 写方案前查方法与避坑点**：

```text
用 $planners-methods 看一下方法库目录，帮我挑出和「品类升级诊断」「小红书种草承接」最相关的几篇读一下，结合这份 Brief 给我三条破题思路和避坑提醒。
```

**③ 挑战旧经验、锁定判断与记录新坑**：

```text
刚复盘完一个项目，发现之前那篇关于渠道和内容配合的判断遇到了反例：用 $planners-methods 调出相关页面和我讨论修改边界，定下来后锁成 authority: human，顺便把这次的新踩坑记进 inbox/。
```

---

<details>
<summary>开发者说明：5 类默认页型、Frontmatter、CLI 速查与目录结构</summary>

### 5 类默认页型与建议复审周期

`wiki/` 保持扁平目录，按相对链接互连；5 类之外允许按需新增小写 kebab-case 类型：

| `type` | 放什么 | `domain` 与建议 `stale_after` |
| --- | --- | --- |
| `method` | 跨项目复用的单点分析框架或策略工具 | 通常留空；12 个月 |
| `recipe` | 提案或汇报的整体叙事推进节奏 | 通常留空；12 个月 |
| `expression` | 单页或局部多页的商业呈现规律（常配 `applies_to: [bypage]`） | 通常留空；12 个月 |
| `platform` | 平台生态机制与一线投放实操体感 | 推荐填 `domain`（如 `[小红书]`）；3–6 个月 |
| `category` | 单个核心品类的消费决策与渠道规律（单品牌留在 `cases/`） | 推荐填 `domain`（如 `[运动户外]`）；6–12 个月 |

完整提炼原则、写作底线与过期复审流程见 [references/schema-and-extraction.md](references/schema-and-extraction.md)，统一术语见 [GLOSSARY.md](GLOSSARY.md)。

### 极简 Frontmatter 格式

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

### 单入口 CLI 速查（`scripts/methods.mjs`）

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

### 目录结构与测试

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

</details>

---

## 开源协议与署名

- **许可协议**：[AGPL-3.0-only](LICENSE)，允许商业使用；分发修改版或提供修改版网络服务须公开源码。
- **署名与商标**：请保留 [NOTICE](NOTICE) 中的来源识别（`阿祖不看 TVC · demyth.info`），保留在 Skill 文档与离线阅读页即可，默认不写入客户交付物；衍生版本请注明 fork，详见 [TRADEMARK.md](TRADEMARK.md)。
- **商业合作**：团队方法库建设、历史资产提炼或闭源授权，请联系 `Lawyif@163.com` 或访问 [demyth.info](https://demyth.info)，详见 [COMMERCIAL.md](COMMERCIAL.md)。

## 相关项目

Planner's Desk 开源商业策略与内容工作流套件：

- [Planners Proposal](https://github.com/thePlannerIvan/planners-proposal) —— 商业提案策略共创与 Storyline 主线
- [Planners Bypage](https://github.com/thePlannerIvan/planners-bypage) —— 逐页 PPT 文案展开、配图与独立事实核查
- [Planners Note](https://github.com/thePlannerIvan/planners-note) —— 纯净 Markdown 实时协同编辑器
- [Planners Board](https://github.com/thePlannerIvan/planners-board) —— 商业矢量画布与 PPTX/PDF 工作台
- [Planners Fact Check](https://github.com/thePlannerIvan/planners-fact-check) —— 来源台账与独立上下文事实核查门禁
- [Planners Review Core](https://github.com/thePlannerIvan/planners-review-core) —— 双宿主审阅接缝（Review Seam）与独立 HTML 网页批注底座
- [Planners Quali Box](https://github.com/thePlannerIvan/planners-quali-box) / [Planners Quanti Box](https://github.com/thePlannerIvan/planners-quanti-box) —— 定性与定量研究分析工具箱
- [Slide Copy](https://github.com/thePlannerIvan/slide-copy) · [Storytelling](https://github.com/thePlannerIvan/storytelling) · [Sparkling](https://github.com/thePlannerIvan/sparkling)

## English Summary

Planners Methods is an open-source, zero-dependency personal working-method wiki engine inspired by Karpathy's LLM Wiki workflow with minimal, forgiving Markdown frontmatter conventions. It keeps the public engine completely separate from your private Markdown bundle, distills historical projects into 5 starter types (`method`, `recipe`, `expression`, `platform`, `category`), protects human-verified judgements (`authority: human`) with expiry co-review, routes primarily via a compact catalog (`list` / `index.md`) backed by domain-gated auxiliary `query`, and compiles a self-contained offline HTML viewer.
