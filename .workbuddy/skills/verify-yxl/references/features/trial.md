# 证据质证课（evidence_trial）

`/trial` 与 `/trial/[id]` —— 拆掉一份读起来很顺的报告：指认缺陷、面对作者反驳、决定坚持还是撤回、最后判分。

## Sub-features

- 报告阅读（`ReportView`）：报告正文与数据表，**不含缺陷标注**
- 指认缺陷（`ChallengeForm`）：选句子 + 选缺陷类型（`FlawKind`），有回合限制
- 作者反驳：模型生成的反驳文本
- 交叉质证（`CrossForm`）：逐条点「坚持这条指认」或「撤回」
- 判分（`SettleForm`）：命中 / 半命中 / 误判 / 漏报，裁判给出结论

## How to get to it (user POV)

打开 `/trial`，选证据质证课开局进入 `/trial/[id]`；读报告 → 指认 → 等作者反驳 → 交叉质证 → 判分。

## 怎么验证

- 跑 `npx tsx scripts/smoke-new-modes.ts`：开局后断言报告含 S2 且不含「为什么站不住 / 把观察当成了推断」；指认 S2（`causal_leap`）与 S5（`weak_sample`）；等「作者反驳：」出现；全部点「坚持这条指认」；确认；判分 4/12。
- 查库：指认、反驳、坚持/撤回、分数都落库；刷新后回读一致。
- 允许提前进入交叉质证：`read`/`challenge` 阶段且已有指认时出现「进入交叉质证」。

## Gotchas

- 报告绝不能泄露缺陷标注，否则整道题失去意义；断言要专门查这句话不存在。
- `CrossForm` 曾用复选框「未勾选=默认坚持」，替学生做了判断；现在每条必须显式点按钮，检查 `aria-pressed`。
- 判分只在 `verdict` 阶段显示 `SettleForm`；别在别的阶段找它。
- `trial/actions.ts` 是 `'use server'` 文件，不能导出 `CHALLENGE_KIND_OPTIONS` 之类的常量。
