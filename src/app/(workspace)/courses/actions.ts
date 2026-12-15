'use server'

// ---------------------------------------------------------------------------
// 课程与课次的服务端动作
//
// 为什么「建课程」和「排课次」是两组动作，而不是一个「保存」：
//
//   课程是一学期一次的事（这门课叫什么、哪个学期）；
//   课次是每次上课前都可能调的事（把第 5 次课的主题改一下、换一个模式）。
//   合成一个表单，教师改第 5 次课的标题时，会把整门课的学期一起提交一遍。
//
// 所有动作都只做「校验 + 调用服务层 + revalidate」：业务判据（模式可见性、
// 序号、状态机）在 core/course/service.ts 里，一处实现。
// ---------------------------------------------------------------------------

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireRole } from '@/core/auth/context'
import { createCourse, createLesson, removeLesson, updateCourse, updateLesson } from '@/core/course/service'

export interface CourseState {
  error?: string
  ok?: string
}

const courseInput = z.object({
  name: z.string().trim().min(2, '课程名至少 2 个字').max(128),
  term: z.string().trim().max(32).optional(),
  description: z.string().trim().max(1000).optional(),
})

const lessonInput = z.object({
  title: z.string().trim().min(2, '这次课要有个标题').max(255),
  modeKey: z.string().trim().min(1, '选一个教学模式').max(128),
  summary: z.string().trim().max(1000).optional(),
  seq: z.coerce.number().int().min(1).max(99).optional(),
  // 下面三列是生成器真正读到的课次内容。界面上新建的课次从前只能填标题、
  // 摘要与模式，于是它备出来的材料与同模式的另一次课长得一模一样——
  // 课程这一层等于白建。这三个字段是补那个缺口。
  coreContent: z.string().trim().max(8000).optional(),
  theoryRefs: z.string().trim().max(1000).optional(),
  caseRefs: z.string().trim().max(1000).optional(),
})

/** 逗号 / 顿号 / 换行分隔的名称列表 → 名称数组（按名称查理论库，不是存 id） */
function parseNames(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12)
}

export async function createCourseAction(_prev: CourseState, form: FormData): Promise<CourseState> {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  const parsed = courseInput.safeParse({
    name: form.get('name'),
    term: form.get('term') || undefined,
    description: form.get('description') || undefined,
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? '填写不完整' }

  try {
    const id = await createCourse({
      tenantId: auth.tenant.id,
      name: parsed.data.name,
      term: parsed.data.term ?? null,
      description: parsed.data.description ?? null,
      ownerId: auth.user.id,
    })
    revalidatePath('/courses')
    // 建完直接进课程页排课次：建课程不是终点，排好 8 次课才是
    redirect(`/courses/${id}`)
  } catch (error) {
    // redirect() 抛的是 NEXT_REDIRECT，不会走到这里
    return { error: error instanceof Error ? error.message : '建课程失败' }
  }
}

export async function updateCourseAction(_prev: CourseState, form: FormData): Promise<CourseState> {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  const courseId = String(form.get('courseId') ?? '')
  if (!courseId) return { error: '缺少课程标识' }
  const parsed = courseInput.safeParse({
    name: form.get('name'),
    term: form.get('term') || undefined,
    description: form.get('description') || undefined,
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? '填写不完整' }

  try {
    await updateCourse({
      tenantId: auth.tenant.id,
      courseId,
      name: parsed.data.name,
      term: parsed.data.term ?? null,
      description: parsed.data.description ?? null,
    })
    revalidatePath('/courses')
    revalidatePath(`/courses/${courseId}`)
    return { ok: '已保存' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '保存失败' }
  }
}

export async function createLessonAction(_prev: CourseState, form: FormData): Promise<CourseState> {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  const courseId = String(form.get('courseId') ?? '')
  if (!courseId) return { error: '缺少课程标识' }
  const parsed = lessonInput.safeParse({
    title: form.get('title'),
    modeKey: form.get('modeKey'),
    summary: form.get('summary') || undefined,
    seq: form.get('seq') || undefined,
    coreContent: form.get('coreContent') || undefined,
    theoryRefs: form.get('theoryRefs') || undefined,
    caseRefs: form.get('caseRefs') || undefined,
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? '填写不完整' }

  try {
    await createLesson({
      tenantId: auth.tenant.id,
      courseId,
      title: parsed.data.title,
      modeKey: parsed.data.modeKey,
      summary: parsed.data.summary ?? null,
      seq: parsed.data.seq ?? null,
      coreContent: parsed.data.coreContent ?? null,
      theoryRefs: parseNames(parsed.data.theoryRefs),
      caseRefs: parseNames(parsed.data.caseRefs),
      status: 'ready',
    })
    revalidatePath(`/courses/${courseId}`)
    revalidatePath('/prep')
    return { ok: `已排上：${parsed.data.title}` }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '新增课次失败' }
  }
}

export async function updateLessonAction(_prev: CourseState, form: FormData): Promise<CourseState> {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  const courseId = String(form.get('courseId') ?? '')
  const lessonId = String(form.get('lessonId') ?? '')
  if (!courseId || !lessonId) return { error: '缺少标识' }

  // 状态单独走一条：界面上是一个开关，提交的是它自己那一个值
  const status = String(form.get('status') ?? '')
  if (status === 'draft' || status === 'ready') {
    try {
      await updateLesson({ tenantId: auth.tenant.id, lessonId, status })
      revalidatePath(`/courses/${courseId}`)
      revalidatePath('/prep')
      return { ok: status === 'ready' ? '这次课已设为可上' : '已退回草稿：学生暂时看不到这次课' }
    } catch (error) {
      return { error: error instanceof Error ? error.message : '改状态失败' }
    }
  }

  const parsed = lessonInput.safeParse({
    title: form.get('title'),
    modeKey: form.get('modeKey'),
    summary: form.get('summary') || undefined,
    seq: form.get('seq') || undefined,
    coreContent: form.get('coreContent') || undefined,
    theoryRefs: form.get('theoryRefs') || undefined,
    caseRefs: form.get('caseRefs') || undefined,
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? '填写不完整' }

  try {
    await updateLesson({
      tenantId: auth.tenant.id,
      lessonId,
      title: parsed.data.title,
      modeKey: parsed.data.modeKey,
      summary: parsed.data.summary ?? null,
      seq: parsed.data.seq,
      coreContent: parsed.data.coreContent ?? null,
      theoryRefs: parseNames(parsed.data.theoryRefs),
      caseRefs: parseNames(parsed.data.caseRefs),
    })
    revalidatePath(`/courses/${courseId}`)
    revalidatePath('/prep')
    return { ok: '已保存' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '保存失败' }
  }
}

export async function removeLessonAction(_prev: CourseState, form: FormData): Promise<CourseState> {
  const auth = await requireRole('tenant_admin', 'course_lead', 'teacher')
  const courseId = String(form.get('courseId') ?? '')
  const lessonId = String(form.get('lessonId') ?? '')
  if (!courseId || !lessonId) return { error: '缺少标识' }
  try {
    await removeLesson({ tenantId: auth.tenant.id, lessonId })
    revalidatePath(`/courses/${courseId}`)
    revalidatePath('/prep')
    return { ok: '已从课程里移出这次课（已备好的材料保留在材料册里）' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : '移除失败' }
  }
}
