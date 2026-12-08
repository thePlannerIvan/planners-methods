# 知识包契约与提炼指南（Schema & Extraction Reference）

本参考手册在执行 **Auto-Ingest（全自动提炼）**、**Discuss & Lock（人机讨论升格）** 或 **Evolve & Prune（收件箱吸收与鲜度治理）** 时按需加载。日常命令接口见 [SKILL.md](../SKILL.md)，领域术语见 [GLOSSARY.md](../GLOSSARY.md)。

---

## 一、OKF + Karpathy 知识包骨架与两层硬分离

每个独立工作方法`知识包`以纯净 Markdown + 最小 YAML Frontmatter 为唯一真源：

```text
<bundle>/
├── SCHEMA.md          # 知识包自描述协议（初始化自动生成）
├── index.md           # 现行活页总目录（仅列 active / draft 活方法页）
├── archive-index.md   # 归档退场目录（仅列 archived / superseded 页面）
├── log.md             # 倒序维护日志（最新条目在最顶部）
├── cases/             # 层 1：单项目与单品牌案例底稿（保留语境、过程转折与 raw_sources）
├── wiki/              # 层 2：去项目化活方法图谱（止步于 category 与 platform，不按页型硬拆子目录）
└── inbox/             # 方法收件箱（零打扰实战反思暂存区）
```

### `cases/` 与 `wiki/` 硬边界

| 维度 | `cases/`（案例底稿） | `wiki/`（活方法页） |
|---|---|---|
| 职责 | 封存单次真实项目的业务僵局、过程转折、关键取舍、单品牌专属语境与原始文件出处 | 沉淀跨项目可迁移的策略方法、叙事配方、页面表达语法、平台实战与品类认知 |
| 必填 `type` | 必须为 `type: case` | 必须为方法页型（**严禁**出现 `type: case`，`check` 硬错误拦截） |
| 抽象止步线 | 允许保留（或按需脱敏）真实单项目与**单品牌专属知识** | **彻底去项目化，止步于 `category` 与 `platform`**：绝不为单个品牌建活页 |
| 出处字段 | `raw_sources: [...]`（供 `scan` 自动判重增量状态） | `sources: [cases/<slug>.md, ...]`（真实条数自动算作 `source_count`，呈现 `1案样本` / `N案验证`） |
| 索引归属 | 供回溯与判重，不强制进入 `index.md` | 现行页（`active`/`draft`）必须入 `index.md`；退场页（`archived`/`superseded`）必须迁入 `archive-index.md` |

### 宽容 OKF Frontmatter 契约

解析器遵循 OKF 宽容消费模型——允许随时添加领域自定义扩展字段而不崩溃；**不设主观数字 `confidence` 字段**，直接用 `sources` 真实案例数呈现证据底数；`check` 只硬校验核心骨架：

```yaml
# wiki/*.md 活方法页
---
type: method                    # 必填（不可为 case）；5 核心种子：method | recipe | expression | platform | category
domain: []                      # 可选；platform 与 category 推荐必填（如 [小红书]、[运动户外]、[大健康-骨关节]），通用页留空
title: 页面标题                  # 推荐（缺省回退 H1）
status: draft                   # active | draft | superseded | archived（默认 active）
authority: synthesized          # human（权威锁） | synthesized（模型编译，默认）
applies_to: [proposal, bypage]  # 可选：下游精准过滤标签
tags: [品类升级, 定位诊断]         # 可选：自由检索词
sources:                        # 推荐：支撑本页的 cases/*.md 相对路径或外部来源（条数即诚实样本底数）
  - cases/sample-case.md
last_verified: 2026-12-01       # 可选：最近经人确认或实战验证日期（YYYY-MM-DD）
stale_after: 2027-06-01         # 可选：鲜度复审到期日（YYYY-MM-DD）
---
```

```yaml
# cases/*.md 案例底稿
---
type: case                      # 必填
title: 案例解码标题
status: active                  # active | draft | superseded | archived
authority: synthesized          # 经实践者口述补录隐性决策后可升格为 human
raw_sources:                    # 推荐：原始方案或过程文件路径/文件名，供 scan 判重
  - project-final-deck.pdf
last_verified: 2026-12-01
---
```

