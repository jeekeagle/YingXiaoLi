'use client'

import { useActionState, useState } from 'react'
import { VoiceInput } from '@/app/_components/voice-input'
import { QuickFill, type DemoPreset } from '@/app/_components/quick-fill'
import { startCaseReview, type StartState } from './actions'

const initial: StartState = {}

export function PlanForm({
  cases,
  voiceEnabled = true,
  demos = [],
}: {
  cases: { id: string; name: string; industry: string | null; level: string }[]
  voiceEnabled?: boolean
  demos?: DemoPreset[]
}) {
  const [state, action, pending] = useActionState(startCaseReview, initial)
  const [budget, setBudget] = useState('300000')
  const [content, setContent] = useState('80000')
  const [ads, setAds] = useState('160000')
  const [channel, setChannel] = useState('60000')

  // 这四项是受控输入：一键填入改的是 DOM，state 得跟着走，
  // 否则下一行「三项合计」的校验还在按旧值算，会立刻报预算对不上。
  const syncField = (name: string, value: string) => {
    if (name === 'budget') setBudget(value)
    else if (name === 'content') setContent(value)
    else if (name === 'ads') setAds(value)
    else if (name === 'channel') setChannel(value)
  }

  const allocated = [content, ads, channel].reduce((acc, value) => acc + (Number(value) || 0), 0)
  const total = Number(budget) || 0
  const gap = total > 0 ? (allocated - total) / total : 0
  const gapText = total === 0
    ? '还没填总预算'
    : Math.abs(gap) <= 0.02
      ? `三项合计 ${allocated.toLocaleString('zh-CN')} 元，与总预算一致`
      : `三项合计 ${allocated.toLocaleString('zh-CN')} 元，与总预算差 ${Math.abs(allocated - total).toLocaleString('zh-CN')} 元（${(Math.abs(gap) * 100).toFixed(1)}%）`

  return (
    <>
      <QuickFill formId="case-plan-form" presets={demos} heading="一键演示 · 方案评审课" onField={syncField} />
      <form id="case-plan-form" action={action} className="soft-card p-6 sm:p-8">
      <h2 className="text-lg">写一份能被算账的方案</h2>
      <p className="mt-1 max-w-2xl text-sm leading-relaxed text-gray-500">
        这份表单故意要求填数字。评审团的第一件事不是读你的文案，是核对这笔钱花出去能不能收回来——
        填不出来的那一项，通常就是还没想清楚的地方。
      </p>

      <fieldset className="mt-6">
        <legend className="text-sm font-medium text-gray-700">一、这是给谁做的</legend>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="text-sm text-gray-600">
            案例情境（可选）
            <select name="caseId" className="soft-input mt-1 w-full" defaultValue="">
              <option value="">自己写情境，不套案例</option>
              {cases.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.industry ? `（${item.industry}）` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-gray-600">
            产品 / 品牌
            <input name="brand" className="soft-input mt-1 w-full" placeholder="例如 气泡茶饮「清汀」0 糖系列" required />
          </label>
          <label className="text-sm text-gray-600 sm:col-span-2">
            目标人群
            <textarea
              id="plan-audience"
              name="audience"
              rows={2}
              className="soft-input mt-1 w-full"
              placeholder="写给一个人，不要写给人群：谁、在什么时刻、为什么会掏钱"
              required
            />
            {voiceEnabled ? <VoiceInput targetId="plan-audience" label="说出来，转成文字" className="mt-2" /> : null}
          </label>
          <label className="text-sm text-gray-600 sm:col-span-2">
            定位主张（一句话，能被复述）
            <input name="positioning" className="soft-input mt-1 w-full" placeholder="例如 加班到十点的人，喝不胖的甜" required />
          </label>
        </div>
      </fieldset>

      <fieldset className="mt-8 border-t border-gray-100 pt-6">
        <legend className="text-sm font-medium text-gray-700">二、定价与单位成本</legend>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <label className="text-sm text-gray-600">
            零售价（元）
            <input name="price" type="number" step="0.01" min="0.01" className="soft-input mt-1 w-full" defaultValue="28" required />
          </label>
          <label className="text-sm text-gray-600">
            单位变动成本（元）
            <input name="unitCost" type="number" step="0.01" min="0" className="soft-input mt-1 w-full" defaultValue="9" required />
          </label>
          <label className="text-sm text-gray-600">
            渠道扣点（0–1）
            <input name="channelCut" type="number" step="0.01" min="0" max="0.95" className="soft-input mt-1 w-full" defaultValue="0.25" required />
          </label>
        </div>
      </fieldset>

      <fieldset className="mt-8 border-t border-gray-100 pt-6">
        <legend className="text-sm font-medium text-gray-700">三、钱怎么花</legend>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm text-gray-600">
            传播与渠道总预算（元）
            <input
              name="budget" type="number" min="0" step="100" className="soft-input mt-1 w-full"
              value={budget} onChange={(event) => setBudget(event.target.value)} required
            />
          </label>
          <label className="text-sm text-gray-600">
            内容制作（元）
            <input
              name="content" type="number" min="0" step="100" className="soft-input mt-1 w-full"
              value={content} onChange={(event) => setContent(event.target.value)} required
            />
          </label>
          <label className="text-sm text-gray-600">
            投流买量（元）
            <input
              name="ads" type="number" min="0" step="100" className="soft-input mt-1 w-full"
              value={ads} onChange={(event) => setAds(event.target.value)} required
            />
          </label>
          <label className="text-sm text-gray-600">
            渠道与门店（元）
            <input
              name="channel" type="number" min="0" step="100" className="soft-input mt-1 w-full"
              value={channel} onChange={(event) => setChannel(event.target.value)} required
            />
          </label>
        </div>
        <p className={`mt-2 text-xs ${total > 0 && Math.abs(gap) > 0.02 ? 'text-amber-700' : 'text-gray-400'}`}>{gapText}</p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm text-gray-600">
            计划期内预计新增客户（人）
            <input name="targetCustomers" type="number" min="0" step="100" className="soft-input mt-1 w-full" defaultValue="6000" required />
          </label>
          <label className="text-sm text-gray-600">
            预计人均复购次数
            <input name="expectedRepeat" type="number" min="0" step="0.1" className="soft-input mt-1 w-full" defaultValue="1.5" required />
          </label>
        </div>
      </fieldset>

      <fieldset className="mt-8 border-t border-gray-100 pt-6">
        <legend className="text-sm font-medium text-gray-700">四、你认为最可能失效的地方</legend>
        <label className="mt-3 block text-sm text-gray-600">
          关键风险与验证方式
          <textarea
            id="plan-risks"
            name="risks"
            rows={2}
            className="soft-input mt-1 w-full"
            placeholder="指出一个假设，并说清用什么指标、在多长时间内判断它是否成立"
            required
          />
          {voiceEnabled ? <VoiceInput targetId="plan-risks" label="说出来，转成文字" className="mt-2" /> : null}
        </label>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-sm text-gray-600">
            学号 / 昵称
            <input name="studentId" className="soft-input mt-1 w-full" placeholder="用于归档这次评审" required />
          </label>
          <label className="text-sm text-gray-600">
            姓名（可选）
            <input name="studentName" className="soft-input mt-1 w-full" placeholder="展示用" />
          </label>
        </div>
      </fieldset>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button type="submit" className="soft-btn soft-btn-primary min-h-11 px-6" disabled={pending}>
          {pending ? '正在建档…' : '提交方案，等评审'}
        </button>
        <span role={state.error ? 'alert' : undefined} className="text-sm text-red-600">
          {state.error ?? ''}
        </span>
      </div>
      <p className="mt-4 text-xs text-gray-400">
        提交后先做一部分硬检查：预算加总、单位贡献毛利、获客回本。这些是算出来的，不是评审说的。
      </p>
      </form>
    </>
  )
}
