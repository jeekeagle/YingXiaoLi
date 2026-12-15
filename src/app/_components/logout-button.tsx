import { LogOut } from 'lucide-react'
import { logout } from '@/app/(public)/login/actions'

/**
 * 退出登录：表单提交而不是链接，避免被预取或误触发。
 *
 * compact  —— 侧栏底部用，图标 + 文字
 * iconOnly —— 侧栏底部与用户名同行时用，只留图标（文字进 aria-label）
 */
export function LogoutButton({ compact = false, iconOnly = false }: { compact?: boolean; iconOnly?: boolean }) {
  return (
    <form action={logout}>
      <button
        type="submit"
        className={
          iconOnly
            ? 'flex size-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600'
            : compact
              ? 'flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm text-gray-500 transition hover:bg-gray-50'
              : 'soft-btn soft-btn-ghost min-h-11 px-3'
        }
        aria-label={iconOnly ? '退出登录' : undefined}
        title={iconOnly ? '退出登录' : undefined}
      >
        <LogOut aria-hidden="true" size={16} />
        {iconOnly ? null : '退出登录'}
      </button>
    </form>
  )
}
