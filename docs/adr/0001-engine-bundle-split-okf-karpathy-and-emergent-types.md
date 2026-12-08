---
status: accepted
date: 2026-12-07
---

# 引擎与私有知识包分离、OKF + Karpathy 格式基座及两层涌现架构

## Context

前代 `planners-method-wiki` 将检索脚本与 33 篇专有策略方法硬绑在同一仓库，沿用自旧 JSON 管线转换而来的 11 模块固定结构与 7 段 `lens` 模板，页间零互链、21/33 缺页面表达结构，既无法直接开源（见库级 `ADR-0013`），也无法承载「如何做项目」与实战后持续演化的隐性工作知识。

## Decision

1. **硬切换更名为 `planners-methods` 并彻底分离引擎与知识本体**：归档旧 `planners-method-wiki`（保留旧 33 篇作为效果对照基线）；新 Skill 作为纯开源方法引擎，仅保留工作流、统一命令行工具（`scripts/methods.mjs`）与 2–3 篇脱敏示例夹具；实践者私有知识包独立落盘并通过 `--wiki-dir` → `PLANNERS_METHODS_DIR` → `~/.config/planners-methods/config.json` 三层发现链挂载。
2. **采用 Karpathy LLM Wiki 维护范式 + Google Open Knowledge Format（OKF）v0.1–v0.2 极简元数据层 + 权威锁**：以自描述 Knowledge Bundle、简洁无冗余字段且允许自由扩展的极简必填 `type` 消费模型、可信/溯源/鲜度信号（`sources`、`authority`、`status`、`last_verified`、`stale_after`）及相对 Markdown 图谱互链为真源；不引入 OKF v0.3 企业数据目录的重型 conformance / attested computation 机制。
3. **物理层只硬分 `cases/` 与 `wiki/` 两层，语义层用涌现式 `type` 替代强目录分桶**：硬守“单项目语境底稿 vs 去项目化通用方法”隔离红线；`wiki/` 内不按页型强拆子目录以保护破题逻辑、误用红线与页面表达结构的共置（Co-location），通过 frontmatter 的 `type` 与 `applies_to` 支撑下游 `planners-proposal` 与 `planners-bypage` 精准过滤。
4. **全自动工作区探索提炼优先 + 事后人机讨论升格**：引擎支持多源根与云盘安全降噪盘点（`scan`），先全自动产出 `authority: synthesized` 初版知识包，再通过对话接口接受实践者纠偏与口述补充，经人确认后升格为 `authority: human` 并受权威锁保护；日常实战反馈走 `inbox/` 轻投递 + 双索引退场。

## Considered Options

- **继续二合一私有并增量修补旧 33 篇（否决）**：旧库残留 B2 管线噪声、哈希 ID 与零互链骨架，修补成本高于重炼，且继续阻塞开源发布。
- **在 `wiki/` 下预设 `playbooks/` `methods/` `patterns/` `heuristics/` 四个硬子目录（否决）**：容易造成分类内耗并将天然共置的破题、避坑与页序强行肢解为多份碎片文件。
- **完全自由生长（不拆 `cases/` 也不设 `type`）（否决）**：多批项目后易出现项目事实污染通用方法、颗粒度两极分化及下游 `bypage` 检索失准。

## Consequences

- `planners-methods` 可直接按开源卫生门禁（零本机路径、零私有资产）公开发布。
- `planners-proposal` 与 `planners-bypage` 同步硬切至可选增强 `planners-methods`（消费 `scripts/methods.mjs query`），不保留 `planners-method-wiki` 兼容垫片。
- 知识包 `check` 门禁需同时承担 OKF 字段校验、图谱连通性、`type` 词表漂移提示、过期鲜度提醒与 `authority: human` 守卫职责。
