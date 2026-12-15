'use client'

import { useActionState, useState } from 'react'
import { Building2, Pause, Play, Save } from 'lucide-react'
import { opsAction, type OpsState } from './actions'

interface TenantRow {
  id: string
  slug: string
  name: string
  status: string
  plan: string
  members: number
  classes: number
  sessions: number
  quota: { maxTeachers?: number; maxClasses?: number; monthlyCalls?: number }
}

const initial: OpsState = {}

export function OpsPanel({ tenants }: { tenants: TenantRow[] }) {
  const [state, action, pending] = useActionState(opsAction, initial)
  const [creating, setCreating] = useState(false)

  return (
    <div className="grid gap-6">
      {state.error ? <p className="soft-danger rounded-xl px-4 py-3 text-sm" role="alert">{state.error}</p> : null}
      {state.ok ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{state.ok}</p> : null}

      {/* 开通学校：一个学期用几次，不该占首屏。折叠起来，需要时再展开。 */}
      <div>
        {!creating ? (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="soft-btn soft-btn-secondary min-h-10 px-3.5"
          >
            <Building2 aria-hidden="true" size={16} />
            开通新学校
          </button>
        ) : (
          <form action={action} className="soft-card grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-3">
            <input type="hidden" name="intent" value="create" />
            <div className="flex items-center justify-between sm:col-span-2 lg:col-span-3">
              <h3 className="text-sm font-semibold text-slate-900">开通新学校</h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="text-xs text-slate-500 hover:text-slate-700"
              >
                收起
              </button>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-slate-700">学校名称</span>
              <input className="soft-input h-10 px-3" name="name" required placeholder="中国海洋大学管理学院" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-slate-700">短标识</span>
              <input className="soft-input h-10 px-3 font-mono" name="slug" placeholder="ouc（留空自动生成）" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-slate-700">简介</span>
              <input className="soft-input h-10 px-3" name="intro" placeholder="一句话说明" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-slate-700">教师上限</span>
              <input className="soft-input h-10 px-3" name="maxTeachers" type="number" min={0} defaultValue={20} />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-slate-700">班级上限</span>
              <input className="soft-input h-10 px-3" name="maxClasses" type="number" min={0} defaultValue={30} />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium text-slate-700">每月调用上限</span>
              <input className="soft-input h-10 px-3" name="monthlyCalls" type="number" min={0} defaultValue={5000} />
            </label>
            <div className="sm:col-span-2 lg:col-span-3">
              <button className="soft-btn soft-btn-primary min-h-10 px-4" disabled={pending} type="submit">
                <Building2 aria-hidden="true" size={16} />
                {pending ? '处理中…' : '开通学校'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="grid gap-4">
        {tenants.map((tenant) => (
          <section key={tenant.id} className="soft-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base">
                  {tenant.name}
                  <span className="ml-2 font-mono text-xs text-gray-400">{tenant.slug}</span>
                  <span
                    className={
                      tenant.status === 'active'
                        ? 'ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700'
                        : 'ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-xs text-rose-700'
                    }
                  >
                    {tenant.status === 'active' ? '正常' : '已暂停'}
                  </span>
                </h2>
                <p className="mt-1 text-xs text-gray-500">
                  成员 {tenant.members} / {tenant.quota.maxTeachers || '不限'} · 班级 {tenant.classes} /{' '}
                  {tenant.quota.maxClasses || '不限'} · 会话 {tenant.sessions} 局
                </p>
              </div>
              <form action={action}>
                <input type="hidden" name="intent" value="status" />
                <input type="hidden" name="tenantId" value={tenant.id} />
                <input type="hidden" name="status" value={tenant.status === 'active' ? 'suspended' : 'active'} />
                <button className="soft-btn soft-btn-ghost min-h-9 px-3 text-xs" type="submit">
                  {tenant.status === 'active' ? <Pause aria-hidden="true" size={13} /> : <Play aria-hidden="true" size={13} />}
                  {tenant.status === 'active' ? '暂停' : '恢复'}
                </button>
              </form>
            </div>

            <form action={action} className="mt-4 flex flex-wrap items-end gap-3 border-t border-gray-100 pt-4">
              <input type="hidden" name="intent" value="quota" />
              <input type="hidden" name="tenantId" value={tenant.id} />
              <label className="grid gap-1 text-xs text-gray-500">
                教师上限
                <input className="soft-input min-h-9 w-24 px-2" name="maxTeachers" type="number" min={0} defaultValue={tenant.quota.maxTeachers ?? 0} />
              </label>
              <label className="grid gap-1 text-xs text-gray-500">
                班级上限
                <input className="soft-input min-h-9 w-24 px-2" name="maxClasses" type="number" min={0} defaultValue={tenant.quota.maxClasses ?? 0} />
              </label>
              <label className="grid gap-1 text-xs text-gray-500">
                月调用上限
                <input className="soft-input min-h-9 w-28 px-2" name="monthlyCalls" type="number" min={0} defaultValue={tenant.quota.monthlyCalls ?? 0} />
              </label>
              <button className="soft-btn soft-btn-secondary min-h-9 px-3 text-xs" type="submit">
                <Save aria-hidden="true" size={13} />
                保存配额
              </button>
              <span className="text-xs text-gray-400">0 表示不限</span>
            </form>
          </section>
        ))}
        {!tenants.length ? (
          <div className="soft-card p-8 text-center text-sm text-gray-500">
            还没有学校。用上方表单开通第一所，然后让该校管理员注册账号。
          </div>
        ) : null}
      </div>
    </div>
  )
}
