---
status: accepted
date: 2026-12-07
---

# 收敛至 5 核心种子页型、六大演进领词与开放带标检索

## Context

v1.0 首版采用 7 个起手页型（`playbook` / `method` / `pattern` / `heuristic` / `comparison` / `platform` / `domain-craft`），在实盘演练中暴露出三处摩擦：`playbook`/`pattern`/`domain-craft` 边界重叠且缺乏“叙事组织”与“单页呈现语法”的清晰切分；缺少平台/品类作用域标识时，单品牌起步的行业认知容易被误读为普适铁律，但若做硬隔离又会切断跨品类类比启发；单纯靠冗长提炼清单约束模型，既容易流于形式又难以驱动冲突升维与同族归并。

## Decision

1. **以 5 个不重叠的默认页型（`Seed Types`）替代旧 7 词，保留极简宽容元数据扩展**：`STARTER_TYPES` 收敛为 `method`（单点分析/策略工具）、`recipe`（叙事配方与推进节奏）、`expression`（单页/局部多页页面表达）、`platform`（高时效平台实战）与 `category`（品类实战认知）；单品牌专属知识严格留在 `cases/`，`wiki/` 止步于 `category` 与 `platform`。消费端保持宽容元数据解析，5 类默认页型外的新词仍可自然涌现，仅在单次出现时作软治理提示。
2. **引入可选 `domain` 与诚实 `sources` 样本量，采用默认开放带标检索**：为 `platform` / `category` 提供可选字符串数组 `domain`（缺省仅发 `missing_domain` 软警告，永不阻断），拒绝主观数字 `confidence` 字段，改以 `sources` 真实条数在 CLI 与离线阅读页显式呈现 `1案样本` / `N案验证`。`query` 默认开放检索全部现行活页并带标展示 `[type · domain | authority | status | 样本量]`，同时支持可重复 `--domain` 按需收敛至“通用页 + 命中作用域页”。
3. **用六大演进领词 + Wiki-blind 先解码治理知识生长**：在契约与剧本中以 `De-contextualized`、`Practitioner Delta`、`Canonical Naming`、`Falsifiable Hypothesis`、`Counterexample Synthesis`（含反例挑战与同族 Meta-Synthesis）及 `Argumentative Progression` 替代重型弱模型清单，要求自动蒸馏先不读 `wiki/` 独立解码 `cases/` 以防锚定。

## Considered Options

- **继续维护 7 个起手词并新增主观 `confidence: 0..1` 字段（否决）**：7 词中 `comparison` / `heuristic` / `playbook` 粒度重叠，`domain-craft` 易诱发单品牌活页泄漏；模型手填的数字置信度既缺乏校准基线，又不如真实 `sources` 案例数诚实。
- **在 `query` 中默认隐藏未匹配 `--domain` 的 `platform`/`category` 页（否决）**：策略提案常依赖跨品类类比迁移，默认强隔离会造成隐性漏召回；默认开放并显式贴标，既保留启发带宽又把边界判断交给调用方。

## Consequences

- `examples/starter-bundle/`、离线阅读页中文类型映射及 CLI `query --text` 同步切换至 5 种子与 `domain` / `source_count` 展示。
- 已有私有知识包若仍含 `heuristic` / `pattern` 等旧页型，因宽容元数据解析不会崩溃，可在复盘时按 `singleton_custom_types` 软提示平滑迁移或保留。
- 下游 `planners-proposal` 与 `planners-bypage` 沿用 `--applies-to` 与 `--optional` 接口，零破坏性升级，且可直接消费带作用域与样本底数的检索结果。
