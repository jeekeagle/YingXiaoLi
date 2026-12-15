import Link from 'next/link'
import { adminTokenConfigured } from '@/core/auth/admin'
import { NewModeForm } from '@/components/admin/mode-forms'

export const dynamic = 'force-dynamic'

export default function NewModePage() {
  return (
    <main>
      <header className="mb-6">
        <Link href="/admin/modes" className="text-sm text-indigo-700 hover:underline">
          ← 教学模式
        </Link>
        <h1 className="mt-2 text-2xl">新建教学模式</h1>
        <p className="mt-3 max-w-3xl leading-relaxed text-gray-600">
          平台供给的是能力：智能体、角色、人群、介质、结算引擎。模式只是把已有的东西排成一节课。
          所以新建模式不需要写代码——它需要一个名字、一句说明，和一段你希望学生走过的顺序。
        </p>
        <p className="mt-2 max-w-3xl text-sm text-gray-500">
          已经有想改的模式？直接去它的装配器复制一份再改，比从空白的开始快，而且不动原模式。
        </p>
      </header>

      <NewModeForm tokenRequired={adminTokenConfigured()} />
    </main>
  )
}
