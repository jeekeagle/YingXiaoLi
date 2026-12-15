// ---------------------------------------------------------------------------
// 模拟人群页：把数字人群生成系统完整摊开
//
// 原来这一页只画了偏离报告——那是整套系统最后一步的产出。生成机制
// （维度空间、相关性、配额、三步采样、修补次数）全部看不见，教师看到的是
// 一张成绩单，不是一套机器。而这套系统的科学性恰恰在机制里：
// 「为什么这 600 人能代表那个市场」这个问题，只有把机制摊开才答得上来。
//
// 本页的顺序就是生成链路本身的顺序：
//   画像声明（维度 / 原型 / 相关 / 配额）→ 三步采样 → 偏离校验 → 成员
// 顺序不能换：先看到「想要什么」，再看到「怎么生成」，最后看到「像不像」。
// 倒过来读，看到的是一堆没有来历的数字。
// ---------------------------------------------------------------------------

import { adminTokenConfigured } from '@/core/auth/admin'
import type { CrowdRow } from '@/core/assets/roles-data'
import { CrowdEditor } from '@/components/admin/crowd-editor'
import {
  DimensionBar,
  MemberTable,
  PipelineSteps,
  ProfileBars,
  QuotaList,
  STATUS_LABEL,
  statusTone,
} from '@/components/admin/crowd-visuals'

/** 取值名：优先用人群自带的 labels，否则退回画像里的 label */
function buildLabels(row: CrowdRow): Record<string, string> {
  const labels: Record<string, string> = { ...(row.aggregation?.labels ?? {}) }
  for (const archetype of row.profile?.archetypes ?? []) {
    labels[archetype.key] ??= archetype.label
  }
  for (const dimension of row.profile?.dimensions ?? []) {
    labels[dimension.key] ??= dimension.name
    for (const value of dimension.values) {
      labels[`${dimension.key}.${value.key}`] ??= value.label
    }
  }
  return labels
}

