// ---------------------------------------------------------------------------
// 演示台
//
// 一个页面把四条演示线摆在一起：三种教学模式各一场，加一组现成介质。
// 现场讲的时候不用在四个入口之间找路——从这里出发，或者直接打开成品。
//
// 这里只做导航与清单，不复制任何业务逻辑：演示数据本身在
// src/content/demo-presets.ts，一键填入在各自的入口页上。
// ---------------------------------------------------------------------------

import Link from 'next/link'
import { asc, desc, eq, inArray } from 'drizzle-orm'
import { ArrowRight, BookOpen, FlaskConical, MessagesSquare, Play, Scale } from 'lucide-react'
import { getDb, schema } from '@/db/client'
import { CASE_DEMOS, EXPERIMENT_DEMOS, SEMINAR_DEMOS } from '@/content/demo-presets'

export const dynamic = 'force-dynamic'

export default async function DemoPage() {
  const db = await getDb()

  // 已生成的介质：只挑演示会用到的几种，按时间倒序取最新的
  const highlightKeys = [
    'lesson_page', 'infographic', 'cheat_sheet', 'question_deck', 'case_debrief', 'plain_language',
    'quiz', 'concept_graph', 'audio_script', 'podcast_script', 'lesson_brief',
    'reading', 'annotation', 'timeline', 'case_library', 'theory_analysis',
    'challenge', 'origin_trace', 'showcase', 'audiobook_script',
  ]
  const media = await db
    .select({
      id: schema.mediumInstances.id,
      title: schema.mediumInstances.title,
      mediumKey: schema.mediumInstances.medium_key,
      styleKey: schema.mediumInstances.style_key,
      status: schema.mediumInstances.status,
      createdAt: schema.mediumInstances.created_at,
    })
    .from(schema.mediumInstances)
    .where(inArray(schema.mediumInstances.medium_key, highlightKeys))
    .orderBy(desc(schema.mediumInstances.created_at))
    .limit(60)

  // 介质中文名：从定义表取，界面上不显示英文 key
  const defs = await db
    .select({ key: schema.mediumDefs.key, name: schema.mediumDefs.name })
    .from(schema.mediumDefs)
    .orderBy(asc(schema.mediumDefs.name))
  const nameOf = new Map(defs.map((def) => [def.key, def.name]))

  const styled = await db
    .select({ key: schema.styles.key, name: schema.styles.name })
    .from(schema.styles)
    .where(eq(schema.styles.status, 'active'))
  const styleName = new Map(styled.map((style) => [style.key, style.name]))

  // 同一种介质只留最新的一份，避免清单被重复项冲淡
  const seen = new Set<string>()
  const showcase = media.filter((item) => {
    if (seen.has(item.mediumKey)) return false
    seen.add(item.mediumKey)
    return true
  })

  const tracks = [
    {
      icon: FlaskConical,
      label: '第一条线 · 虚拟教学实验',
      title: '定价决策实验',
      href: '/experiment',
      text: '六百个有名字的消费者、一个竞品、一个渠道商。学生调价格，引擎算后果，模型演人物。',
      demo: EXPERIMENT_DEMOS[0],
      cta: '打开实验入口（含一键填入）',
    },
    {
      icon: MessagesSquare,
      label: '第二条线 · 理论对话课',
      title: '三轮追问',
      href: '/seminar',
      text: '没有数值、没有市场。学生带一个真实困惑进来，被导师追问三轮，最后压成一句自己能用的判断。',
      demo: SEMINAR_DEMOS[0],
      cta: '打开对话入口（含一键填入）',
    },
    {
      icon: Scale,
      label: '第三条线 · 方案评审课',
      title: '四个立场同时审',
      href: '/case',
      text: '学生交一份能算账的方案，财务、消费者、竞品、渠道看不同的东西，结论会打架。',
      demo: CASE_DEMOS[0],
      cta: '打开评审入口（含一键填入）',
    },
  ]

  return (
    <main className="mx-auto max-w-6xl px-6 py-10 sm:py-14">
      <header className="mb-10">
        <p className="text-sm font-medium text-indigo-700">平台开发版 / 演示台</p>
        <h1 className="mt-2 text-3xl sm:text-4xl">三条主线，一条可在现场跑完的路</h1>
        <p className="mt-5 max-w-3xl leading-relaxed">
          每个入口都带一键填入：点一下把整屏表单填好，你仍然自己点提交。
          下面是已经生成好的介质，直接打开即可，不必现场等模型。
        </p>
      </header>

      {/* 零输入演示：现场最常用的那条路，排在最前面 */}
      <section aria-label="零输入演示" className="mb-10 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <p className="flex items-center gap-1.5 text-xs font-medium text-indigo-700">
              <Play aria-hidden="true" size={14} />
              现场演示首选
            </p>
            <h2 className="mt-1.5 text-xl font-semibold text-slate-900">零输入演示：点「下一步」，整堂课自己走完</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              不需要学生提交任何信息，也不需要你填任何字段。四幕的课从开局走到复盘，
              每一轮照常结算、照常让数字人发声——屏幕上出现的数字都是真的算出来的。
              剧本里故意安排了「读错归因」的那一轮，那才是这堂课要教的东西。
            </p>
          </div>
          <Link className="soft-btn soft-btn-primary min-h-11 shrink-0 px-5 text-sm" href="/demo/run">
            进入演示台
            <ArrowRight aria-hidden="true" size={16} />
          </Link>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            { key: 'tea-launch', label: '案例一 · 茶饮新品上市', hint: '四幕四轮，含一次读错归因' },
            { key: 'convenience-brand', label: '案例二 · 便利店自有品牌', hint: '小样本与效度' },
            { key: 'price-hike', label: '案例三 · 涨价与流失', hint: '只有转化率，没有归因' },
          ].map((item) => (
            <Link
              key={item.key}
              href={`/demo/run?script=${item.key}`}
              className="rounded-xl bg-white px-3 py-2 text-xs transition hover:bg-indigo-100/60"
            >
              <span className="font-medium text-slate-800">{item.label}</span>
              <span className="ml-2 text-slate-500">{item.hint}</span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-label="三条主线" className="grid gap-5 lg:grid-cols-3">
        {tracks.map(({ icon: Icon, label, title, href, text, demo, cta }) => (
          <article key={href} className="soft-card flex flex-col p-6">
            <div className="soft-icon mb-3 size-11">
              <Icon aria-hidden="true" size={20} />
            </div>
            <p className="text-xs font-medium text-indigo-700">{label}</p>
            <h2 className="mt-1 text-xl">{title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-gray-600">{text}</p>
            {demo ? (
              <div className="mb-5 mt-4 rounded-2xl bg-slate-50/80 p-4">
                <p className="text-xs font-medium text-gray-500">演示情境</p>
                <p className="mt-1 text-sm font-medium text-gray-800">{demo.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-gray-500">{demo.coachNote}</p>
              </div>
            ) : null}
            <Link className="soft-btn soft-btn-primary mt-auto min-h-11 px-4 pt-0" href={href}>
              {cta}
              <ArrowRight aria-hidden="true" size={16} />
            </Link>
          </article>
        ))}
      </section>

      <section aria-label="现成介质" className="mt-12">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl">已生成的介质</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-500">
              每种介质列最新的一份。教学页、信息图、案例复盘、白话解读、判分练习、概念图、
              讲稿、结构化阅读、注释本、时间线、展示页、挑战任务——容器与风格各不相同。
            </p>
          </div>
          <Link className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs" href="/workshop">
            <BookOpen aria-hidden="true" size={14} />
            去工坊生成新的
          </Link>
        </div>

        {showcase.length === 0 ? (
          <p className="soft-card mt-5 p-6 text-sm leading-relaxed text-gray-600">
            库里还没有预生成的介质。执行一次 <code className="rounded bg-slate-100 px-1">npm run demo:media</code>
            ，或到工坊里手动生成一份。
          </p>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {showcase.map((item) => (
              <Link
                key={item.id}
                href={`/media/${item.id}`}
                className="soft-card soft-card-hover flex h-full flex-col p-5"
              >
                <div className="flex items-center gap-2">
                  <span className="soft-badge bg-indigo-50 text-indigo-700">
                    {nameOf.get(item.mediumKey) ?? item.mediumKey}
                  </span>
                  <span className="text-xs text-gray-400">{styleName.get(item.styleKey ?? '') ?? item.styleKey}</span>
                </div>
                <h3 className="mt-3 line-clamp-2 text-base leading-snug">{item.title}</h3>
                <p className="mt-auto pt-3 text-xs text-gray-400">
                  {new Date(item.createdAt).toLocaleString('zh-CN', {
                    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
                  })}
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section aria-label="演示建议" className="mt-12 soft-card p-6 sm:p-8">
        <h2 className="text-xl">一条可以在十分钟内走完的路线</h2>
        <ol className="mt-4 grid gap-3 text-sm leading-relaxed text-gray-700">
          {[
            '从定价实验开始：一键填入「涨价会不会把老客赶走」，点开始，四轮跑完看利润与复购怎么分叉。',
            '翻到复盘页：分数是算出来的，理论是在后果之后才出现的——这一步最容易讲清「数值先于语言」。',
            '切到理论对话课：一键填入「贵 20% 还在复购」，让导师把学生的困惑追问三轮。',
            '最后交一份方案：一键填入「清汀」那一份，让四个立场打架，指出哪一处是学生必须自己判断的。',
            '如果还有时间，打开上面任意一份预生成介质——不用等模型，直接讲内容本身。',
          ].map((step, index) => (
            <li key={step} className="flex gap-3">
              <span className="soft-badge h-fit shrink-0 bg-slate-100 text-gray-600">{index + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </section>
    </main>
  )
}
