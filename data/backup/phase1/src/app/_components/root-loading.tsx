export default function Loading() {
  return (
    <main className="mx-auto max-w-6xl px-6 py-16" aria-busy="true" aria-live="polite">
      <div className="h-4 w-40 animate-pulse rounded bg-slate-200/70" />
      <div className="mt-4 h-9 w-2/3 animate-pulse rounded bg-slate-200/70" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="soft-card p-6">
            <div className="h-4 w-24 animate-pulse rounded bg-slate-200/70" />
            <div className="mt-3 h-3 w-full animate-pulse rounded bg-slate-100" />
            <div className="mt-2 h-3 w-4/5 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <p className="mt-8 text-sm text-gray-400">正在准备这一步…</p>
    </main>
  )
}
