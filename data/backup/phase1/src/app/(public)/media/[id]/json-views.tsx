'use client'

// ---------------------------------------------------------------------------
// 结构化介质的渲染器
//
// 为什么不能直接把 JSON 打印出来：介质之所以叫「介质」，是因为它已经是一种
// 教学形态。判分练习的价值在「答完立刻知道错在哪」，概念图的价值在
// 「看得见谁是枢纽」。把 JSON 原样铺在屏幕上，这两件事都没发生。
//
// 这里只做渲染与本地判分：答案与解析来自生成结果，判分在浏览器里完成，
// 不上传、不登录、不写库——学生不需要账号，教师也不需要收数据。
// ---------------------------------------------------------------------------

import { useMemo, useState } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'

interface QuizQuestion {
  id: string
  stem: string
  difficulty?: 'easy' | 'medium' | 'hard'
  options?: { key: string; text: string }[]
  answer?: string[]
  explanation?: string
  hint?: string
}

interface QuizContent {
  title?: string
  questions?: QuizQuestion[]
}

interface GraphNode {
  id: string
  name: string
  definition?: string
  category?: string
  difficulty?: string
}

interface GraphRelation {
  from: string
  to: string
  type?: string
  label?: string
  evidence?: string
}

interface GraphContent {
  title?: string
  nodes?: GraphNode[]
  relations?: GraphRelation[]
}

const difficultyLabel: Record<string, string> = { easy: '基础', medium: '理解', hard: '辨析' }

function nameOfSafe(nodes: GraphNode[], id: string): string | null {
  return nodes.some((node) => node.id === id) ? id : null
}

// ── 判分练习 ──────────────────────────────────────────────────────────────

