---
name: planners-methods
description: 检索与维护个人工作方法库（策略方法、提案叙事、页面表达、平台与品类经验）。用于：写方案前查方法与避坑点；从历史项目提炼初版方法库；讨论修改并锁定个人认可的判断；整理日常反思、复审过期页或导出离线阅读页。
---

# Planners Methods

> 来源：阿祖不看 TVC · [demyth.info](https://demyth.info) · `Lawyif@163.com`。保留 Skill 与离线阅读页的来源识别；最终客户交付物的署名按项目约定处理。

术语见 [词表](GLOSSARY.md)；目录协议、5 类默认页型与复审周期、六大提炼原则、写作底线及过期复审细则见 [参考手册](references/schema-and-extraction.md)。

## 目标与判据（OKR）

- **目标（Objective）**：将历史项目与实战复盘中的隐性经验沉淀为独立于本 Skill 代码的本地 Markdown `知识包（Knowledge Bundle）`，写方案前先看目录挑页查阅，并在实战反例中持续演进。
- **核心边界**：
  - **代码与内容分离、案例与方法分开**：本 Skill 只提供工具与协议（内置示例仅作演示）；单项目与单品牌细节留在 `cases/`，跨项目可复用方法进入 `wiki/`（抽象止步于 `category` 与 `platform`）。
  - **先看目录再读正文**：查方法优先运行 `list`（或读 `index.md`）挑 3–5 篇直读全文，仅搜特定词或关联邻页时补跑 `query`。
  - **权威锁与适用边界**：`authority: human` 页面不静默改写，到期或遇冲突交用户拍板；方法页仅启发思路与避坑，不充当一手事实来源或替代事实核查。

## 工具（Tools）

`<M>` 为本 Skill 根目录；唯一入口 `node "<M>/scripts/methods.mjs" <command>`，完整参数与退出码以 `<command> --help` 为准（默认 JSON，加 `--text` 输出文本）：

| 命令 | 用途 | 调用时机（Seam） | 结果消费 |
|---|---|---|---|
| `init` / `use` / `config` | 初始化知识包、切换绑定目录或查看配置 | 首次建库、换库或起步探测时 | 检查 `configured`；下游探测加 `--optional` |
| `list` | **主入口**：单行列出全部现行方法页的类型、领域、样本数与摘要 | 写方案、研讨或改页查重前优先运行 | 扫目录（或 `index.md`）挑 3–5 篇读全文 |
| `query [keywords...]` | **辅助查词**：按关键词定位冷门概念、反查案例或展开关联邻页 | 精确搜词或沿链接追上下文时补用 | 读匹配结果、避坑红线与前 5 条邻页 |
| `scan` / `extract` | 扫描历史项目（跳过媒体缓存与云占位）并抽取正文 | 提炼初版或增量补扫新项目时 | 按资料密度分流精读；汇总跳过项（`cloud_only`） |
| `check` | 校验硬错误并列出过期页、收件箱等治理提醒 | 每次写入、修订、合并或归档后 | 清零硬错（退出码 `0`），过期人工页交用户拍板 |
| `render` | 生成零外链单文件离线阅读页（`wiki-viewer.html`） | 初版提炼、批量更新或全景查阅时 | 打开 HTML 查阅；用户需要批注时调用 `planners-annotate` |

## 执行路线（Playbook）

先跑 `config` 确认当前绑定目录（非下游 `--optional` 且未绑定时，先与用户确认路径再运行 `init --use` 或 `use`，勿将内置示例当真实库），再进入对应分支：

### 分支 1：查方法与应用（Query）
- 先运行 `list --text`（或读 `index.md`；下游按需加 `--applies-to` / `--optional`）挑 **3–5 篇**读全文，仅搜词或追邻页时补跑 `query`。优先采纳未过期 `authority: human` 页，留意 `domain`、样本数与页首避坑红线；命中 `needs_human_review: true` 时先向用户确认沿用、修改或归档。
- **完成判据**：给出贴合当次项目的方法建议与避坑提醒，记下采纳页面的 `concept_id`（优先取 frontmatter `id`，否则为去掉 `.md` 的库内相对路径，如 `wiki/<slug>`），且未将方法页当一手事实。

### 分支 2：从历史项目提炼（Auto-Ingest）
- 先读 [参考手册](references/schema-and-extraction.md)。运行 `scan`（增量加 `--only-pending`）并按两步隔离提炼先不看 `wiki/` 写出单项目底稿 `cases/<slug>.md`；随后**向用户汇报扫描范围、跳过的 `cloud_only` 文件与案例底稿并停顿确认**。获确认后再跑 `list` 对照现有 `wiki/` 按手册原则提炼或更新方法页（若与 `authority: human` 冲突，保留原页并在 `inbox/` 写冲突提案交用户裁决），更新 `index.md` 与 `log.md`，跑通 `check` 与 `render`。
- **完成判据**：范围与底稿已经用户确认，未静默改动任何 `authority: human` 页，`check` 退出码 `0`，离线阅读页已生成，并汇报待审草稿、冲突项、治理提醒与跳过的云文件。

### 分支 3：讨论修改与锁定（Discuss & Lock）
- 先跑 `list`（按需补 `query`）查重并调出相关页及邻页，与用户对齐边界、反例或拆并。达成共识后改写对应 Markdown；经用户确认或口述沉淀的页面设为 `authority: human`、`status: active`，更新当日 `last_verified`，并按 [参考手册](references/schema-and-extraction.md) 中的页型复审周期表设定 `stale_after`。同步更新 `index.md`、跨页链接与 `log.md`，跑通 `check`。
- **完成判据**：用户确认立场已落盘并受 `authority: human` 保护，`stale_after` 已按页型周期设置，索引与链接一致，`check` 退出码 `0`。

### 分支 4：整理反思与清理过期页（Evolve & Prune）
- 先读 [参考手册](references/schema-and-extraction.md)。单条反思直接写入 `inbox/YYYY-MM-DD-<topic>.md` 即可收工；集中整理时跑 `check`，按手册吸收收件箱、合并同类草稿并归档旧页至 `archive-index.md`，对到期或冲突的 `authority: human` 页面逐一交用户拍板后更新 `log.md`，重跑 `check` 并按需 `render`。
- **完成判据**：选定收件箱条目已吸收，每篇到期或冲突人工页均经用户拍板处理，归档页已迁入 `archive-index.md`，`check` 退出码 `0`。

### 分支 5：体检与导出阅读页（Check & Render）
- 运行 `check --text` 清零硬错，向用户汇报过期人工页与治理提醒并询问是否切入分支 4，随后运行 `render` 更新离线阅读页。
- **完成判据**：`check` 退出码 `0`，离线阅读页已重编，关键治理提醒已同步给用户。

### 可选网页批注

普通阅读无需安装。仅在用户要求批注 HTML 时，在 `planners-annotate` 目录运行 `node scripts/annotate.mjs --entry <产物.html> --json`，按该 Skill 指引打开副本。缺失时提示 `npx skills add thePlannerIvan/planners-annotate` 和 `npx skills add thePlannerIvan/planners-review-core`。批注只作待确认建议，保留原始证据与人工锁定内容。经确认后按入库流程更新并重建阅读页。
