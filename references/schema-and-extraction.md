# 参考手册：方法库结构、提炼规则与复审流程

执行 **Auto-Ingest（提炼建库）**、**Discuss & Lock（讨论锁定）** 或 **Evolve & Prune（整理更新）** 时加载本手册。命令入口见 [SKILL.md](../SKILL.md)，术语定义见 [GLOSSARY.md](../GLOSSARY.md)。

---

## 一、目录结构与元数据约定

每个独立方法库以纯净 Markdown 和简洁 YAML Frontmatter 为唯一真源：

```text
<bundle>/
├── SCHEMA.md          # 方法库协议说明（init 自动生成）
├── index.md           # 现行目录（仅列 active / draft 方法页）
├── archive-index.md   # 归档目录（仅列 archived / superseded 页面）
├── log.md             # 倒序维护日志（最新记录在顶部）
├── cases/             # 层 1：单项目案例底稿（保留背景、过程转折、单品牌细节与原始出处）
├── wiki/              # 层 2：可迁移方法页（止步于品类与平台，不按类型硬拆子目录）
└── inbox/             # 反思暂存区（实战中随时记一笔，后续统一吸收）
```

### `cases/` 与 `wiki/` 的硬边界

| 维度 | `cases/`（案例底稿） | `wiki/`（方法页） |
|---|---|---|
| 存什么 | 单次项目的业务僵局、过程转折、关键取舍、单品牌细节与原始文件出处 | 跨项目可复用的策略方法、提案叙事、页面表达、平台与品类经验 |
| 必填 `type` | 必须为 `type: case` | 必须为非 `case` 类型（放 `case` 会被 `check` 拦截） |
| 抽象边界 | 可保留单项目与**单品牌专属经验** | 彻底去项目化，**止步于 `category` 与 `platform`**，不为单个品牌建方法页 |
| 出处字段 | `raw_sources: [...]`（供 `scan` 识别增量） | `sources: [cases/<slug>.md, ...]`（真实条数显示为 `1案样本` / `N案验证`） |
| 目录归属 | 供回溯与判重，不强制进 `index.md` | 现行页（`active`/`draft`）入 `index.md`；退场页（`archived`/`superseded`）入 `archive-index.md` |

### Frontmatter 字段（简洁无冗余字段、允许自由扩展）

工具忽略未知自定义字段，支持随时扩展；**不设主观打分 `confidence`**，直接用 `sources` 真实条数说明样本底数。每页的唯一标识 **`concept_id`** 优先取 Frontmatter 可选字段 `id`，缺省自动取去掉 `.md` 的库内相对路径（如 `wiki/category-upgrade-diagnosis`），库内须唯一（重复会被 `check` 报 `duplicate_concept_id` 拦截）：

```yaml
# wiki/*.md 方法页
---
id: category-upgrade-diagnosis  # 可选：自定义 concept_id；省略时默认取 wiki/<slug>
type: method                    # 必填（不可为 case）；5 类默认页型：method | recipe | expression | platform | category
domain: []                      # platform 与 category 推荐填写（如 [小红书]、[运动户外]），通用页留空
title: 页面标题                  # 推荐（缺省取 H1）
status: draft                   # active | draft | superseded | archived（默认 active）
authority: synthesized          # human（经人确认，不自动覆盖） | synthesized（模型整理草稿）
applies_to: [proposal, bypage]  # 可选：下游按场景预筛
tags: [品类升级, 定位诊断]         # 可选：检索标签
sources:                        # 推荐：对应的 cases/*.md 路径或外部出处
  - cases/sample-case.md
last_verified: 2026-12-01       # 可选：最近一次经人确认或验证日期（YYYY-MM-DD）
stale_after: 2027-06-01         # 可选：复审到期日（YYYY-MM-DD）
---
```

```yaml
# cases/*.md 案例底稿
---
type: case                      # 必填
title: 案例标题
status: active                  # active | draft | superseded | archived
authority: synthesized          # 经实践者口述补录隐性决策后可改为 human
raw_sources:                    # 原始方案或过程文件路径，供 scan 判重
  - project-final-deck.pdf
last_verified: 2026-12-01
---
```

- **硬错误（`check` 退出码 `1`，必须修清）**：核心文件或目录缺失、缺 Frontmatter 或 `type`、`cases/` 与 `wiki/` 类型错放、非法 `status`/`authority`、重复 `concept_id`、断链或越界链接、失效 `cases/` 出处、目录遗漏或重复、现行页与归档页放错索引。
- **治理提醒（`check` 退出码仍为 `0`）**：`stale_human_page`（汇总至 `human_review_due`）、`stale_page`、`missing_domain`、`missing_sources`、`isolated_graph_node`、`oversized_page`（> 180 行）、`catalog_bloat_hint`（活跃页 > 100 篇，建议合并同类页与归档旧页保持目录精炼）、`singleton_custom_type`（仅出现 1 次的自定义类型）、`pending_inbox`。

