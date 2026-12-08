# Starter Working Methods Wiki · Schema

本目录是一个独立的工作方法库，以纯净 Markdown 和简洁 YAML Frontmatter 为唯一真源。

## 目录结构（案例与方法分离）

```text
<bundle>/
├── SCHEMA.md          ← 本说明（结构、字段与维护约定）
├── index.md           ← 现行目录（仅列 active / draft 方法页，与 `list` 共同作为日常查页入口）
├── archive-index.md   ← 归档目录（仅列 archived / superseded 页面）
├── log.md             ← 倒序维护日志（最新记录在顶部）
├── cases/             ← 单项目案例底稿（保留背景、过程转折、单品牌细节与出处）
├── wiki/              ← 可迁移方法页（止步于 category 与 platform，不为单品牌建页）
└── inbox/             ← 反思暂存区（随时记一笔，后续统一整理）
```

## Frontmatter 约定（简洁无冗余字段、允许自由扩展）

解析器忽略未知自定义字段，可随时扩展：

```yaml
---
type: method          # 必填；5 类默认页型：method | recipe | expression | platform | category（允许按需新增）
domain: []            # platform 与 category 推荐填写（品类遵循「一核心品类一页」，如 [运动户外]），通用页留空
title: 页面标题        # 推荐（缺省取 H1）
status: draft         # active | draft | superseded | archived
authority: synthesized # human（人工确认，不自动覆盖，到期需复审） | synthesized（模型整理草稿）
applies_to: [proposal, bypage]  # 可选：下游按场景预筛
tags: []              # 可选：检索标签
sources:              # 推荐：对应的 cases/*.md 相对路径或外部出处（真实条数显示为 1案样本 / N案验证）
  - cases/example-case.md
last_verified: YYYY-MM-DD  # 可选：最近一次经人确认或验证日期
stale_after: YYYY-MM-DD    # 可选：复审到期日（platform 建议 3–6 个月，category 建议 6–12 个月）
---
```

`cases/*.md` 案例底稿使用 `type: case`（不能放进 `wiki/`），记录单品牌细节和 `raw_sources`（原始项目文件路径，供 `scan` 识别增量）。

## 六大提炼原则与写作约定

1. **去项目化（`De-contextualized`）**：客户专名和单品牌细节留在 `cases/`，`wiki/` 止步于 `category` 和 `platform`。
2. **一线增量（`Practitioner Delta`）**：只写模型靠通用知识难以稳定给出的隐性取舍、反直觉边界与一线经验，剔除教科书套话。
3. **规范命名（`Canonical Naming`）**：一页聚焦一个清晰主题，用实践者常喊的概念名作标题并配 `aliases`，不拼大杂烩。
4. **可证伪假设（`Falsifiable Hypothesis`）**：写清适用前提与避坑红线（`## 误用红线`），以 `sources` 真实条数呈现验证底数（`1案样本` 写明样本边界与失效前提）。
5. **反例驱动演进（`Counterexample Synthesis`）**：遇新案例冲突时推导出更高层边界；同类 4–5 篇 `recipe`/`method` 显露共同规律时合并成一篇总页，旧页移入 `archive-index.md`。
6. **论证推进（`Argumentative Progression`）**：`recipe` 和 `expression` 写清逻辑推进与页面承接，不列静态大纲清单。
7. **策略师语域与单品类边界**：使用精准克制的商业/广告策略师语域和业内常规用词，不生造复合黑话，也不写松散口语；`category` 遵循「一核心品类一页」。
8. **先看目录选页与过期复审**：日常查页优先用 `list`（或直接看 `index.md`）挑 3–5 篇读全文，按需补跑 `query`；活跃页变多时靠合并与归档保持精炼。`authority: human` 页面不自动覆盖，到期后由 `check` 标出（`stale_human_page` / `human_review_due`），需先找人讨论再决定沿用、修改还是归档。