- **硬错误（`check` 退出码 `1`，必须清零）**：核心文件或核心目录（含 `wiki/`、`cases/`、`inbox/`）缺失、缺 Frontmatter、缺 `type`、`wiki/` 放入 `type: case`、`cases/` 放入非 `type: case`、非法 `status`/`authority`、重复 `conceptId`（`id` 或路径冲突）、内部断链或越界链接、指向不存在 `cases/` 的 `sources`、孤儿活页（未入 `index.md`）、现行页误入 `archive-index.md`、退场页滞留 `index.md` 或缺失于 `archive-index.md`、索引重复收录。
- **软治理信号（`check` 退出码仍为 `0`，用于驱动治理讨论）**：`stale_human_page`（同步汇总至 `governance.human_review_due`）、`stale_page`、`missing_domain`（`platform` 或 `category` 活页缺少 `domain`）、`missing_sources`、`isolated_graph_node`（`wiki/` 内零出链且零入链）、`oversized_page`（> 180 行）、`catalog_bloat_hint`（现行活页体量偏高时的温和融合提示，> 100 页，提醒通过同族归并升维与双索引退场保持目录紧凑）、`singleton_custom_type`（仅出现 1 次的 5 种子外自定义页型）、`pending_inbox`。

---

## 二、5 核心种子页型（Seed Types）、`domain` 作用域与目录先路由

`wiki/` 不预设硬编码子目录，使同一工作场景下的破题思路、避坑红线与页面呈现语法能够自然共置在一页内，并通过相对 Markdown 链接织图。

### 5 个核心种子页型与鲜度周期

| `type` | 定位与职责 | 典型内容示例 | `domain` 与建议 `stale_after` 周期 |
|---|---|---|---|
| `method` | **可跨方案灵活调用的单点分析/策略工具** | “三个圈”、“24 小时划分”、“Get-Who-To-By”、KFS 协同原则、品类升级诊断法 | 通常留空（通用）；**12 个月** |
| `recipe` | **叙事与信息组织方式**（怎样开题、破题、落题及串接多把方法的推进节奏） | 从 Brief 拆解到策略定案的端到端章节推进、多把单点方法的串联编排 | 通常留空（通用）；**12 个月** |
| `expression` | **单页或局部多页的页面呈现语法**（论证推进与视觉表达，直供 `bypage` 与写 PPT） | P1–P3 冲突到落子论证页序、单页标题链与视觉骨架、对比矩阵与价值阶梯图（常配 `applies_to: [bypage]`） | 通常留空（通用）；**12 个月** |
| `platform` | **平台生态与一线实操体感**（高时效） | 小红书种草到搜索词根承接、抖音流量分发与转化节点、投放节奏与平台规则踩坑点 | 推荐填 `domain`（如 `[小红书]`、`[抖音]`）；**3–6 个月** |
| `category` | **品类/行业实战认知**（恪守「一核心品类一页」，允许从单案起步但必须写明样本边界与失效前提，随多案例挑战演进；单品牌专属知识严格留在 `cases/`） | 价格带博弈、老牌焕新与渠道利益平衡、品类心智门槛与消费决策结构（如 `[运动户外]`、`[大健康-骨关节]`） | 推荐填 `domain`（如 `[运动户外]`、`[大健康-骨关节]`）；**6–12 个月** |

### 宽容 OKF 涌现新词治理

- 当一批实践知识无法自然放进上述 5 个核心种子时，允许直接创造小写 kebab-case 的新 `type`（如 `heuristic`、`pricing`、`launch-cadence`），解析器与 `check` 永不崩溃。
- 定期体检时关注 `check` 输出的 `governance.singleton_custom_types`：若 5 种子之外的某个自定义页型仅出现 1 次，`check` 仅发出软提示，人机复盘决定将其归并回现有词表，还是保留作为新涌现方向。

### 目录先路由（Catalog-First）与辅助关键词检索收敛

