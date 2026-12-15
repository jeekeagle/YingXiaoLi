// ---------------------------------------------------------------------------
// 设置项定义（纯数据，客户端也能导入——不要在这里引入数据库）
// ---------------------------------------------------------------------------

export type SettingType = 'text' | 'boolean' | 'number'

export interface SettingDef {
  key: string
  label: string
  type: SettingType
  defaultValue: string | boolean | number
  hint: string
  /** number 类型的取值区间 */
  min?: number
  max?: number
}

export const SETTING_DEFS: SettingDef[] = [
  {
    key: 'platform.name',
    label: '平台名称',
    type: 'text',
    defaultValue: '营小理',
    hint: '出现在首页标题与浏览器标题里，换学校/换课程时可以改。',
  },
  {
    key: 'platform.tagline',
    label: '平台一句话定位',
    type: 'text',
    defaultValue: '平台供给能力，模式负责编排',
    hint: '首页副标题，一句话说清这套系统是什么。',
  },
  {
    key: 'voice.enabled',
    label: '允许学生语音作答',
    type: 'boolean',
    defaultValue: true,
    hint: '关掉后输入框旁不再出现录音按钮（比如教室没有麦克风或不便录音时）。',
  },
  {
    key: 'answer.maxLength',
    label: '单条作答字数上限',
    type: 'number',
    defaultValue: 2000,
    min: 200,
    max: 8000,
    hint: '过短会限制表达，过长会挤掉上下文——2000 字大约是一次完整论证。',
  },
  {
    key: 'session.dailyLimit',
    label: '同一学号每天最多开局数',
    type: 'number',
    defaultValue: 0,
    min: 0,
    max: 50,
    hint: '0 = 不限制。课堂演示环境建议设成 5 左右，防止误点开一堆空局。',
  },
]

/**
 * 把库里的原始值收敛成该设置的合法值。
 * 坏数据不该让页面炸：类型不对就退默认值，数字越界就夹到区间内。
 */
export function coerceSetting(def: SettingDef, raw: unknown): string | boolean | number {
  if (raw === null || raw === undefined) return def.defaultValue
  if (def.type === 'boolean') return Boolean(raw)
  if (def.type === 'number') {
    const value = Number(raw)
    if (!Number.isFinite(value)) return def.defaultValue
    return Math.min(def.max ?? Number.MAX_SAFE_INTEGER, Math.max(def.min ?? 0, value))
  }
  return typeof raw === 'string' ? raw : String(raw)
}
