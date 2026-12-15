'use client'

// ---------------------------------------------------------------------------
// 市场刻度面板
//
// 刻度决定这堂课有没有张力：同一套资产，单位成本 45 与 82 是两门完全不同的课。
// 45 时「该不该涨价」是个假问题（不涨价最赚钱），82 时才是真问题。
//
// 过去刻度只来自学生开局手填的表单，于是教师排好一节课之后，课好不好
// 完全取决于学生填了什么。这里把它交给教师：留空的项不覆盖，用系统默认。
// ---------------------------------------------------------------------------

import { useActionState } from 'react'
import { Save } from 'lucide-react'
import { updateModeScenario, type AssetState } from '../../assets-actions'
import { AssetFeedback, TokenField } from '@/components/admin/asset-feedback'

const initial: AssetState = { status: 'idle', message: '' }

export interface ScenarioValues {
  basePrice?: number | null
  baseDemand?: number | null
  unitCost?: number | null
  budget?: number | null
  competitorStrength?: number | null
  rivalPrice?: number | null
  industry?: string | null
  product?: string | null
}

/** 系统默认刻度，只用来显示「留空会变成什么」 */
const DEFAULTS: Record<string, string> = {
  basePrice: '100',
  baseDemand: '2000',
  unitCost: '45',
  budget: '60000',
  competitorStrength: '0.5',
  rivalPrice: '95',
}

const FIELDS: { name: keyof ScenarioValues; label: string; hint: string; step?: string }[] = [
  { name: 'basePrice', label: '基准价（元）', hint: '市场惯例价，价格响应以它为锚' },
  { name: 'unitCost', label: '单位成本（元）', hint: '决定「涨不涨价」是不是真问题', step: '1' },
  { name: 'baseDemand', label: '需求上限（件）', hint: '转化率乘以它得到销量' },
  { name: 'budget', label: '每轮投放预算（元）', hint: '投放的上限' },
  { name: 'rivalPrice', label: '竞品定价（元）', hint: '仅营销方案实验使用' },
  { name: 'competitorStrength', label: '竞品强度 0–1', hint: '越高越会主动抢客', step: '0.05' },
]

export function ScenarioForm({
  modeKey,
  values,
  tokenRequired,
}: {
  modeKey: string
  values: ScenarioValues
  tokenRequired: boolean
}) {
  const [state, action, pending] = useActionState(updateModeScenario, initial)

  return (
    <section className="soft-card p-5">
      <h2 className="text-sm font-medium text-gray-700">市场刻度</h2>
      <p className="mt-1 max-w-3xl text-xs leading-relaxed text-gray-500">
        刻度决定这堂课有没有张力。同一套资产，单位成本 45 时「该不该涨价」是个假问题
        （不涨价最赚钱），82 时才是真问题。留空的项不覆盖，用系统默认值。
        学生开局表单仍可以改这些值——教师填的是默认，不是锁死。
      </p>

      <form action={action} className="mt-4 grid gap-3">
        <input type="hidden" name="key" value={modeKey} />
        <div className="grid gap-3 sm:grid-cols-3">
          {FIELDS.map((field) => {
            const current = values[field.name]
            return (
              <label key={field.name} className="text-xs text-gray-500">
                {field.label}
                <input
                  className="soft-input mt-1 w-full"
                  type="number"
                  name={field.name}
                  step={field.step}
                  defaultValue={current ?? ''}
                  placeholder={`默认 ${DEFAULTS[field.name] ?? '—'}`}
                />
                <span className="mt-1 block text-[11px] text-gray-400">{field.hint}</span>
              </label>
            )
          })}
          <label className="text-xs text-gray-500">
            行业
            <input
              className="soft-input mt-1 w-full"
              name="industry"
              defaultValue={values.industry ?? ''}
              placeholder="默认 新消费饮品"
            />
          </label>
          <label className="text-xs text-gray-500">
            产品
            <input
              className="soft-input mt-1 w-full"
              name="product"
              defaultValue={values.product ?? ''}
              placeholder="默认 气泡茶饮"
            />
          </label>
        </div>

        <AssetFeedback state={state} />

        <div className="flex flex-wrap items-center gap-3">
          <TokenField required={tokenRequired} />
          <button className="soft-btn soft-btn-primary min-h-9 px-3 text-xs" type="submit" disabled={pending}>
            <Save aria-hidden="true" size={14} className="mr-1" />
            {pending ? '保存中…' : '保存刻度'}
          </button>
          <span className="text-xs text-gray-400">之后开的局按这个刻度结算；已开出的局不受影响。</span>
        </div>
      </form>
    </section>
  )
}