- **唯一主入口：目录先路由（Catalog-First）**：日常调用与下游消费统一以 `scripts/methods.mjs list`（配合 `index.md`）作为唯一主路由入口，不设页数阈值分轨。`list --text` 以单行紧凑卡片输出全部现行活页的 `[type · domain | authority | status | N案样本/N案验证]`、标签、鲜度提示与一句话摘要，支持 `--type`、`--domain`、`--applies-to` 预筛与 `--optional` 静默跳过；代理直接凭语义与标签点选 3–5 篇目标活页后再读正文，彻底避开全文词频误导。活跃活页增长触发 `check` 的 `catalog_bloat_hint` 时，应优先归并升维与双索引退场，以精炼图谱维系路由信噪比。
- **辅助定向查词（`query`）与两项降噪收敛**：保留 `scripts/methods.mjs query` 用于按特定术语反查旧案例、定位冷门概念或做多跳图谱回溯，输出沿用 `[type · domain1/domain2 | authority | status | N案样本/N案验证]`（如 `[category · 大健康-骨关节 | synthesized | draft | 1案样本]`、`[method | human | active | 2案验证]`，0 出处则省略样本标）：
  - **标签/领域准入与 `--domain` 可选收敛**：未传入 `--domain` 且提供关键词时，`platform` 与 `category` 活页仅在自身标题、别名、`domain` 或 `tags` 命中查询词时才参与计分上榜，避免长文品类页因正文泛词挤占通用方法前排（`cases/` 底稿及通用/其他页型不受此门禁限制）；传入一个或多个 `--domain <name>` 时，保留全部通用页（空 `domain` 且非 `platform`/`category`）+ 命中任一 `--domain`（大小写不敏感精确或子串包含）的限定页，同时 `domain` 字段本身以权重 `3` 参与计分。
  - **1 跳邻居默认上限（Top 5）**：图谱展开默认最多返回 5 条最相关邻居（按跳数 → 主动出链 `links_to`/`source_case` 优先于反向入链 → 同域或通用节点优先 → 人类权威态优先排序截断），按需通过 `--max-neighbors <0-50>` 显式覆盖。

---

## 三、工作区分流启发式（Workspace Triage）

运行 `scripts/methods.mjs scan` 后，依据输出字段 `projects[].profile` 与 `status` 自动分流精读，保证信噪比并避免上下文浪费：

1. **`process-rich`（重过程项目：过程文件 ≥ 3 且有终版交付物）**
   - **高价值目标**：不只看最终定稿 PPT/PDF，优先挑出最高分的 Brief、调研/访谈纪要、定性定量分析、Storyline 与项目复盘，对照终版交付物读取。
   - **提炼焦点**：捕捉**「初版方向为何被推翻、中途哪条证据带来转折、为什么放弃备选方案」**——这些隐性决策往往比漂亮终稿更有方法论含金量。
2. **`deliverable-led`（终版主导项目：有终版 PDF/PPTX，过程文件较少）**
   - **读取优先序**：若 `top_deliverables[]` 带有 `pre_extracted_md`，直接读取该预提取 `.md`（免重复抽取且文本质量更稳）；否则用 `scripts/methods.mjs extract <file>` 抽取正文。
   - **提炼焦点**：从终版结构中反推核心破题工具（`method`）、整体推进节奏（`recipe`）、跨页论证与页面语法（`expression`）以及一线平台或品类认知（`platform` / `category`）。
3. **`notes-only`（纯笔记/纪要目录：无终版交付物）**
   - 适合提炼高密度一线体感（`platform`、`category`、`method` 或涌现页型如 `heuristic`）；若缺少完整单项目闭环，无需强凑 `cases/`，可先落 `inbox/` 或在 `sources` 中记录外部来源标识。
4. **增量与云盘安全规则**
   - 增量补扫使用 `scan --only-pending`；`status: partial` 项目先核对既有 `cases/` 的 `raw_sources`，仅补读新增高信号文件。
   - 遇到 `cloud_only: true`（云盘未下载占位符）默认自动跳过，并在完成汇报中集中列出文件路径，**不**在未获用户确认前使用 `--allow-cloud` 触发大文件隐式下载。

---

## 四、六大演进领词（6 Leading Words）与提炼/演进纪律

用六组高密度的正面领词替代冗长僵硬的检查清单，直接约束每一次解码、蒸馏、修订与归并：

1. **`De-contextualized`（去语境化）**
   - 把客户专名、一次性财务数据、特定档期预算与**单品牌专属经验**全部封存在 `cases/`；`wiki/` 只保留可在新项目迁移的机制、前提与判断框架，抽象严格止步于 `category` 与 `platform`，绝不为单个品牌建立活页。
2. **`Practitioner Delta`（一线增量）**
   - 只沉淀模型凭通用语料难以稳定给出的真实体感：具体失效边界、反直觉取舍、隐性执行阻力、平台流量承接细节与品类价格带暗礁；坚决滤除教科书式泛泛定义（如“要做 SWOT”“要关注年轻人情绪价值”）。
