// ---------------------------------------------------------------------------
// 角色与人群的数据加载：四个 tab 共用一次查询
//
// 为什么把加载收在这一处：四个 tab 展示的是同一批角色与人群的不同侧面，
// 各自查库会让同一个页面在切换 tab 时重复查同一张表。而这一组页面最大的
// 成本是人群成员——600 人的 JSON 每次都整份读出来，切一次 tab 就多读一次。
//
// 这里刻意不做缓存：人群与角色是低频改动的配置，教师改完立刻要看到结果，
// 缓存带来的「改了没反应」比多查一次库贵得多。
// ---------------------------------------------------------------------------

import { eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import type { CrowdMember, CrowdSampling, Stage } from '@/core/types'
import type { CrowdProfile } from '@/core/crowd/dimension'
import { reportValidityForMembers, type CrowdValidityReport } from '@/core/crowd/validity'
import type { RolesTabKey } from '@/components/admin/roles-tabs'

export interface RoleRow {
  key: string
  name: string
  kind: string
  agent_key: string
  persona: unknown
  trigger: unknown
  visible_state: unknown
  theory_name: string | null
  status: string
  /** 哪些模式用到了这个角色（阶段里声明了它） */
  usedBy: string[]
}

export interface CrowdRow {
  key: string
  name: string
  description: string | null
  size: number
  members: CrowdMember[]
  sampling: CrowdSampling
  aggregation: { labels?: Record<string, string> } | null
  profile: CrowdProfile | null
  validity: CrowdValidityReport | null
  /** 哪些模式用到了这个人群 */
  usedBy: string[]
  /** 按分层数出来的人数，供「谁占了多少」用 */
  byStratum: { key: string; label: string; size: number }[]
}

export interface RolesData {
  roles: RoleRow[]
  crowds: CrowdRow[]
  counts: Record<RolesTabKey, number>
}

export async function loadRolesData(): Promise<RolesData> {
  const db = await getDb()
  const [roleRows, crowdRows, modeRows] = await Promise.all([
    db.select().from(schema.roles).where(eq(schema.roles.status, 'active')),
    db.select().from(schema.crowds).where(eq(schema.crowds.status, 'active')),
    db.select({ key: schema.modes.key, name: schema.modes.name, stages: schema.modes.stages }).from(schema.modes),
  ])

  // 角色/人群「被谁用到」只在模式的阶段声明里查。
  // 这一列回答的是「我改它会影响哪些课」，教师改资产前必须知道；
  // 而它不在 roles / crowds 表里——关系在 modes.stages 里，得反向查一遍。
  const rolesUsedBy = new Map<string, Set<string>>()
  const crowdsUsedBy = new Map<string, Set<string>>()
  for (const mode of modeRows) {
    const stages = (mode.stages ?? []) as Stage[]
    for (const stage of stages) {
      if (stage.enabled === false) continue
      for (const roleKey of stage.roles ?? []) {
        const set = rolesUsedBy.get(roleKey) ?? new Set<string>()
        set.add(mode.name)
        rolesUsedBy.set(roleKey, set)
      }
      for (const crowdKey of stage.crowds ?? []) {
        const set = crowdsUsedBy.get(crowdKey) ?? new Set<string>()
        set.add(mode.name)
        crowdsUsedBy.set(crowdKey, set)
      }
    }
  }

  const roles: RoleRow[] = roleRows.map((row) => ({
    key: row.key,
    name: row.name,
    kind: row.kind,
    agent_key: row.agent_key,
    persona: row.persona,
    trigger: row.trigger,
    visible_state: row.visible_state,
    theory_name: row.theory_name,
    status: row.status,
    usedBy: [...(rolesUsedBy.get(row.key) ?? [])],
  }))

  const crowds: CrowdRow[] = crowdRows.map((row) => {
    const members = (row.members ?? []) as CrowdMember[]
    const profile = (row.profile ?? null) as CrowdProfile | null
    const labels = ((row.aggregation ?? {}) as { labels?: Record<string, string> }).labels ?? {}

    const counter = new Map<string, number>()
    for (const member of members) {
      const key = member.stratum ?? 'default'
      counter.set(key, (counter.get(key) ?? 0) + 1)
    }
    // 顺序跟画像里的原型声明走，不按人数排：分层是有教学含义的顺序
    // （先看到「谁占大头」和先看到「画像怎么写」讲的是两件事，后者更贴近设计意图）
    const order = profile?.archetypes.map((item) => item.key) ?? [...counter.keys()]
    const byStratum = [...counter.entries()]
      .map(([key, size]) => ({ key, label: labels[key] ?? key, size }))
      .sort((a, b) => {
        const ia = order.indexOf(a.key)
        const ib = order.indexOf(b.key)
        if (ia === -1 || ib === -1) return b.size - a.size
        return ia - ib
      })

    return {
      key: row.key,
      name: row.name,
      description: row.description,
      size: row.size,
      members,
      sampling: (row.sampling ?? { speakPerRound: 6, strategy: 'stratified' }) as CrowdSampling,
      aggregation: (row.aggregation ?? null) as CrowdRow['aggregation'],
      profile,
      validity: profile ? reportValidityForMembers(members, profile) : null,
      usedBy: [...(crowdsUsedBy.get(row.key) ?? [])],
      byStratum,
    }
  })

  return {
    roles,
    crowds,
    counts: {
      stakeholder: roles.filter((row) => row.kind === 'stakeholder').length,
      theory: roles.filter((row) => row.kind === 'theory').length,
      pedagogy: roles.filter((row) => row.kind === 'pedagogy').length,
      crowd: crowds.length,
    },
  }
}
