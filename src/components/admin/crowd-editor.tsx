'use client'

// ---------------------------------------------------------------------------
// 画像编辑器：改 JSON → 预览 → 保存
//
// 三个动作分开的理由：
//   预览  只算不存，固定 seed，同一个画像永远得到同一批人，可以反复比
//   保存  立刻换掉正在用的那批人
//   抽样  存每轮发声人数，与画像无关，随时可改
//
// 预览必须用固定 seed：改一个数字再预览两次，得到两批不同的人，
// 教师就无法判断「这次偏离变小是我改对了，还是恰好换了一批人」。
// 保存刻意用带时间戳的 seed：两次课不该用完全相同的一批样本。
// ---------------------------------------------------------------------------

import { useActionState, useState } from 'react'
import {
  previewCrowdProfile,
  updateCrowdProfile,
  updateCrowdSampling,
  type AssetState,
} from '@/app/(workspace)/admin/assets-actions'
import { AssetFeedback, TokenField } from './asset-feedback'
import { DimensionBar, MemberTable, QuotaList, STATUS_LABEL, statusTone } from './crowd-visuals'

const initial: AssetState = { status: 'idle', message: '' }

export function CrowdEditor({
  crowdKey,
  size,
  profile,
  speakPerRound,
  strategy,
  tokenRequired,
  /** 画像里的维度名与取值名，给预览结果画表格用 */
  dimensionNames,
  labels,
}: {
  crowdKey: string
  size: number
  profile: string
  speakPerRound: number
  strategy: string
  tokenRequired: boolean
  dimensionNames: { key: string; name: string }[]
  labels: Record<string, string>
}) {
  const [previewState, previewAction, previewPending] = useActionState(previewCrowdProfile, initial)
  const [saveState, saveAction, savePending] = useActionState(updateCrowdProfile, initial)
  const [sampleState, sampleAction, samplePending] = useActionState(updateCrowdSampling, initial)
  const [draft, setDraft] = useState(profile)
  const [draftSize, setDraftSize] = useState(size)
  const [open, setOpen] = useState(false)

  const preview = previewState.preview
  const dirty = draft !== profile

  return (
    <div className="mt-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="soft-btn soft-btn-ghost min-h-10 px-4 text-sm"
          aria-expanded={open}
        >
          {open ? '收起画像编辑器' : '改画像 / 重新生成人群'}
        </button>
        {dirty ? <span className="text-xs text-amber-700">画像有未保存的改动</span> : null}
      </div>

      {open ? (
        <div className="rounded-2xl bg-slate-50 p-4">
          <p className="text-xs leading-relaxed text-gray-500">
            画像是这份人群的<strong>设计图</strong>：维度空间（用什么坐标系描述人）、分布（各类人占多少）、
            相关（哪些属性必须一起出现）、配额（特定组合至少占多少）、原型人群（分层的锚点与连续画像）。
            成员是它的采样结果——改画像必须重新生成成员，否则偏离校验会报假红。
          </p>

          <label className="mt-3 block text-xs text-gray-500">
            画像 JSON
            <textarea
              className="soft-input mt-1 min-h-80 w-full font-mono text-xs leading-relaxed"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
            />
          </label>

          <label className="mt-3 block w-32 text-xs text-gray-500">
            重新生成人数
            <input
              type="number"
              min="1"
              max="5000"
              className="soft-input mt-1 w-28"
              value={draftSize}
              onChange={(event) => setDraftSize(Number(event.target.value) || 0)}
            />
          </label>

          {/* 预览与保存读同一份 state，各自提交：预览不落库，保存才落库 */}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <form action={previewAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="key" value={crowdKey} />
              <input type="hidden" name="profile" value={draft} />
              <input type="hidden" name="size" value={draftSize} />
              <TokenField required={tokenRequired} />
              <button className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" type="submit" disabled={previewPending}>
                {previewPending ? '生成中…' : '预览这批人'}
              </button>
            </form>

            <form action={saveAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="key" value={crowdKey} />
              <input type="hidden" name="profile" value={draft} />
              <input type="hidden" name="size" value={draftSize} />
              <TokenField required={tokenRequired} />
              <button className="soft-btn soft-btn-primary min-h-10 px-4 text-sm" type="submit" disabled={savePending}>
                {savePending ? '重算中…' : '保存并替换现有人群'}
              </button>
            </form>
          </div>

          <div className="mt-2 space-y-1">
            <AssetFeedback state={previewState} />
            <AssetFeedback state={saveState} />
          </div>

          {preview ? (
            <div className="mt-4 space-y-4 rounded-xl bg-white p-4 ring-1 ring-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-gray-700">预览：{preview.size} 人（尚未保存）</p>
                <span className={`soft-badge ${statusTone(preview.validity.status).badge}`}>
                  平均偏离 {preview.validity.meanTvd} · {STATUS_LABEL[preview.validity.status]}
                </span>
              </div>

              {preview.warnings.length ? (
                <ul className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                  {preview.warnings.map((warning) => (
                    <li key={warning}>· {warning}</li>
                  ))}
                </ul>
              ) : null}

              <div>
                <p className="text-xs text-gray-500">
                  名额分配：{preview.allocation.map((item) => `${item.label} ${item.size} 人`).join(' / ')}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  结构修补：相关性 {preview.repairs.association} 次、配额 {preview.repairs.quota} 次
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {preview.validity.byDimension.map((dimension) => (
                  <DimensionBar key={dimension.key} dimension={dimension} />
                ))}
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-gray-600">交叉配额</p>
                <QuotaList quotas={preview.validity.quotas} labels={labels} />
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-gray-600">这批人里的前 {preview.sample.length} 个</p>
                <MemberTable members={preview.sample} dimensionNames={dimensionNames} labels={labels} />
              </div>
            </div>
          ) : null}

          <p className="mt-3 text-[11px] leading-relaxed text-gray-400">
            预览用固定 seed，同一个画像永远得到同一批人，所以改一处再预览能比出差异。
            保存会用新的 seed 重算一次——两次课不该用完全相同的一批样本。
          </p>
        </div>
      ) : null}

      {/* 抽样与画像无关：改它不影响这批人是谁，只影响每轮让几个人开口 */}
      <form action={sampleAction} className="flex flex-wrap items-end gap-3 rounded-xl bg-slate-50 p-3">
        <input type="hidden" name="key" value={crowdKey} />
        <label className="text-xs text-gray-500">
          每轮发声人数
          <input
            name="speakPerRound"
            type="number"
            min="0"
            max="30"
            className="soft-input mt-1 w-28"
            defaultValue={speakPerRound}
          />
        </label>
        <label className="text-xs text-gray-500">
          抽样策略
          <select name="strategy" className="soft-input mt-1 min-w-36" defaultValue={strategy}>
            <option value="stratified">分层轮转</option>
            <option value="random">纯随机</option>
            <option value="outlier">极端样本</option>
          </select>
        </label>
        <TokenField required={tokenRequired} />
        <button className="soft-btn soft-btn-secondary min-h-10 px-4 text-sm" type="submit" disabled={samplePending}>
          {samplePending ? '保存中…' : '保存抽样'}
        </button>
        <AssetFeedback state={sampleState} />
        <p className="w-full text-[11px] leading-relaxed text-gray-400">
          改抽样不影响这批人是谁，只影响每轮让几个人开口说话。设成 0 就是纯数值实验——没有人说话，但结算照常。
        </p>
      </form>
    </div>
  )
}
