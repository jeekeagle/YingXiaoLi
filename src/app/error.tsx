'use client'

import Link from 'next/link'
import { useEffect } from 'react'
import { TriangleAlert } from 'lucide-react'

/**
 * 出错页要如实说三件事：出错了、已经记下、你现在还能做什么。
 * 不写「系统繁忙请稍后再试」——那句话不提供任何信息。
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // 浏览器控制台留一份，方便教师反馈问题时截图
    console.error('[营小理] 页面出错', error)
  }, [error])

  return (
    <main className="mx-auto flex max-w-2xl flex-col items-start px-6 py-20">
      <div className="soft-icon mb-5 size-12 bg-rose-50 text-rose-700">
        <TriangleAlert aria-hidden="true" size={22} />
      </div>
      <h1 className="text-2xl">这一步没算完</h1>
      <p className="mt-3 leading-relaxed text-gray-600">
        页面在处理时出了错。已经落库的内容不会丢：实验的轮次、已提交的方案、已生成的复盘都在库里，
        重试一次通常能接上。
      </p>
      <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-gray-500">
        错误信息：{error.message || '未知错误'}
        {error.digest ? `（追踪号 ${error.digest}）` : ''}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button className="soft-btn soft-btn-primary min-h-11 px-4" onClick={reset} type="button">
          重试这一步
        </button>
        <Link className="soft-btn soft-btn-secondary min-h-11 px-4" href="/me">
          回我的记录
        </Link>
        <Link className="soft-btn soft-btn-ghost min-h-11 px-4" href="/">
          回首页
        </Link>
      </div>
    </main>
  )
}
