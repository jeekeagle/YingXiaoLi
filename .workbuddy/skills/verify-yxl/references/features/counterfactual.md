# 反事实拆解课（counterfactual_lab）

`/counterfactual` 与 `/counterfactual/[id]` —— 同一个决策，两个世界：真实世界 vs 改动条件后的世界，看结构性差值并归因。

## Sub-features

- 情境 brief 与开局
- 运行两个世界并给出结果（利润、份额、转化率）
- 结构性差值（`shift`）
- 归因填写（`AttributionForm`）
- 追问者（`cf_probe`）：按约束驳回错误归因并追问
- 总结

## How to get to it (user POV)

打开 `/counterfactual`，选反事实拆解课开局进入 `/counterfactual/[id]`；读情境 → 结算 → 看差值 → 填归因 → 回应追问者。

## 怎么验证

- 跑 `npx tsx scripts/smoke-new-modes.ts`：开局 → 结算 → 等「结构性差值」→ 填归因 → 等「你已经写下的归因」→ 追问者出现。
- 断言示例：真实世界利润 16,300、改动世界 11,020、结构性差值 −5,280 元、转化率持平。
- 查库：运行记录、归因落库；刷新后归因与追问仍在。

## Gotchas

- 模型端点 429 会让追问者报错；新库 `model_capabilities` 为空时回退链不生效，测前先 `YXL_DATA_DIR=... npm run model:setup`。
- 追问者会按约束驳回「成本涨了所以差了」这类归因，并追问「你原来哪条判断给出不同答案」；这是设计，不是失败。
- 两个世界必须同 seed 对比，否则差值不可信。
- 反事实没有扫码入口，学生从 `/counterfactual` 进入。
