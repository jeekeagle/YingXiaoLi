// ---------------------------------------------------------------------------
// 学生身份：不登录，但身份要完整
//
// 平台明确「学生不用登录」——课堂场景里让学生注册账号会直接毁掉一节课的开始。
// 学生的身份就是名册上的一行：班级码 + 学号 + 姓名。
//
// cookie 里存的是完整身份（班级 / 名册 / 学校 / 姓名 / 学号），不再只是一个学号字符串。
// 原因：成绩要按班出、会话要归属班级、资产要按校隔离——只存学号这些都做不到。
//
// 边界必须写清楚：这不是安全机制。知道班级码和学号就能看到对应记录。
// 因此这里只用于「找回自己的实验与成绩」，不做任何权限判定，页面会把这句话写在明处。
// ---------------------------------------------------------------------------

import { cookies } from 'next/headers'

export const STUDENT_COOKIE = 'yxl_student'
const MAX_AGE = 60 * 60 * 24 * 180

export interface StudentIdentity {
  /** 名册条目 id；老数据可能没有 */
  enrollmentId: string | null
  classId: string | null
  tenantId: string | null
  studentNo: string
  studentName: string | null
}

/** 兼容旧调用：传一个学号字符串也能用（不含班级归属） */
export async function rememberStudent(input: string | StudentIdentity): Promise<void> {
  const identity: StudentIdentity =
    typeof input === 'string'
      ? { enrollmentId: null, classId: null, tenantId: null, studentNo: input.trim().slice(0, 64), studentName: null }
      : {
        enrollmentId: input.enrollmentId,
        classId: input.classId,
        tenantId: input.tenantId,
        studentNo: input.studentNo.trim().slice(0, 64),
        studentName: input.studentName?.slice(0, 64) ?? null,
      }

  if (!identity.studentNo) return

  const jar = await cookies()
  jar.set(STUDENT_COOKIE, encodeURIComponent(JSON.stringify(identity)), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE,
  })
}

export async function currentStudent(): Promise<StudentIdentity | null> {
  const jar = await cookies()
  const raw = jar.get(STUDENT_COOKIE)?.value
  if (!raw) return null

  let decoded: string
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    return null
  }

  // 旧格式：直接是学号字符串
  if (!decoded.startsWith('{')) {
    const studentNo = decoded.trim()
    return studentNo
      ? { enrollmentId: null, classId: null, tenantId: null, studentNo, studentName: null }
      : null
  }

  try {
    const parsed = JSON.parse(decoded) as Partial<StudentIdentity>
    if (!parsed.studentNo) return null
    return {
      enrollmentId: parsed.enrollmentId ?? null,
      classId: parsed.classId ?? null,
      tenantId: parsed.tenantId ?? null,
      studentNo: String(parsed.studentNo),
      studentName: parsed.studentName ?? null,
    }
  } catch {
    return null
  }
}

/** 只要学号时用它（大量旧代码依赖） */
export async function rememberedStudent(): Promise<string | null> {
  const identity = await currentStudent()
  return identity?.studentNo ?? null
}

export async function forgetStudent(): Promise<void> {
  const jar = await cookies()
  jar.delete(STUDENT_COOKIE)
}

/** 学生是否已经通过班级码进入（有班级归属） */
export function hasClass(identity: StudentIdentity | null): boolean {
  return Boolean(identity?.classId && identity?.enrollmentId)
}