---

## 二、5 类默认页型、复审周期与查页方式

`wiki/` 保持扁平目录，让同一主题的破题逻辑、避坑红线与页面表达可以自然放在一起，用相对 Markdown 链接串联。

| `type` | 放什么 | 例子 | `domain` 与建议复审周期（`stale_after`） |
|---|---|---|---|
| `method` | 跨方案复用的单点分析或策略工具 | 三个圈、24 小时生活切分、调研防假样本、品类升级诊断 | 通常留空；**12 个月** |
| `recipe` | 提案或汇报的整体叙事节奏（怎么开题、破题、落题） | 商业提案通用叙事骨架、老牌重塑提价节奏、报奖叙事 | 通常留空；**12 个月** |
| `expression` | 单页或局部多页的商业呈现规律（直供 `bypage` 与写 PPT） | 品牌边界规范页、层级扩张图形规律、排他角色分工矩阵、多泳道节奏与预算表 | 通常留空；**12 个月** |
| `platform` | 平台生态机制与一线投放体感（变化快） | 小红书种草与搜索承接、抖音流量与转化、B 站/知乎实操 | 推荐填 `domain`（如 `[小红书]`）；**3–6 个月** |
| `category` | 单个核心品类的消费决策、价格带与渠道规律（单品牌留在 `cases/`） | 运动户外、大家电、宠物食品、银发护理 | 推荐填 `domain`（如 `[运动户外]`）；**6–12 个月** |

> 遇上这 5 类装不下的经验，可直接用小写 kebab-case 新建 `type`（如 `pricing`、`heuristic`），工具不会报错；`check` 只会对仅出现 1 次的自定义类型做提醒，方便复盘时决定保留还是合并。

### 先看目录，再按需查词

- **主入口（`list` / `index.md`）**：日常查方法或下游调用，统一先跑 `scripts/methods.mjs list`（或直接看 `index.md`），用类型、领域、标签、样本数和摘要直接挑出 3–5 篇读全文。活跃页变多时靠合并与归档保持目录紧凑，而不是改用重型搜索。
- **辅助查词（`query`）**：仅用于搜特定术语、反查旧案例或展开关联邻页。未传 `--domain` 且带关键词查询时，`platform` 和 `category` 页面必须标题、别名、`domain` 或 `tags` 命中查询词才上榜，避免长文品类页靠正文泛词挤进前排（`cases/` 底稿与通用方法页不受此限）；默认最多返回前 5 条 1 跳关联邻页（出链与同域优先，可用 `--max-neighbors <0-50>` 调整）。

---

## 三、历史项目扫描分流

跑完 `scripts/methods.mjs scan` 后，按 `projects[].profile` 自动分流精读：

1. **`process-rich`（过程文件 ≥ 3 且有终稿）**：不只看终版 PPT/PDF，优先读高分 Brief、调研纪要、定性定量分析、Storyline 和复盘，对照终稿捕捉**初版方向为何被推翻、哪条证据带来转折、为何放弃备选方案**。
2. **`deliverable-led`（以终版交付物为主）**：有 `pre_extracted_md` 直接读 `.md`，否则用 `scripts/methods.mjs extract <file>` 抽正文，反推其中的 `method`、`recipe`、`expression` 和一线平台/品类规律。
3. **`notes-only`（纯笔记或纪要）**：适合提炼高频一线体感；若缺完整项目闭环，可直接记进 `inbox/` 或在 `sources` 里写明出处。
4. **增量与云盘安全**：补扫用 `scan --only-pending`；`status: partial` 先对照已有 `cases/` 的 `raw_sources` 只补读新文件；遇到 `cloud_only: true` 自动跳过并在汇报中列明，未获用户确认不加 `--allow-cloud`。

---

## 四、提炼质量原则与写作规范

### 六大提炼原则

1. **去项目化（`De-contextualized`）**：客户专名、一次性预算与单品牌细节留在 `cases/`；`wiki/` 只留可迁移机制，抽象止步于 `category` 和 `platform`。
2. **一线增量（`Practitioner Delta`）**：只写模型靠通用知识难以稳定给出的真经验——失效边界、反直觉取舍、隐性执行阻力与平台暗礁；剔除教科书套话。
3. **规范命名（`Canonical Naming`）**：一页聚焦一个可复用主题，用实践者会直接喊出口的概念名作标题，用 `aliases` 收录别名，不拼大杂烩。
4. **可证伪假设（`Falsifiable Hypothesis`）**：写清适用前提并置顶避坑红线，用 `sources` 真实条数诚实标明验证底数（`1案样本` 不装成铁律）。
5. **反例驱动演进（`Counterexample Synthesis`）**：
   - 遇新案例与既有结论冲突时，显式写出张力、追问“为何甲案成立而乙案失效”，提炼更高层的条件边界（目标页为 `authority: human` 时先落 `inbox/` 提案交人裁决）。
   - 当 4–5 篇同族 `recipe` 或 `method` 显露共同规律时，合并成 1 篇总页，旧页改标 `status: superseded`（顶部链向新总页）并从 `index.md` 移入 `archive-index.md`。
