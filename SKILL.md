---
name: planners-methods
description: 维护与检索独立工作方法 Wiki 知识包（策略方法、叙事配方、页面表达、平台实战与品类认知）。用于：以目录先路由或按词检索工作方法与误用红线；扫描历史项目与过程文档全自动蒸馏初版知识包；人机讨论修订并升格人类权威锁；吸收方法收件箱、复审过期人类权威页与双索引退场；初始化/挂载知识包、门禁体检与编译单文件离线阅读页。
---

# Planners Methods

> 来源：阿祖不看 TVC · [demyth.info](https://demyth.info) · `Lawyif@163.com`。保留 Skill 与离线阅读页的来源识别；最终客户交付物的署名按项目约定处理。

## 目标与判据（OKR）

- **目标（Objective）**：以独立便携的纯净 Markdown `知识包`为真源，持续提炼、目录先路由消费并演进可迁移的`工作方法上下文`——覆盖策略破题与品牌策略方法（`method`）、叙事与推进节奏（`recipe`）、商业页面呈现语法（`expression`）、平台运营实战体感（`platform`）与品类/行业实战认知（`category`）——让人与下游代理共享同一份在反例与实践挑战中持续变锋利的活方法图谱。
- **可观察判据（Key Results）**：
  - **引擎与私有知识包解耦**：个人方法资产独立落盘并通过三层发现链（`--wiki-dir` → `PLANNERS_METHODS_DIR` → `~/.config/planners-methods/config.json`）挂载；开源引擎自身零私有方法与本机绝对路径，内置教学夹具不替代用户真实库。
  - **两层图谱与 5 种子 + 宽容涌现**：`cases/`（单项目与单品牌`案例底稿`）与 `wiki/`（去项目化`活方法页`）严格分离，**单品牌专属知识留在 `cases/`，`wiki/` 止步于 `category` 与 `platform`**。活页以 5 个核心`类型种子`（`method` / `recipe` / `expression` / `platform` / `category`，允许 OKF 宽容涌现自定义页型）、可选 `domain` 作用域、真实 `sources` 样本量与置顶误用红线织图，运行 `scripts/methods.mjs check` 返回退出码 `0`（零硬错）。
  - **六大演进领词统领质量**：所有提炼、修订与归并均围绕六组领词推进——**`De-contextualized`（去语境化）**、**`Practitioner Delta`（一线增量）**、**`Canonical Naming`（规范命名）**、**`Falsifiable Hypothesis`（可证伪假设）**、**`Counterexample Synthesis`（反例驱动升维）**与 **`Argumentative Progression`（论证推进）**（定义、反例挑战、同族归并升维与 Wiki-blind 先解码规程见参考手册）。
  - **权威锁与过期共审闭环**：经实践者亲口确认或口述沉淀的活页标记 `authority: human`，任何自动提炼与收件合并严禁静默覆写；同时承认人类认知会随平台与市场演变过时——凡 `authority: human` 页面超期（`stale_human_page` / `human_review_due` / `needs_human_review`）或与新实战冲突时，代理必须主动发起人机复审讨论，由实践者拍板刷新、修订或双索引退场。
  - **适用边界**：只沉淀可迁移的工作方法、一线实战认知与页面表达语法；方法页仅用于启发分析与表达，绝不充当当次项目的一手事实来源或替代事实核查，也与工作区内部运维记忆、外部行业新闻/通用认知库严格隔离。

## 工具（Tools）

`<M>` 为本 Skill 根目录；全部机械步骤统一收口到单入口 CLI `node "<M>/scripts/methods.mjs" <command>`。具体参数细节以 `<command> --help` 为准；stdout 默认输出结构化 JSON（加 `--text` 输出人类可读文本），stderr 输出诊断，退出码：`0` 成功、`1` 体检存在硬错误、`2` 参数或运行异常。

| 命令 | 用途与输入 | 调用时机（Seam） | 结果消费 |
|---|---|---|---|
| `init <dir>` / `use <dir>` / `config` | 初始化标准知识包骨架、绑定活动知识包与源工作区、查看三层发现链解析状态 | 首次建库、切换目标库或任意路线起步探测配置时 | 核对 `configured`、`wiki_dir` 与 `source_roots`；未配置时按 `hint` 引导初始化，下游可选消费使用 `--optional` |
| `list` | **目录先路由（Catalog-First）主入口**：紧凑列出全部现行活页（`active`/`draft`）的页型、`domain`、标签、样本量、权威态、鲜度提示与一句话摘要（可按页型、领域与下游标签预筛，见 `list --help`） | 提案研讨、逐页写作、日常方法问答或修订前查重时**优先执行** | 通览目录卡片（或直读 `index.md`），凭语义与标签挑选 3–5 篇目标活页后再读全文；不按页数分轨；见 `needs_human_review: true` 须先复审确认 |
| `query [keywords...]` | **辅助定向查词与多跳追溯**：未传 `--domain` 时对 `platform`/`category` 活页启用标题/别名/领域/标签准入门槛，默认展开最相关前 5 条 1 跳邻居（过滤与展开参数见 `query --help`） | 按特定术语反查旧案例、定位冷门概念或沿图谱多跳回溯时辅助调用 | 读取 `results`（含 `concept_id`、`domain`、`source_count`、`pitfalls`、`page_structure`、`neighbors`），结合作用域与样本底数判断边界 |
| `scan [roots...]` | 多源根降噪盘点（屏蔽媒体与缓存、无下载探测云端占位符、关联预提取 `.md`、对照 `cases/` 计算增量状态） | 全自动提炼历史工作区或增量补扫新项目前 | 按项目 `profile`（`process-rich` / `deliverable-led` / `notes-only`）与 `status` 分流精读；跳过 `cloud_only: true` 并在汇总说明 |
| `extract <file>` | 轻量无重依赖抽取 `.md`/`.txt`/`.html`/`.pptx`/`.docx`/`.pdf` 正文（默认拒读云占位符） | 精读选定过程稿或终版交付物时 | 消费 `text` 与 `truncated` 提取业务僵局、决策转折与可迁移方法；PDF 存在 `pre_extracted_md` 时直读该 `.md` |
| `check` | 单一门禁体检：拦截核心文件缺失、OKF 必填缺漏、断链、`cases`/`wiki` 串层、双索引错位等硬错；并汇总过期人类权威页队列（`human_review_due`）、`platform`/`category` 缺 `domain`（`missing_domain`）、`type` 单例漂移、孤立节点、超长活页、活跃活页体量软提示（`catalog_bloat_hint`）与收件箱积压 | 每次写入、蒸馏、修订、合并或归档后，以及定期治理体检时 | 硬错误清零至退出码 `0`；检出 `human_review_due`、`missing_domain`、`catalog_bloat_hint` 或其他软治理项时主动提交人机讨论 |
| `render` | 内联工作台视觉令牌，编译零外链单文件离线阅读页（默认 `<wiki-dir>/wiki-viewer.html`） | 初版蒸馏完成、批量演进后或用户希望全景浏览图谱与双向链接时 | 确认 `out_path` 生成后打开交付查阅；需空间批注时按需以 `planners-review-core` 零改动挂载 |

知识包结构契约、5 种子页型与鲜度周期、单品类纯化与商业策略师专业语域纪律、工作区分流启发式、六大演进领词与提炼/归并规程、Wiki-blind 先解码与可选真实 Brief 盲测检验，以及权威锁冲突/过期共审规程，在执行提炼或治理分支前阅读 [知识包契约与提炼指南](references/schema-and-extraction.md)。

## 执行路线（Playbook）

### 中途重入（Mid-stream resumption）

起步先运行 `config` 确认当前活动知识包（非下游 `--optional` 探测且未配置时，先与用户确认路径并运行 `init <dir> --use` 或 `use <dir>`；绝不将内置教学夹具误作用户真实库）。按当下诉求与磁盘现况直接切入对应分支：

- 需要查策略方法、叙事配方、页面表达、平台打法、品类认知或误用红线 → **分支 1（Query）**
- 给出工作目录、历史方案或云盘路径要求建库/增量补扫 → **分支 2（Auto-Ingest）**
- 针对具体活页质疑、合并、反例修正或口述一线经验 → **分支 3（Discuss & Lock）**
- 随手记录实战反思、吸收收件箱、同族归并升维、处理过期页或归档旧打法 → **分支 4（Evolve & Prune）**
- 体检修复断链/索引或编译离线阅读页 → **分支 5（Check & Render）**

---

### 分支 1：目录先路由检索与应用（Query）

1. **目录先路由（唯一主入口）**：优先运行 `list --text`（下游调用方按需加 `--applies-to` / `--optional` 预筛；未绑定知识包时返回 `configured: false` 并优雅跳过），或直接通览 `index.md`。始终以现行目录作为唯一主路由路径（不设页数分轨），凭页型、领域作用域、标签与一句话摘要直接挑出最贴合当前项目的 **3–5 篇**目标活页，随后读取全文。
2. **辅助定向查词（按需）**：仅在需要按特定专业术语反查旧案例、定位冷门概念或沿图谱追溯关联邻页时，辅助运行 `query`（未传 `--domain` 时 `platform`/`category` 活页须命中自身标题/别名/领域/标签才上榜；默认展开前 5 条 1 跳邻居，展开选项见 `query --help`）。
3. **校验作用域、样本底数与过期权威页**：优先采用未过期的 `authority: human` 活页，审视每篇命中的 `domain` 作用域、`source_count`（`1案样本` 按可证伪假设审慎评估失效前提，`N案验证` 置信度更高）、置顶误用红线与页面表达结构；需要核对真实语境时顺着 `sources` 读取对应 `cases/*.md`。若命中活页返回 `needs_human_review: true`，在用于当前项目前须显式告知用户其已过 `stale_after` 期限，询问沿用、当场修正还是转入分支 4 复审。
4. **完成判据**：已通过目录挑页直读（及必要时的辅助查词）结合当下项目语境输出方法建议，校验完作用域、样本底数与误用红线，采纳的 `concept_id` 已记入调用方记忆或对话摘要；方法库内容仅作思路启发，未替代任何当次项目一手事实。

### 分支 2：全自动工作区提炼（Auto-Ingest）

1. 加载 [知识包契约与提炼指南](references/schema-and-extraction.md)。
2. 运行 `scan`（增量补扫加 `--only-pending`），按参考手册中的工作区分流启发式与云盘安全规则全自动分流精读（不中途打断反复追问；PDF 存在 `pre_extracted_md` 优先读 `.md`，遇 `cloud_only: true` 自动跳过并在汇总列明）。
3. **Wiki-blind 先解码，再去项目化蒸馏**：
   - **第一步（先不读 `wiki/` 独立解码）**：仅据原始项目材料在 `cases/<slug>.md` 写入单项目解码底稿（`type: case`，填全 `raw_sources` 以支撑增量判重），记录业务僵局、过程转折、关键取舍与单品牌专属语境，避免被既有 `wiki/` 锚定。
   - **第二步（对照既有 `wiki/` 按六大领词与策略师语域蒸馏）**：先 `list`（按需辅以 `query`）检视现有活页，在 `wiki/<slug>.md` 创建或更新去项目化活方法页——归入 5 核心种子，`category` 恪守单品类独立成页并填好 `domain`，单品牌知识严格留在 `cases/`；遵循参考手册的商业策略师专业语域与业内常规用词，置顶误用红线，`1案样本` 写明样本边界与潜在失效前提，跨页相对链接织图；新草稿标为 `authority: synthesized`、`status: draft` 并设置匹配鲜度的 `stale_after`。若新案例与既有 `synthesized` 页结论冲突，直接做反例综合升维边界。
   - **权威锁红线**：严禁静默覆写任何 `authority: human` 活页；若新案例补充了新边界或与既有 `authority: human` 判断冲突，写入 `inbox/` 冲突提案便签并在交付汇总中主动提请人机讨论。
4. 更新 `index.md` 与倒序 `log.md`，运行 `check` 清零全部硬错误，并运行 `render` 生成离线阅读页（大批量蒸馏后可按参考手册执行可选的真实 Brief 盲测效用检验）。
5. **完成判据**：目标项目均完成 Wiki-blind `cases/` 解码与 `wiki/` 去项目化提炼，零 `authority: human` 静默改动，`check` 退出码 `0`，离线阅读页已生成，并向用户呈现待审草稿清单、冲突议题、软警告（含 `missing_domain` / `catalog_bloat_hint`）与跳过的云占位文件。

### 分支 3：人机讨论与权威升格（Discuss & Lock）

1. 先用 `list`（按需辅以 `query`）拉出相关活页及邻页（避免重复建页或邻页口径矛盾），与实践者围绕六大领词就方法边界、`domain` 作用域、反例张力、PPT 里未写明的隐性取舍或页面合并拆分展开直接讨论。
2. 达成明确共识后，直接落盘更新纯净 Markdown：可改写正文与误用红线、补齐 `domain`、合并近义活页、向 `cases/` 补录单品牌/口述决策，或新建活页。
3. 凡经实践者亲口确认、修正或口述沉淀的活页，升格为 `authority: human`、`status: active`，写入当日 `last_verified`，并按 [知识包契约与提炼指南](references/schema-and-extraction.md) 中对应页型的复审周期设置 `stale_after`。
4. 同步更新 `index.md`、双向相对链接与 `log.md`，运行 `check` 验证零硬错。
5. **完成判据**：实践者确认的立场完整落盘并受 `authority: human` 保护，作用域、鲜度字段、双索引与跨页链接一致，`check` 退出码 `0`。

### 分支 4：收件箱吸收与鲜度共审（Evolve & Prune）

1. 加载 [知识包契约与提炼指南](references/schema-and-extraction.md)。
2. **零打扰轻投递**：若用户只在实战中随手记录一条方法失灵、反例、新变体或新避坑点，直接写入 `inbox/YYYY-MM-DD-<topic>.md` 即可收工，留待后续集中吸收。
3. **显式吸收、反例升维与鲜度治理**：运行 `check` 读取 `pending_inbox`、`human_review_due`（`stale_human_page`）、`stale_page`、`missing_domain`、`singleton_custom_types`、`isolated_graph_node`、`oversized_page` 与 `catalog_bloat_hint`：
   - 对 `authority: synthesized` 草稿页，可直接吸收收件箱便签、用反例重写更高维边界、补齐 `domain`、补链或拆分超长页。
   - **同族归并升维（Meta-Synthesis）**：若发现 4–5 篇同族 `recipe` 或 `method` 活页共享底层规律（或 `check` 触发 `catalog_bloat_hint` 体量提示），按参考手册提议合并升维为 1 篇更锋利的母页，并将旧页改标 `superseded` 迁入 `archive-index.md`，以融合而非堆页维持目录紧凑。
   - **人类权威页过期/冲突共审**：对 `human_review_due` 列出的每篇过期 `authority: human` 活页，以及与收件箱/新案例存在冲突的 `authority: human` 活页，**严禁静默覆写或自动延后 `stale_after`**；按 [知识包契约与提炼指南](references/schema-and-extraction.md) 中的冲突处置与过期共审规程主动发起人机复审讨论，待实践者拍板后落盘。
   - 与实践者一并确认 `singleton_custom_types`（归并同义词或保留为新涌现页型）；清理已吸收的 `inbox/*.md`，在 `log.md` 顶部追加本次变更。
4. 运行 `check` 清零硬错误，按需运行 `render` 同步离线阅读页。
5. **完成判据**：选定收件箱条目已吸收清理，每篇过期或冲突的人类权威页均经用户明确拍板落盘，退场页已完成双索引迁移，`check` 退出码 `0`。

### 分支 5：体检与离线阅读编译（Check & Render）

1. 运行 `check --text` 全面检查知识包；优先修复所有硬错误（断链、缺 `type`、孤儿页、`wiki/` 误放 `case`、双索引错位）直至退出码 `0`。
2. 若报告存在 `human_review_due`、`missing_domain`、`catalog_bloat_hint`、`pending_inbox` 或 `singleton_custom_types`，向用户清晰汇报并询问是否切入分支 4 处理。
3. 运行 `render` 生成零外链单文件离线阅读页并交付用户查阅；如需在页面上直接框选批注与返修，可按需调用 `planners-review-core` 零改动挂载。
4. **完成判据**：`check` 退出码 `0`，离线阅读页已重编译至最新内容，关键软治理项（尤其过期人类权威页、缺域提示与体量融合建议）已透明同步。