3. **`Canonical Naming`（规范命名）**
   - 单页聚焦单一可复用主题，标题与 `conceptId` 使用实践者真正会喊出口的高频概念名（并用 `aliases` 收录别名与行业俗称），拒绝空泛大词或把多个无关技巧塞进同一大杂烩页。
4. **`Falsifiable Hypothesis`（可证伪假设）**
   - 尤其是从单个品牌起步的 `category` 与 `platform` 认知，必须写成带适用前提、可被下一份案例证伪的假设命题，页首置顶失效红线；**不造主观数字 `confidence`**，以 `sources` 真实条数诚实暴露证据底数（`1案样本` 保持自我怀疑，随多案验证成长为 `N案验证`）。
5. **`Counterexample Synthesis`（反例驱动升维）**
   - 知识库不是靠堆砌页数变厚，而是在冲突与合并中变锋利：
     - **反例挑战（Counterexample Challenge）**：当新案例或实战反思与既有活页结论相悖时，既不另开新页各说各话，也不粗暴覆盖旧判断，而是显式暴露张力、追问“为何甲案成立而乙案失效”，提炼出更高维度的条件边界（目标页为 `authority: human` 时，按第五节先落 `inbox/` 冲突提案交人裁决）。
     - **同族归并升维（Meta-Synthesis）**：当 4–5 篇同族 `recipe` 或 `method` 活页呈现出共同的底层规律时，主动将其合并升维为 1 篇更锋利、边界更清晰的母页，原分散旧页改标 `status: superseded`（正文顶部链接新母页）并从 `index.md` 迁入 `archive-index.md`。
6. **`Argumentative Progression`（论证推进）**
   - `recipe` 与 `expression` 活页必须交代信息如何一步步推动听众改变认知——写清每一跳的逻辑转折、破旧立新顺序与页面视觉/标题承接，而不是列一张静态的“包含哪五部分”清单。

### 商业/广告策略师专业语域、单品类纯化与单案样本边界

除六大演进领词外，所有新建与重构的活方法页须严格执行三条内容底线：

- **商业/广告策略师专业语域与业内常规用词**：行文精准、克制、直接指向具体工作动作，统一使用商业策略与品牌广告行业的业内常规用词（如品类渗透、价格带卡位、人群破圈、渠道价盘、种草转搜索、资源分仓），确保原句放进面向品牌 VP 或策略总监的正式提案中既准确扎实、又符合资深策略师口吻；严禁自造晦涩复合词（生造四字黑话），亦严禁使用过于随意的聊天口语与松散感叹。
- **一核心品类一页（单品类纯化）**：`category` 活页严格遵循「一核心品类一页」原则——仅当相邻小类高度共享同一购买决策周期、渠道结构与客单价逻辑时方可合页；购买决策机制不同的行业必须拆为各自独立的品类页并精确绑定对应 `cases/` 出处，杜绝多行业拼盘页造成跨品类串味。
- **`1案样本` 显式样本边界与潜在失效前提**：任何 `sources` 仅包含 1 份案例（标示为 `1案样本`）的 `category`、`platform` 或 `method` 活页，必须在正文显式写明「样本边界与潜在失效前提」——交代该样本所处的价格带、发展阶段、渠道结构与投放体量，以及迁移到哪些场景时原判断可能失效，防止将单次项目体感误当作普适规律。

### Wiki-blind 第一性原理先解码

执行 `Auto-Ingest` 解码新项目时，严格执行**两步隔离**：
1. **先不读 `wiki/` 独立解码 `cases/`**：仅基于原始 Brief、调研纪要与交付物，从第一性原理写清该项目的业务僵局、过程转折、关键取舍与单品牌细节，落盘至 `cases/<slug>.md`。
2. **再查 `wiki/` 对照蒸馏**：完成 `cases/` 后再通过 `list`（按需辅以 `query`）对照现有 `wiki/`，判断该案例究竟是补充了新证据（追加 `sources`）、构成了**反例挑战（Counterexample Challenge）**、还是带来了全新的 `Practitioner Delta`——彻底规避先看旧库导致的锚定偏差。

### 活页结构与 `query` 自动摘取对齐

不强求僵化的固定 7 段模板，但遵循以下约定可让 `query` 精准摘取 `pitfalls` / `page_structure` 高亮字段，并保障 `list` 摘要与人类扫读效率：

