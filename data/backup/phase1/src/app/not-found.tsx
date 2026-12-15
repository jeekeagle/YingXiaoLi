import Link from 'next/link'
import { Compass } from 'lucide-react'

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col items-start px-6 py-20">
      <div className="soft-icon mb-5 size-12">
        <Compass aria-hidden="true" size={22} />
      </div>
      <h1 className="text-2xl">这个地址没有对应页面</h1>
      <p className="mt-3 leading-relaxed text-gray-600">
        常见原因有三种：会话编号抄错了一位；这局记录已经被清掉；或者它属于别的部署。
        如果是从「我的记录」点进来的，回那里重新找一次最稳。
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link className="soft-btn soft-btn-primary min-h-11 px-4" href="/">
          回首页
        </Link>
        <Link className="soft-btn soft-btn-secondary min-h-11 px-4" href="/me">
          查我的记录
        </Link>
        <Link className="soft-btn soft-btn-ghost min-h-11 px-4" href="/modes">
          看有哪些教学模式
        </Link>
      </div>
    </main>
  )
}
