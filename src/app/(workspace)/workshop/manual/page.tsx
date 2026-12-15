import Link from 'next/link'
import { asc, and, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { buildWorkshopDemos } from '@/core/demo/presets'
import { currentTenantId } from '@/core/tenant/current'
import { preferTenantAll, visibleScope } from '@/core/tenant/scope'
import { WorkshopForm } from './form'

export const dynamic = 'force-dynamic'

export default async function WorkshopPage() {
  const db = await getDb()
  const tenantId = await currentTenantId()

  // 学校可派生自己的生成器/风格/介质定义：同 key 时本校版优先，所以多取一列 tenant_id 做去重
  const [theoryRows, caseRows, agentRows, styleRows, mediumRows, demos] = await Promise.all([
    db.select({ id: schema.theories.id, name: schema.theories.name })
      .from(schema.theories)
      .where(and(eq(schema.theories.status, 'active'), visibleScope(schema.theories.tenant_id, tenantId)))
      .orderBy(asc(schema.theories.name)),
    db.select({ id: schema.cases.id, name: schema.cases.name })
      .from(schema.cases)
      .where(and(eq(schema.cases.status, 'active'), visibleScope(schema.cases.tenant_id, tenantId)))
      .orderBy(asc(schema.cases.name)),
    db.select({ key: schema.agents.key, name: schema.agents.name, version: schema.agents.version, tenant_id: schema.agents.tenant_id })
      .from(schema.agents)
      .where(and(eq(schema.agents.status, 'active'), eq(schema.agents.kind, 'generator'), visibleScope(schema.agents.tenant_id, tenantId)))
      .orderBy(asc(schema.agents.name)),
    db.select({ key: schema.styles.key, name: schema.styles.name, tenant_id: schema.styles.tenant_id })
      .from(schema.styles)
      .where(and(eq(schema.styles.status, 'active'), visibleScope(schema.styles.tenant_id, tenantId)))
      .orderBy(asc(schema.styles.name)),
    db.select({
      key: schema.mediumDefs.key, name: schema.mediumDefs.name,
      container: schema.mediumDefs.container, focus: schema.mediumDefs.teaching_focus,
      tenant_id: schema.mediumDefs.tenant_id,
    })
      .from(schema.mediumDefs)
      .where(and(eq(schema.mediumDefs.status, 'active'), visibleScope(schema.mediumDefs.tenant_id, tenantId)))
      .orderBy(asc(schema.mediumDefs.name)),
    buildWorkshopDemos(),
  ])

  const theories = theoryRows
  const cases = caseRows
  const agents = preferTenantAll(agentRows, tenantId, (row) => row.key)
    .map((row) => ({ key: row.key, name: row.name, version: row.version }))
  const styles = preferTenantAll(styleRows, tenantId, (row) => row.key)
    .map((row) => ({ key: row.key, name: row.name }))
  const media = preferTenantAll(mediumRows, tenantId, (row) => row.key)
    .map((row) => ({ key: row.key, name: row.name, container: row.container, focus: row.focus }))

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <Link className="text-sm font-medium text-indigo-700 underline-offset-4 hover:underline" href="/">
        返回平台首页
      </Link>
      <h1 className="mt-4 text-3xl sm:text-4xl">教师介质工坊</h1>
      <p className="mb-6 mt-3 max-w-3xl leading-relaxed">
        把营销理论或商业案例转换成课堂能用的介质。选资料、选介质、选风格、选生成器——四件事互相独立，
        换任何一个都会得到不同产物。案例素材请在授课前核对来源与时点。
      </p>
      {process.env.YXL_WORKSHOP_TOKEN ? null : (
        <p className="mb-5 rounded-2xl border border-amber-100 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
          未设置 YXL_WORKSHOP_TOKEN，工坊处于本机开放模式：任何能打开本页的人都可以触发生成。部署到局域网或多用户环境前请设置该变量。
        </p>
      )}
      <WorkshopForm
        theories={theories.map((o) => ({ value: `theory:${o.id}`, label: o.name }))}
        cases={cases.map((o) => ({ value: `case:${o.id}`, label: o.name }))}
        agents={agents.map((o) => ({ value: `${o.key}:${o.version}`, label: `${o.name} · v${o.version}` }))}
        requireToken={Boolean(process.env.YXL_WORKSHOP_TOKEN)}
        demos={demos}
        styles={styles.map((o) => ({ value: o.key, label: o.name }))}
        media={media.map((o) => ({
          value: o.key,
          label: o.name,
          container: o.container as 'html' | 'json' | 'audio',
          hint: o.focus ?? '',
        }))}
      />
    </main>
  )
}
