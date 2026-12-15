'use client'

import { useActionState } from 'react'
import { Loader2, LogIn } from 'lucide-react'
import { enterClassroom, type EnterState } from './actions'

const initial: EnterState = {}

export function EnterButton({ code, resuming }: { code: string; resuming: boolean }) {
  const [state, action, pending] = useActionState(enterClassroom, initial)

  return (
    <form action={action} className="mt-6">
      <input type="hidden" name="code" value={code} />
      <button
        type="submit"
        disabled={pending}
        className="soft-btn soft-btn-primary min-h-12 w-full px-6 text-base"
      >
        {pending ? (
          <>
            <Loader2 aria-hidden="true" size={16} className="animate-spin" />
            正在进入课堂…
          </>
        ) : (
          <>
            <LogIn aria-hidden="true" size={16} />
            {resuming ? '继续上课' : '进入课堂'}
          </>
        )}
      </button>
      {state.error ? (
        <p className="mt-3 text-center text-sm text-red-600" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  )
}