export function CrowdView({ crowds }: { crowds: CrowdRow[] }) {
  const tokenRequired = adminTokenConfigured()

  return (
    <section>
      <header className="mb-5">
        <h2 className="text-lg">模拟人群</h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-gray-600">
          模拟人群不是随机数，是<strong>按画像采样出来的数字人</strong>。整套生成系统分四部分：
          维度空间（用什么坐标系描述人）、分布与相关（各类人占多少、哪些属性必须一起出现）、
          自洽采样（先分名额、再按偏好抽、最后就地修补结构）、偏离校验（生成得够不够像）。
          结算引擎逐人算三向选择，只有抽样出的少数人真正调用模型发声——所以人群规模决定统计稳定性，
          发声人数决定模型成本，两者互不牵制。
        </p>
      </header>

      <div className="space-y-6">
        {crowds.map((row) => {
          const profile = row.profile
          const validity = row.validity
          const labels = buildLabels(row)
          const dimensionNames = (profile?.dimensions ?? []).map((dimension) => ({
            key: dimension.key,
            name: dimension.name,
          }))

          // 修补次数不在库里（成员落库时只存了结果），所以这里如实说明它只在预览时可见，
          // 不编一个数字出来——宁可少一个数，也不给一个假的。
          const steps = [
            {
              title: '骨架分配',
              detail: '用最大余数法把 N 个名额精确分给各原型人群。不用四舍五入——600 人按 45/35/20 分，四舍五入会得到 601 或 599。',
              numbers: row.byStratum.map((item) => `${item.label} ${item.size}`).join(' / '),
            },
            {
              title: '边际抽样',
              detail: '每个成员在各维度上按其所属原型的取值偏好加权抽取，保持目标分布的整体形状。全部走确定性 PRNG，同一个 seed 必得同一份人群。',
              numbers: `已生成 ${row.size} 人 · ${dimensionNames.length} 个维度`,
            },
            {
              title: '结构修补',
              detail: '相关性方向相反、配额不达标的成员被就地改写属性，而不是丢掉重抽——重抽会让边际分布再次走样。修补有上限，保留一部分真实人群里本来就有的反常个体。',
              numbers: '修补次数在「预览这批人」里可见（落库只存成员结果）',
            },
          ]

          return (
            <article key={row.key} className="soft-card p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg">
                    {row.name}
                    <code className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-gray-500">{row.key}</code>
                  </h3>
                  {row.description ? <p className="mt-2 max-w-2xl text-sm text-gray-600">{row.description}</p> : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="soft-badge bg-indigo-50 text-indigo-800">{row.size} 人</span>
                  {validity ? (
                    <span className={`soft-badge ${statusTone(validity.status).badge}`}>
                      代表性{STATUS_LABEL[validity.status]} · 偏离 {validity.meanTvd}
                    </span>
                  ) : null}
                </div>
              </div>

              {row.usedBy.length ? (
                <p className="mt-3 text-xs text-gray-500">用在：{row.usedBy.join('、')}</p>
              ) : (
                <p className="mt-3 text-xs text-gray-400">还没有任何模式用到这个人群。</p>
              )}

              {!profile ? (
                <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                  这个人群没有画像：它的成员是直接写进去的，不经过采样，因此无法校验代表性，也无法重新生成。
                </p>
              ) : (
                <>
                  {/* 一、画像声明：先说想要什么 */}
                  <div className="mt-6">
                    <h4 className="text-sm font-medium text-gray-800">一、画像声明：想要什么样的一群人</h4>
                    <p className="mt-1 text-xs text-gray-500">
                      画像是这份人群的设计图，下面四项都是声明，不是结果。
                    </p>

                    <div className="mt-3">
                      <p className="mb-2 text-xs font-medium text-gray-600">原型人群（分层锚点）</p>
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {profile.archetypes.map((archetype) => {
                          const actual = row.byStratum.find((item) => item.key === archetype.key)?.size ?? 0
                          const share = row.size ? actual / row.size : 0
                          return (
                            <div key={archetype.key} className="rounded-xl bg-slate-50 p-3.5">
                              <div className="flex items-baseline justify-between gap-2">
                                <p className="text-sm font-medium text-gray-800">{archetype.label}</p>
                                <span className="text-[11px] tabular-nums text-gray-500">
                                  {actual} 人 · {Math.round(share * 100)}%
                                </span>
                              </div>
                              <p className="mt-1.5 text-xs leading-relaxed text-gray-600">{archetype.traits}</p>
                              <div className="mt-3">
                                <p className="mb-1 text-[11px] text-gray-400">连续画像中心值（生成时按正态抖动）</p>
                                <ProfileBars profile={archetype.profile} />
                              </div>
                              {archetype.bias && Object.keys(archetype.bias).length ? (
                                <p className="mt-2.5 text-[11px] leading-relaxed text-gray-500">
                                  取值偏好：
                                  {Object.entries(archetype.bias)
                                    .map(([dimension, values]) =>
                                      Object.entries(values)
                                        .map(([value, ratio]) => `${labels[`${dimension}.${value}`] ?? value}×${ratio}`)
                                        .join('、'),
                                    )
                                    .join('；')}
                                </p>
                              ) : null}
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    <div className="mt-4">
                      <p className="mb-2 text-xs font-medium text-gray-600">
                        维度空间（{dimensionNames.length} 个维度，各维度取值的目标占比）
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {profile.dimensions.map((dimension) => (
                          <div key={dimension.key} className="rounded-xl bg-slate-50 p-3.5">
                            <p className="text-sm font-medium text-gray-700">{dimension.name}</p>
                            <ul className="mt-2 space-y-1">
                              {dimension.values.map((value) => (
                                <li key={value.key} className="flex items-center justify-between gap-2 text-xs">
                                  <span className="text-gray-600">{value.label}</span>
                                  <span className="tabular-nums text-gray-500">{Math.round(value.share * 100)}%</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4">
                      <p className="mb-2 text-xs font-medium text-gray-600">相关性约束（哪些属性必须同向出现）</p>
                      {profile.associations?.length ? (
                        <ul className="space-y-1.5">
                          {profile.associations.map((association, index) => (
                            <li key={index} className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-gray-600">
                              <span className="font-medium text-gray-800">
                                {labels[association.a] ?? association.a} × {labels[association.b] ?? association.b}
                              </span>
                              <span className="ml-2 tabular-nums text-gray-500">
                                强度 {association.strength}
                                {association.strength > 0 ? '（同向）' : association.strength < 0 ? '（反向）' : '（无关）'}
                              </span>
                              {association.note ? <span className="mt-1 block text-[11px] text-gray-400">{association.note}</span> : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-gray-400">画像没有声明相关性：各维度独立抽样。</p>
                      )}
                      <p className="mt-2 text-[11px] leading-relaxed text-gray-400">
                        相关性只在生成时作为取向偏置生效，不参与偏离计算——联合分布的度量需要配对真实数据，
                        教学场景拿不到，硬算会变成伪科学。所以偏离只对边际分布度量。
                      </p>
                    </div>

                    <div className="mt-4">
                      <p className="mb-2 text-xs font-medium text-gray-600">交叉配额（对联合分布的显式补丁）</p>
                      <QuotaList quotas={validity?.quotas ?? []} labels={labels} />
                    </div>
                  </div>

                  {/* 二、三步采样 */}
                  <div className="mt-6">
                    <h4 className="text-sm font-medium text-gray-800">二、自洽采样：怎么生成这批人</h4>
                    <p className="mt-1 text-xs text-gray-500">
                      三步的分工是刻意的：名额不能因取整漂移，边际形状不能被修补破坏，结构不能靠重抽凑。
                    </p>
                    <div className="mt-3">
                      <PipelineSteps steps={steps} />
                    </div>
                  </div>

                  {/* 三、偏离校验 */}
                  {validity ? (
                    <div className="mt-6">
                      <h4 className="text-sm font-medium text-gray-800">三、偏离校验：这批人够像那个市场吗</h4>
                      <p className="mt-1 text-xs text-gray-500">
                        目标分布是画像里写死的，实际分布是从生成结果里数出来的，两者之差用总变差距离（TVD）量化。
                        浅色底是目标，实色是实际——叠在同一条上才看得出偏差方向。
                      </p>

                      <div className="mt-3 rounded-xl bg-slate-50 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-gray-600">整体代表性（各维度偏离的均值）</p>
                          <span className={`soft-badge ${statusTone(validity.status).badge}`}>
                            {validity.meanTvd} · {STATUS_LABEL[validity.status]}
                          </span>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-gray-600">{validity.summary}</p>
                        <p className="mt-2 text-[11px] leading-relaxed text-gray-400">
                          判定阈值：偏离 0.05 以内视为贴合，0.12 以内视为可接受，超出即不足。
                        </p>
                      </div>

                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {validity.byDimension.map((dimension) => (
                          <DimensionBar key={dimension.key} dimension={dimension} />
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* 四、成员 */}
                  <div className="mt-6">
                    <h4 className="text-sm font-medium text-gray-800">四、成员：这批人里的前 12 个</h4>
                    <p className="mt-1 text-xs text-gray-500">
                      分类维度回答「这个人是谁」，连续画像回答「他怎么反应」。前者进提示词与偏离校验，后者进结算函数，两者不混用。
                    </p>
                    <div className="mt-3">
                      <MemberTable members={row.members.slice(0, 12)} dimensionNames={dimensionNames} labels={labels} />
                    </div>
                  </div>

                  <CrowdEditor
                    crowdKey={row.key}
                    size={row.size}
                    profile={JSON.stringify(profile, null, 2)}
                    speakPerRound={row.sampling.speakPerRound}
                    strategy={row.sampling.strategy}
                    tokenRequired={tokenRequired}
                    dimensionNames={dimensionNames}
                    labels={labels}
                  />
                </>
              )}
            </article>
          )
        })}
      </div>

      {crowds.length === 0 ? <p className="text-sm text-gray-400">还没有任何人群。</p> : null}
    </section>
  )
}
