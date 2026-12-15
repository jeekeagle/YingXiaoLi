import Link from 'next/link'
import { and, eq } from 'drizzle-orm'
import { getDb, schema } from '@/db/client'
import { adminTokenConfigured } from '@/core/auth/admin'
import { MediumBindingForm } from './medium-form'

export const dynamic = 'force-dynamic'

export default async function MediaPage() {
  const db = await getDb()
  const [media, styles, agents] = await Promise.all([
    db.select().from(schema.mediumDefs).where(eq(schema.mediumDefs.status, 'active')),
    db.select().from(schema.styles).where(eq(schema.styles.status, 'active')),
    db.select({ key: schema.agents.key, name: schema.agents.name }).from(schema.agents).where(and(eq(schema.agents.status, 'active'), eq(schema.agents.kind, 'generator'))),
  ])

  return (
    <main>
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">系统配置</p>
        <h1 className="mt-2 text-2xl">介质与风格</h1>
        <p className="mt-3 max-w-3xl leading-relaxed">
          介质是内容的容器（HTML 页面 / JSON 结构 / 音频），风格决定它长什么样。关键解耦在于：
          「哪种介质」与「由哪个智能体生成」是两件事，换生成器不需要改代码，只改这里的绑定。
        </p>
      </header>

      <section className="space-y-4">
        {media.map((item) => (
          <article key={item.id} className="soft-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base">
                  {item.name}
                  <code className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-gray-500">{item.key}</code>
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  容器 {item.container} · 当前生成器 {item.generator_agent_key ?? '未绑定'} · 默认风格 {item.default_style_key ?? '未指定'}
                </p>
              </div>
              {item.teaching_focus ? <span className="soft-badge bg-slate-100 text-gray-600">{item.teaching_focus}</span> : null}
            </div>
            {item.description ? <p className="mt-2 text-sm text-gray-600">{item.description}</p> : null}
            <MediumBindingForm
              mediumKey={item.key}
              agentKey={item.generator_agent_key ?? agents[0]?.key ?? ''}
              styleKey={item.default_style_key ?? ''}
              agents={agents}
              styles={styles.map((style) => ({ key: style.key, name: style.name }))}
              tokenRequired={adminTokenConfigured()}
            />
          </article>
        ))}
        {media.length === 0 ? <p className="soft-card p-6 text-gray-600">还没有介质定义。</p> : null}
      </section>

      <section className="mt-8">
        <h2 className="text-lg">表达风格</h2>
        <p className="mt-1 text-sm text-gray-500">风格是生成介质时注入的设计规范，同一份知识换风格就换了一种读法。</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {styles.map((style) => (
            <article key={style.id} className="soft-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base">{style.name}</h3>
                {style.is_default ? <span className="soft-badge bg-indigo-50 text-indigo-800">默认</span> : null}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-gray-600">{style.design_spec ?? '未填写设计规范'}</p>
            </article>
          ))}
        </div>
      </section>

      <p className="mt-8 text-sm text-gray-500">
        理论知识库与案例库共 71 条，通过
        <Link className="mx-1 text-indigo-700 hover:underline" href="/workshop">
          教师介质工坊
        </Link>
        生成教学简报。
      </p>
    </main>
  )
}