- **红线置顶**：在正文最前部设 `## 误用红线`（或 `## 避坑与红线` / `## 失效边界`），`query` 会自动摘取为 `pitfalls`。
- **页面表达共置**：当某活页包含 PPT/提案呈现语法（尤其是 `expression` 与部分 `recipe`）时，在同页设 `## 页面表达结构`（或 `## 页序与论证结构`），`query` 会自动摘取为 `page_structure`，供 `planners-bypage` 按 `applies_to: [bypage]` 精准消费。
- **高信噪比图谱互链**：每篇新活页至少与 1–2 篇真正存在互补、前置依赖、冲突对比或场景落地关系的活页用标准相对 Markdown 链接相连（写法见示例活页 [品类升级诊断法](../examples/starter-bundle/wiki/category-upgrade-diagnosis.md) 的「关联方法」小节），并注明链接关系，避免形成 `isolated_graph_node`，同时克制无强因果关系的机械平台挂链。
- **篇幅控制**：单篇活页聚焦单一可复用主题，建议控制在 180 行以内；超过 180 行时按工作阶段或子问题拆分并互链。

### 可选真实 Brief 盲测效用检验（Optional Real-Brief Blind Utility Check）

大批量蒸馏或完成一轮 Meta-Synthesis 后，可选抽取 1–2 份**未入库**的真实项目 Brief 做“无 Wiki vs 挂载 Wiki”的盲测对比，对照 5 类诊断码排查知识包是真正增效还是产生噪声：

- `anchoring`：锚定僵化——被库内旧品类或旧案例带偏，生硬套用不匹配的新语境；
- `template_lock_in`：模板锁死——机械照搬既有 `recipe` / `expression` 页序，丢失针对性推进；
- `fabricated_claim`：越界杜撰——把活方法页里的经验结论或过往案例细节误当作当次项目的一手事实；
- `coverage_gap`：覆盖盲区——真实 Brief 的高频策略卡点在库内缺乏对应方法或平台/品类认知；
- `retrieval_failure`：检索漏召回——库内已有高质量活页，但因命名、`aliases`、`tags` 或 `domain` 标注不清未能命中。

---

## 五、权威锁（Authority Lock）与冲突/过时人机共审规程

### 1. 权威态分工

- **`authority: synthesized`**：模型自动蒸馏或初稿整合产出，默认配 `status: draft`。后续增量提炼、反例升维、收件箱吸收或结构整理可直接迭代覆写。
- **`authority: human`**：经实践者亲口确认、修正或口述沉淀的专业立场。**硬红线**：任何自动工作区提炼、批量整理或收件箱编译严禁静默修改其正文，也严禁静默延长其 `stale_after`。

### 2. 冲突处置流程

当新项目案例、实战复盘或 `inbox/` 便签与某篇 `authority: human` 活页出现矛盾或重要例外时：

1. 保持原 `authority: human` 活页不变；
2. 在 `inbox/YYYY-MM-DD-conflict-<slug>.md` 写入提案便签，写清目标活页路径、原判断、新实战反例证据与建议升维边界；
3. 在对话中主动向实践者提出该冲突，待人工裁决后再更新活页并记入 `log.md`。

### 3. 过期人类权威页共审规程

人类实战经验同样会随平台算法迭代、渠道洗牌与消费环境变化而失效。只要触发以下任一信号：
- `check` 输出 `stale_human_page` / `governance.human_review_due` 非空；
- `list` / `query` 返回项含 `needs_human_review: true`；

代理必须主动发起简明的人机复审讨论，向实践者呈现三项信息：
1. **待审页面与状态**：标题、相对路径、`type`、`domain`、`last_verified` 与已超期的 `stale_after`；
2. **核心判断摘要与潜在失效点**：原页核心主张，以及该领域/平台近期可能发生变化的风险点；
3. **三选一拍板选项**：
   - **刷新有效**：原判断当下依然准确 → 更新 `last_verified` 为当日并顺延匹配页型的 `stale_after`；
   - **修订升级**：根据最新一线体感改写正文与误用红线 → 保留 `authority: human` 并更新 `last_verified` 与 `stale_after`；
   - **双索引退场**：打法已过时或被新活页替代 → 将 `status` 改为 `archived` 或 `superseded`（正文顶部注明替代页相对链接），从 `index.md` 移出并登记至 `archive-index.md`。

所有拍板结果落盘后，顶部追加 `log.md` 变更摘要并重跑 `scripts/methods.mjs check` 确认零硬错。