export function QuizView({ content }: { content: QuizContent }) {
  const questions = content.questions ?? []
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})

  const isCorrect = (question: QuizQuestion) => {
    const choice = picked[question.id]
    if (!choice || !question.answer?.length) return false
    return question.answer.includes(choice)
  }

  const answered = Object.keys(picked).length
  const correct = questions.filter((question) => picked[question.id] && isCorrect(question)).length

  return (
    <article className="soft-card p-6 sm:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg">{content.title ?? '判分练习'}</h2>
        <p className="text-sm text-gray-500">
          已答 {answered}/{questions.length}
          {answered > 0 ? ` · 正确 ${correct}` : ''}
        </p>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-gray-500">
        选完答案才显示解析。答错时先看引导，再自己找一遍依据——不要直接看答案。
      </p>

      <ol className="mt-6 space-y-6">
        {questions.map((question, index) => {
          const choice = picked[question.id]
          const done = Boolean(choice)
          const right = isCorrect(question)
          const showAnswer = revealed[question.id]

          return (
            <li key={question.id} className="rounded-2xl bg-slate-50/70 p-5">
              <div className="flex items-start gap-3">
                <span className="soft-badge shrink-0 bg-white text-gray-600">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-relaxed text-gray-900">{question.stem}</p>
                  {question.difficulty ? (
                    <span className="mt-2 inline-block text-xs text-gray-400">{difficultyLabel[question.difficulty] ?? question.difficulty}</span>
                  ) : null}

                  <div className="mt-3 grid gap-2">
                    {(question.options ?? []).map((option) => {
                      const selected = choice === option.key
                      const correctOption = question.answer?.includes(option.key)
                      // 未作答前不泄露对错；作答之后，正确项交给绿色，错选项交给红色
                      const tone = !done
                        ? selected ? 'border-indigo-200 bg-white' : 'border-transparent bg-white hover:border-indigo-100'
                        : correctOption
                          ? 'border-emerald-200 bg-emerald-50'
                          : selected ? 'border-rose-200 bg-rose-50' : 'border-transparent bg-white'
                      return (
                        <button
                          key={option.key}
                          type="button"
                          disabled={done}
                          onClick={() => setPicked((prev) => ({ ...prev, [question.id]: option.key }))}
                          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left text-sm leading-relaxed transition ${tone}`}
                        >
                          <span className="mt-0.5 shrink-0 text-xs font-medium text-gray-400">{option.key}</span>
                          <span className="text-gray-800">{option.text}</span>
                        </button>
                      )
                    })}
                  </div>

                  {done ? (
                    <div className="mt-3 rounded-xl bg-white p-3">
                      <p className={`flex items-center gap-2 text-sm font-medium ${right ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {right ? <Check aria-hidden="true" size={15} /> : <X aria-hidden="true" size={15} />}
                        {right ? '答对了' : '没答对'}
                      </p>
                      {!right && question.hint ? (
                        <p className="mt-2 text-sm leading-relaxed text-gray-600">引导：{question.hint}</p>
                      ) : null}
                      {showAnswer ? (
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-gray-700">
                          解析：{question.explanation}
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRevealed((prev) => ({ ...prev, [question.id]: true }))}
                          className="mt-2 text-xs font-medium text-indigo-700 hover:underline"
                        >
                          看解析
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            </li>
          )
        })}
      </ol>

      {answered === questions.length && questions.length > 0 ? (
        <p className="mt-6 rounded-2xl bg-indigo-50/70 px-4 py-3 text-sm leading-relaxed text-indigo-900">
          全部作答完成，正确 {correct} 题。错的那些才是这份练习给你的东西——回去看它们的解析。
        </p>
      ) : null}
    </article>
  )
}

// ── 概念关系图 ────────────────────────────────────────────────────────────

const relationTone: Record<string, string> = {
  结构: 'text-indigo-700 bg-indigo-50',
  逻辑: 'text-emerald-700 bg-emerald-50',
  对比: 'text-rose-700 bg-rose-50',
  演化: 'text-amber-700 bg-amber-50',
}

export function GraphView({ content }: { content: GraphContent }) {
  const nodes = content.nodes ?? []
  const relations = content.relations ?? []
  const [activeId, setActiveId] = useState<string | null>(null)

  // 度数用代码算，不让模型自报「枢纽」——图论结论必须是确定的
  const degree = useMemo(() => {
    const map = new Map<string, number>()
    for (const relation of relations) {
      map.set(relation.from, (map.get(relation.from) ?? 0) + 1)
      map.set(relation.to, (map.get(relation.to) ?? 0) + 1)
    }
    return map
  }, [relations])

  const hubs = useMemo(
    () => [...nodes].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0)).slice(0, 3),
    [nodes, degree],
  )

  const active = nodes.find((node) => node.id === activeId) ?? null
  const activeEdges = activeId
    ? relations.filter((relation) => relation.from === activeId || relation.to === activeId)
    : []
  const nameOf = (id: string) => nodes.find((node) => node.id === id)?.name ?? id

  // 连通分量：图是不是散的。散成好几块，说明这些概念之间还没讲通。
  const components = useMemo(() => {
    const parent = new Map<string, string>()
    const find = (id: string): string => {
      let root = id
      while (parent.get(root) && parent.get(root) !== root) root = parent.get(root)!
      return root
    }
    for (const node of nodes) parent.set(node.id, node.id)
    for (const relation of relations) {
      if (!parent.has(relation.from) || !parent.has(relation.to)) continue
      const a = find(relation.from)
      const b = find(relation.to)
      if (a !== b) parent.set(a, b)
    }
    const groups = new Map<string, string[]>()
    for (const node of nodes) {
      const root = find(node.id)
      groups.set(root, [...(groups.get(root) ?? []), node.name])
    }
    return [...groups.values()].sort((a, b) => b.length - a.length)
  }, [nodes, relations])

  // 易混淆对：「对比」类关系最容易考，也最容易答错
  const confusables = relations.filter((relation) => relation.type === '对比')

  // 难度地图：按 easy/medium/hard 分组，让教师一眼看到该先讲哪些
  const difficultyMap = useMemo(() => {
    const order = ['easy', 'medium', 'hard'] as const
    return order
      .map((level) => ({
        level,
        label: difficultyLabel[level],
        items: nodes.filter((node) => node.difficulty === level).map((node) => node.name),
      }))
      .filter((group) => group.items.length > 0)
  }, [nodes])

  // 悬空边：from/to 指向不存在的节点。门禁不拦，但渲染时必须指出，不能假装没发生。
  const dangling = relations.filter((relation) => !nameOfSafe(nodes, relation.from) || !nameOfSafe(nodes, relation.to))

  return (
    <article className="soft-card p-6 sm:p-8">
      <h2 className="text-lg">{content.title ?? '概念关系图'}</h2>
      <p className="mt-2 text-sm leading-relaxed text-gray-500">
        {nodes.length} 个概念、{relations.length} 条关系。点任意一个概念，看它连着谁、为什么连。
      </p>

      {hubs.length ? (
        <div className="mt-4 rounded-2xl bg-slate-50/80 p-4">
          <p className="text-xs font-medium text-gray-500">算出来的枢纽（连接数最多）</p>
          <p className="mt-1 text-sm text-gray-800">
            {hubs.map((node) => `${node.name}（${degree.get(node.id) ?? 0} 条）`).join(' · ')}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-gray-400">
            这是按边数算出来的，不是模型说的。枢纽通常就是这门课最该先讲的概念。
          </p>
        </div>
      ) : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {components.length > 1 ? (
          <div className="rounded-2xl bg-amber-50/70 p-4">
            <p className="text-xs font-medium text-amber-800">图是散的：{components.length} 个互不相连的块</p>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              {components.map((group) => group.join('、')).join(' ｜ ')}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-700">
              这些块之间还缺一条解释链——补上它，学生才看得出这门课的整体结构。
            </p>
          </div>
        ) : null}

        {confusables.length ? (
          <div className="rounded-2xl bg-rose-50/70 p-4">
            <p className="text-xs font-medium text-rose-800">最容易混的 {confusables.length} 对</p>
            <ul className="mt-1 space-y-1">
              {confusables.slice(0, 4).map((relation, index) => (
                <li key={index} className="text-xs leading-relaxed text-rose-900">
                  {nameOf(relation.from)} ↔ {nameOf(relation.to)}
                  {relation.label ? `（${relation.label}）` : ''}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {difficultyMap.length ? (
        <div className="mt-3 rounded-2xl bg-slate-50/80 p-4">
          <p className="text-xs font-medium text-gray-500">难度地图</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {difficultyMap.map((group) => (
              <div key={group.level}>
                <p className="text-xs font-medium text-gray-700">{group.label}（{group.items.length}）</p>
                <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{group.items.join('、')}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {dangling.length ? (
        <p className="mt-3 rounded-2xl bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-900">
          有 {dangling.length} 条关系指向不存在的概念，已忽略不渲染。这份图谱的生成结果不完整，建议重新生成。
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        {nodes.map((node) => {
          const count = degree.get(node.id) ?? 0
          const selected = node.id === activeId
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => setActiveId(selected ? null : node.id)}
              aria-pressed={selected}
              className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
                selected ? 'border-indigo-300 bg-indigo-50 text-indigo-900' : 'border-gray-100 bg-white text-gray-800 hover:border-indigo-100'
              }`}
            >
              <span className="block font-medium">{node.name}</span>
              <span className="mt-0.5 block text-xs text-gray-400">
                {node.category ?? '概念'} · {count} 条关系
              </span>
            </button>
          )
        })}
      </div>

      {active ? (
        <div className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-gray-100">
          <h3 className="text-base">{active.name}</h3>
          {active.definition ? <p className="mt-1 text-sm leading-relaxed text-gray-600">{active.definition}</p> : null}
          <div className="mt-3 space-y-2">
            {activeEdges.length === 0 ? (
              <p className="text-sm text-gray-400">这个概念还没有连边。</p>
            ) : (
              activeEdges.map((relation, index) => {
                const outgoing = relation.from === active.id
                const other = outgoing ? relation.to : relation.from
                return (
                  <div key={`${relation.from}-${relation.to}-${index}`} className="rounded-xl bg-slate-50 px-3 py-2">
                    <p className="text-sm text-gray-800">
                      <span className={`soft-badge mr-2 ${relationTone[relation.type ?? ''] ?? 'bg-gray-100 text-gray-600'}`}>
                        {relation.type ?? '关系'}
                      </span>
                      {outgoing ? '→ ' : '← '}
                      {nameOf(other)}
                      {relation.label ? <span className="ml-1 text-gray-500">（{relation.label}）</span> : null}
                    </p>
                    {relation.evidence ? (
                      <p className="mt-1 text-xs leading-relaxed text-gray-400">依据：{relation.evidence}</p>
                    ) : null}
                  </div>
                )
              })
            )}
          </div>
        </div>
      ) : null}

      <details className="mt-5">
        <summary className="flex cursor-pointer items-center gap-1 text-sm text-gray-500">
          <ChevronDown aria-hidden="true" size={14} />
          按关系类型看全部 {relations.length} 条
        </summary>
        <div className="mt-3 space-y-2">
          {relations.map((relation, index) => (
            <p key={`${relation.from}-${relation.to}-${index}`} className="text-sm leading-relaxed text-gray-700">
              <span className={`soft-badge mr-2 ${relationTone[relation.type ?? ''] ?? 'bg-gray-100 text-gray-600'}`}>
                {relation.type ?? '关系'}
              </span>
              {nameOf(relation.from)} → {nameOf(relation.to)}
              {relation.label ? <span className="text-gray-500">（{relation.label}）</span> : null}
            </p>
          ))}
        </div>
      </details>
    </article>
  )
}

// ── 听书解读（章节制）────────────────────────────────────────────────────

interface Chapter {
  id?: string
  title?: string
  sentences?: string[]
  styleInstruction?: string
  styleTag?: string
}

export function ChaptersView({ content }: { content: { title?: string; chapters?: Chapter[]; question?: string } }) {
  const chapters = content.chapters ?? []
  return (
    <article className="soft-card p-6 sm:p-8">
      <h2 className="text-lg">{content.title ?? '听书解读'}</h2>
      <p className="mt-2 text-sm leading-relaxed text-gray-500">
        {chapters.length} 章。每章带一条演绎指令，是给念稿的人看的——念的人换了，指令还在。
      </p>
      <div className="mt-5 space-y-5">
        {chapters.map((chapter, index) => (
          <section key={chapter.id ?? index} className="rounded-2xl bg-slate-50/70 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="soft-badge bg-white text-gray-600">第 {index + 1} 章</span>
              <h3 className="text-base">{chapter.title ?? '未命名章节'}</h3>
              {chapter.styleTag ? <span className="text-xs text-gray-400">{chapter.styleTag}</span> : null}
            </div>
            {chapter.styleInstruction ? (
              <p className="mt-2 rounded-xl bg-white px-3 py-2 text-xs leading-relaxed text-indigo-900">
                演绎指令：{chapter.styleInstruction}
              </p>
            ) : null}
            <ol className="mt-3 space-y-2">
              {(chapter.sentences ?? []).map((sentence, sentenceIndex) => (
                <li key={sentenceIndex} className="flex gap-3 text-sm leading-relaxed">
                  <span className="w-5 shrink-0 text-right text-xs text-gray-400">{sentenceIndex + 1}</span>
                  <span className="text-gray-800">{sentence}</span>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      {content.question ? (
        <p className="mt-5 rounded-xl bg-indigo-50/70 px-4 py-3 text-sm leading-relaxed text-indigo-900">
          留给学生的问题：{content.question}
        </p>
      ) : null}
    </article>
  )
}

// ── 追问卡（question_deck 之类：一组问题 + 提示）────────────────────────

export function DeckView({ content }: { content: Record<string, unknown> }) {
  const cards = Array.isArray(content.cards) ? (content.cards as Record<string, unknown>[]) : []
  return (
    <article className="soft-card p-6 sm:p-8">
      <h2 className="text-lg">{typeof content.title === 'string' ? content.title : '追问卡'}</h2>
      <div className="mt-5 space-y-3">
        {cards.map((card, index) => (
          <section key={index} className="rounded-2xl bg-slate-50/70 p-4">
            {typeof card.question === 'string' ? (
              <p className="text-sm font-medium leading-relaxed text-gray-900">
                {index + 1}. {card.question}
              </p>
            ) : null}
            {typeof card.purpose === 'string' ? (
              <p className="mt-1 text-xs leading-relaxed text-gray-500">问这个是为了：{card.purpose}</p>
            ) : null}
            {typeof card.lookFor === 'string' ? (
              <p className="mt-1 text-xs leading-relaxed text-indigo-700">听到什么算答到：{card.lookFor}</p>
            ) : null}
          </section>
        ))}
      </div>
    </article>
  )
}
