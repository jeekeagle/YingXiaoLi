// ---------------------------------------------------------------------------
// 角色与人群：四个二级页的总入口
//
// 原来这一页把三类角色和人群挤在同一屏，四段内容没有先后、没有主次，
// 而人群那一段只画了偏离报告——生成机制完全看不见。拆成四个 tab 之后
// 每个页面都有自己明确要回答的问题：
//
//   利益相关方  谁有利益、什么时候开口
//   理论体      把哪条理论变成了可对话对象
//   教学者      谁负责讲解、点评、追问
//   模拟人群    数字人怎么生成、够不够像那个市场
//
// 地址保持 /admin/roles 不变，tab 用查询参数——旧链接与收藏继续可用。
// ---------------------------------------------------------------------------

import Link from 'next/link'
import { loadRolesData } from '@/core/assets/roles-data'
import { RolesTabs, isRolesTab, type RolesTabKey } from '@/components/admin/roles-tabs'
import { RoleKindView } from '@/components/admin/role-kind-view'
import { CrowdView } from '@/components/admin/crowd-view'

export const dynamic = 'force-dynamic'

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>
}) {
  const { tab } = await searchParams
  const current: RolesTabKey = isRolesTab(tab) ? tab : 'stakeholder'
  const { roles, crowds, counts } = await loadRolesData()

  const stakeholder = roles.filter((row) => row.kind === 'stakeholder')
  const theory = roles.filter((row) => row.kind === 'theory')
  const pedagogy = roles.filter((row) => row.kind === 'pedagogy')

  return (
    <main>
      <header className="mb-6">
        <p className="text-sm font-medium text-indigo-700">教学资产</p>
        <h1 className="mt-2 text-2xl">角色与人群</h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-gray-600">
          角色是「谁在说话」，人群是「一群人怎么反应」。角色的发言由触发条件决定：定价高于阈值时渠道商才开口，
          出现竞品事件时竞品才登场。人群的数值在生成时固定，只有抽样出的少数人真正调用模型。
        </p>
      </header>

      <RolesTabs current={current} counts={counts} />

      {current === 'stakeholder' ? (
        <RoleKindView
          title="利益相关方"
          intro="有自己利益的人：竞品、渠道商、供应商、监管方。他们的价值在于给学生的方案制造摩擦——学生必须同时满足互相冲突的立场，而不能只优化一个指标。"
          watchFor={[
            '立场要真的冲突：四个角色都同意的方案，学生不需要判断，照做即可。',
            '触发条件决定他什么时候开口：始终在场会让方案评审变成四段独白，条件触发才会咬住学生的具体决策。',
            '能看到什么决定他能说出什么：看不见成本的角色不会替你算账，这是有意的信息不对称。',
          ]}
          rows={stakeholder}
          emptyHint="还没有利益相关方角色。"
        />
      ) : null}

      {current === 'theory' ? (
        <RoleKindView
          title="理论体"
          intro="把理论变成可对话对象。理论体不是讲师：它不讲解，它用这条理论的口吻追问学生的判断，让学生在被追问时发现自己缺的是哪一步。"
          watchFor={[
            '每个理论体必须关联一条具体理论：没有关联理论，它只是一段通用口吻的追问，迁移不了。',
            '理论体与教学者的分工要分清：教学者负责讲解与点评，理论体负责追问与设界。',
            '它的用处在理论出场之后：学生在结算里撞过墙，理论体把那条理论按在他的失败上，他才听得进去。',
          ]}
          rows={theory}
          footnoteOf={(row) =>
            row.theory_name
              ? `它把「${row.theory_name}」变成了可对话对象：学生问的是这条理论怎么用，它反问的是这条理论在什么条件下失效。`
              : undefined
          }
          emptyHint="还没有理论体角色。"
        />
      ) : null}

      {current === 'pedagogy' ? (
        pedagogy.length ? (
          <RoleKindView
            title="教学者"
            intro="负责讲解、点评、追问的教学角色。教学者是课堂节奏的持有者：它决定什么时候给信息、什么时候让学生自己撞墙。"
            watchFor={[
              '介入时机比措辞重要：过早给出结论，学生做的是验证；过晚，学生已经把错误归因到别处。',
              '教学者不该替学生判断：点评要说清「你的判断导致了什么」，而不是「你应该怎么改」。',
              '与理论体的分工：教学者给结构，理论体给压力。两者说同一件事时会互相稀释。',
            ]}
            rows={pedagogy}
            emptyHint=""
          />
        ) : (
          /* 空状态要说清「为什么空」。只写「暂无」会让教师以为系统坏了，
             而真实情况是：当前教学者职能由智能体承担（诊断教练、复盘教练等，
             kind = teaching），没有登记成 roles 表里的角色。 */
          <section>
            <h2 className="text-lg">教学者</h2>
            <div className="mt-4 max-w-3xl rounded-2xl bg-slate-50 p-5">
              <p className="text-sm leading-relaxed text-gray-700">
                当前没有登记为「教学者」的角色。这不是缺失——教学者职能由<strong>智能体</strong>承担：
                诊断教练、复盘教练、理论导师这类智能体（<code className="rounded bg-white px-1.5 py-0.5 text-xs">kind = teaching</code>）
                在阶段里被调用，负责讲解、点评与追问。
              </p>
              <p className="mt-3 text-sm leading-relaxed text-gray-600">
                它们的教学定位、触发时机与提示词都在「智能体」页配置；本页只展示登记成角色的那一部分。
                若要把某个教学者提升为可被阶段直接引用的角色，在角色种子里的 <code className="rounded bg-white px-1.5 py-0.5 text-xs">kind</code> 填{' '}
                <code className="rounded bg-white px-1.5 py-0.5 text-xs">pedagogy</code> 即可出现在这里。
              </p>
              <Link href="/admin/agents" className="soft-btn soft-btn-secondary mt-4 inline-flex min-h-10 px-4 text-sm">
                去智能体页查看教学者
              </Link>
            </div>
          </section>
        )
      ) : null}

      {current === 'crowd' ? <CrowdView crowds={crowds} /> : null}
    </main>
  )
}
