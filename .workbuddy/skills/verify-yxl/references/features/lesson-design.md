# 教学设计（/prep/[topicId]/design）

每个课次一份独立的教学设计文档：教学目标、教学过程、需要同学们做的事，外加教师备课思考；可以语音说想法、上传教材，让智能体自动备课。

## Sub-features

- 独立页面 `/prep/[topicId]/design`，与材料册 `/prep/[topicId]` 并列
- 三段文档：教学目标（可分层级、带判定依据）/ 教学过程（环节、时长、教师动作、学生动作、证据）/ 需要同学们做的事（课前/课中/课后、交付物）
- 手动编辑：增删条目、调整环节顺序、教师备课思考
- 备课想法输入框（`textarea[name="intent"]`，≤2000 字）+ 语音输入 `VoiceIntent`：Chrome/Edge 走浏览器 `SpeechRecognition` 边说边出字；不支持时退回录音上传 `/api/asr`；识别文字只追加进输入框，不自动提交
- 附加资料：PDF / Word / TXT / Markdown / CSV 上传 → 服务端提取正文存 `topics.design_inputs`（单份 ≤15MB、最多 8 份、单份保留 ≤20000 字）；图片不 OCR，如实写「未提取到文字」；可逐份移除
- 「让智能体自动备课 / 让智能体重写一版」：`design_planner` v2 读 `{{intent}}` + `{{materials}}`（附件正文，单份 ≤3000 字、总预算 9000 字）+ 这次课的模式目标与阶段编排，把草稿填进编辑器（不自动保存）；提示写明「起草时读了 N 份附件（约 X 字）」
- 降级：模型不可用或输出不可用时出「规则草稿」（搬模式目标与阶段，不读附件，提示里会说明）
- 只读角色（助教）能看不能改；页尾「这节课的教学介质」卡片链到材料册

## How to get to it (user POV)

- 备课台 `/prep` 每个课次行上的「写教学设计 / 教学设计」按钮
- 材料册 `/prep/[topicId]` 页头右侧「教学设计」
- 课程与课次页 `/courses/[id]` 课次行上的「教学设计」

## 怎么验证

- 从 `/prep` 点进某课次「写教学设计」，落到 `/prep/<id>/design`：想法输入框、语音按钮（`aria-label="语音输入想法"`）、附加资料区、四段区块都在。
- 点语音按钮：headless 无麦克风权限时出现可读提示（如「没有拿到麦克风权限…」），不是静默失败；有麦克风的 Chrome/Edge 显示「正在听…」并出字。
- 选一份 docx 与一份 pdf 点「上传」→ 出现「已添加《…》，提取到 N 字…」，列表显示格式徽标与字数；刷新后附件仍在。
- 写一段想法 → 点「让智能体自动备课」→ 出现「智能体草稿：…」与「起草时读了 N 份附件（约 X 字）。」；目标、环节、任务回填，内容能落到附件里的例子/术语（真实模型约 30–90 秒）。
- 点「保存教学设计」→「教学设计已保存。」→ 刷新：目标条数与非空内容还在，页脚显示「最近一次起草：智能体 design_planner v2」。
- 点某份附件的移除按钮 →「已移除附件。」→ 刷新：该份消失、其余保留。
- 副作用：`topics.design` 与 `topics.design_inputs` 写入；审计 `lesson.design.save` / `lesson.design.draft`（detail 带 `materialFiles/materialChars`）/ `lesson.design.attachment.add` / `lesson.design.attachment.remove`。
- 降级：模型不可用时提示写「规则草稿」，并注明规则草稿不会读取上传的附件。

## Gotchas

- 起草只读不写：草稿必须点保存才落库；`design_inputs` 与 `design` 分开存，换附件重新起草不会冲掉已保存的设计。
- 附件只存提取出的正文（不存原始二进制）；图片不 OCR（`image:0`）；扫描版 PDF（提取 <20 字）判为未提取到文字。
- `/api/asr` 需要管理员配语音识别模型（当前 `asr:0` 未配），无浏览器识别能力时提示先打字，不假装在听。
- 智能体输入里不要放案例 outcome 或学生会话事实——教学设计是课前写的。
- `topics.design` 走 `normalizeDesign`、`design_inputs` 走 `normalizeDesignInputs` 收口；不要绕过直接写库。
- 保存会沿用库里的 `generatedBy`，客户端没回传时不要清掉。
- 升级内置提示词靠递增种子里的 `version`（`design_planner` 现为 v2）：`onConflictDoNothing` 按 `(tenant_id, key, version)` 插新行，旧版本留存；存量库需重跑 `npm run db:seed`。
- 附件解析依赖 `unpdf` / `mammoth`，已列进 `next.config.ts` 的 `serverExternalPackages`。
