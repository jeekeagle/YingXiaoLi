# 模型能力与全站概览

`/ops/models` 与 `/ops` —— 五类模型能力的多端点回退链；运营方的全站概览。

## Sub-features

- 模型能力：LLM / TTS / ASR / IMAGE 等，每类可排多个端点、按优先级回退
- 密钥支持 `env:NAME` 引用环境变量（不落库明文）
- 全站概览：学校列表、配额用量
- 运营方登录落地 `/ops`

## How to get to it (user POV)

配置线侧栏点「模型能力」进入 `/ops/models`、点「全站概览」进入 `/ops`；运营方登录后直接落在 `/ops`。

## 怎么验证

- 跑 `npm run model:failover`：把主端点临时指向必然失败的地址，断言调用仍成功且命中备用端点，测完恢复。
- 跑 `YXL_DATA_DIR=<库> npm run model:setup`：从 `.env.local` 写入端点并探活，输出「回退链就绪」。
- 查库 `model_capabilities` 行；刷新页面回读一致。
- `curl localhost:3001/api/health` 的模型状态与页面一致。

## Gotchas

- `model_capabilities` 表没有 `tenant_id`，全平台一份；保存要 `settings.manage_platform`（运营方）。
- 新库这张表是空的，走 `builtinConfig` 只读 `YXL_LLM_*` 单端点，回退链不生效；测模型前先 `model:setup`。
- 主端点 429 会表现为「模型不说话」；先看 `/api/health` 与调用日志再怀疑代码。
- 密钥用 `env:NAME` 引用，不要把明文写进库。
