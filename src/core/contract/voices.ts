// ---------------------------------------------------------------------------
// 人群发声契约（唯一一份）
//
// 此前同一份 schema 在 experiment-seeds / campaign-seeds / case-seeds（两处）/
// crowd/voice.ts 各抄了一遍，共五处。改一处漏四处就是「换个模式契约就失败」。
// 现在统一从这里取；它是纯数据，不依赖数据库，内容种子与 core 都能引。
// ---------------------------------------------------------------------------

import type { JsonSchema } from '../types'

export const VOICES_CONTRACT: JsonSchema = {
  type: 'object',
  required: ['voices'],
  properties: {
    voices: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'text'],
        properties: {
          id: { type: 'string', minLength: 1 },
          text: { type: 'string', minLength: 1 },
          stance: { type: 'string' },
        },
      },
    },
  },
}