6. **论证推进（`Argumentative Progression`）**：`recipe` 与 `expression` 要讲清信息如何一步步推动决策者改变认知，写明转折与承接关系，而不是静态章节目录。

### 三条写作底线

- **商业/广告策略师语域 + 业内常规用词**：行文精准、克制、指向具体工作动作，使用策略与广告行业通行的常规词（如品类渗透、价格带卡位、人群破圈、渠道价盘、种草转搜索、资源分仓），确保原句可直接放进正式提案；不自造晦涩的生造复合词，也不写过于随意的聊天口语。
- **一核心品类一页**：`category` 页面只把高度共享同一购买决策逻辑的相邻小类放一页；决策机制不同的行业各自独立成页并绑定对应 `cases/`，不把无关品类拼成大杂烩。
- **`1案样本` 写清样本边界**：凡 `sources` 只有 1 份案例的方法页，须在正文明确交代该样本的价格带、发展阶段、渠道结构与投放体量，以及换到哪些场景可能失效。

### 两步隔离提炼（Wiki-blind）

1. **先不看 `wiki/` 写 `cases/`**：仅据原始材料写清业务僵局、过程转折、关键取舍和单品牌背景，防止先看旧库造成锚定偏差。
2. **再看 `list` 对照 `wiki/`**：判断该案例是补充证据（追加 `sources`）、构成反例挑战，还是带来全新的一线增量。

### 正文结构与工具配合

不强求死板模板，但遵循四点能让工具和人都更顺手：
- **红线置顶**：正文前部设 `## 误用红线`（或 `## 避坑与红线` / `## 高频规则` / `## 失效边界`），供 `query` 自动摘取为 `pitfalls`。
- **页面表达标题**：含 PPT/提案呈现语法的页面设 `## 页面表达结构`（或 `## 页序与论证结构`），供 `query` 自动摘取为 `page_structure`。
- **克制互链**：每页至少与 1–2 篇存在真实互补、前提或对比关系的页面互链并说明关系，不机械挂一堆无关平台链接。
- **篇幅克制**：单页控制在 180 行以内，超出时按子问题拆分并互链。

### 可选实测检验（真实 Brief 盲测）

大批量提炼或合并后，可抽 1–2 份未入库的真实 Brief 做“不挂库 vs 挂库”对比，重点排查 5 类问题：被旧品类带偏（`anchoring`）、机械套模板（`template_lock_in`）、把方法页当当前项目事实（`fabricated_claim`）、高频卡点无方法覆盖（`coverage_gap`）、有好页面却没召回（`retrieval_failure`）。

---

## 五、人类确认保护与过期复审流程

### 1. 两种权威状态

- **`authority: synthesized`**：模型整理草稿（默认 `status: draft`），后续提炼、合并和吸收便签可直接改写。
- **`authority: human`**：经实践者亲口确认或口述沉淀的判断。**硬边界**：自动提炼、批量整理或收件箱吸收不静默修改其正文，也不自动顺延其 `stale_after`。

### 2. 遇到冲突怎么处理

当新案例或 `inbox/` 便签与某篇 `authority: human` 页面矛盾时：
1. 保持原页面不动；
2. 在 `inbox/YYYY-MM-DD-conflict-<slug>.md` 记清原页面路径、原判断、新反例证据与修改建议；
3. 在对话中主动提交给用户裁决，确认后再更新原页并记录 `log.md`。

### 3. 过期复审流程

经验也会随平台和市场变化过时。只要 `check` 报出 `stale_human_page` / `human_review_due`，或 `list` / `query` 返回 `needs_human_review: true`，就主动发起一次简短复审，给用户呈现三项信息：
1. 页面标题、路径、类型、领域、`last_verified` 与已超期的 `stale_after`；
2. 原页核心判断与近期可能失效的风险点；
3. 请用户拍板三选一：
   - **继续有效**：更新 `last_verified` 为当日，按页型顺延 `stale_after`；
   - **修订更新**：按最新一线判断改写正文与避坑红线，保持 `authority: human` 并刷新日期；
   - **归档退场**：将 `status` 改为 `archived` 或 `superseded`（顶部注明替代页链接），从 `index.md` 移入 `archive-index.md`。

落盘后在 `log.md` 顶部记一笔摘要，并重跑 `scripts/methods.mjs check` 确认零硬错。
