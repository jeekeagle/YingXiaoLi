// ---------------------------------------------------------------------------
// 多租户与认证内核的确定性测试（不依赖数据库与网络）
//
// 重点覆盖两件「出错代价最大」的事：
//   1. 权限矩阵：越权必须被枚举出来，而不是靠页面上有没有按钮
//   2. 密码哈希：错误密码不能通过；脏数据不能让登录路径崩掉
// ---------------------------------------------------------------------------

import test from 'node:test'
import assert from 'node:assert/strict'
import { can, outranks, permissionsOf, ROLE_HOME, ROLES, type Role } from '../src/core/auth/permissions'
import { preferTenant, preferTenantAll, visibleScope, PLATFORM_TENANT_ID } from '../src/core/tenant/scope'
import { checkPasswordStrength, hashPassword, verifyPassword, PASSWORD_MIN_LENGTH } from '../src/core/auth/password'

// ── 权限矩阵 ──────────────────────────────────────────────────────────────

test('平台运营方不能读任何学校的课堂数据', () => {
  assert.equal(can('platform_admin', 'session.read_all'), false)
  assert.equal(can('platform_admin', 'class.read_all'), false)
  assert.equal(can('platform_admin', 'member.read'), false)
  // 但它必须能管学校与内置资产
  assert.equal(can('platform_admin', 'tenant.create'), true)
  assert.equal(can('platform_admin', 'asset.publish'), true)
})

test('学校管理员不能创建学校、不能发布平台内置资产', () => {
  assert.equal(can('tenant_admin', 'tenant.create'), false)
  assert.equal(can('tenant_admin', 'asset.publish'), false)
  assert.equal(can('tenant_admin', 'settings.manage_platform'), false)
  // 本校范围内是最高权限
  assert.equal(can('tenant_admin', 'member.manage'), true)
  assert.equal(can('tenant_admin', 'asset.manage'), true)
})

test('教师不能改成员角色、不能改教学模式编排', () => {
  assert.equal(can('teacher', 'member.manage'), false)
  assert.equal(can('teacher', 'asset.manage'), false)
  // 但可以建班、开课、生成介质
  assert.equal(can('teacher', 'class.create'), true)
  assert.equal(can('teacher', 'class.assign'), true)
  assert.equal(can('teacher', 'medium.generate'), true)
})

test('助教只读：不能开课、不能生成介质', () => {
  assert.equal(can('assistant', 'session.read_all'), true)
  assert.equal(can('assistant', 'class.read_all'), true)
  assert.equal(can('assistant', 'class.create'), false)
  assert.equal(can('assistant', 'medium.generate'), false)
  assert.equal(can('assistant', 'member.invite'), false)
})

test('课程负责人不能改成员、不能创建学校，但能编排与开课', () => {
  assert.equal(can('course_lead', 'member.manage'), false)
  assert.equal(can('course_lead', 'tenant.create'), false)
  assert.equal(can('course_lead', 'asset.manage'), true)
  assert.equal(can('course_lead', 'class.create'), true)
})

test('每个角色都有登录后的落地页，且助教没有管理端入口', () => {
  for (const role of ROLES) {
    assert.ok(ROLE_HOME[role].startsWith('/'), `${role} 缺少落地页`)
  }
  // 三条工作线各有自己的落地页：运营方在全站概览，校管与课程负责人落在配置总览
  // （学期初要建班组课），教师与助教落在上课台（每天回来的地方）。
  assert.equal(ROLE_HOME.platform_admin, '/ops')
  assert.equal(ROLE_HOME.tenant_admin, '/setup')
  assert.equal(ROLE_HOME.course_lead, '/setup')
  assert.equal(ROLE_HOME.teacher, '/class')
  // 助教的落地页必须是只读界面，不能是任何管理端
  assert.equal(ROLE_HOME.assistant, '/class')
  for (const role of ROLES) {
    assert.ok(!ROLE_HOME[role].startsWith('/admin'), `${role} 的落地页不该是管理端`)
  }
})

test('角色强弱序：同级不能互相管理', () => {
  assert.equal(outranks('tenant_admin', 'teacher'), true)
  assert.equal(outranks('tenant_admin', 'tenant_admin'), false)
  assert.equal(outranks('teacher', 'tenant_admin'), false)
  assert.equal(outranks('platform_admin', 'tenant_admin'), true)
  assert.equal(outranks('assistant', 'teacher'), false)
})

test('权限名单不重复', () => {
  for (const role of ROLES) {
    const list = permissionsOf(role)
    assert.equal(new Set(list).size, list.length, `${role} 权限重复`)
  }
})

// ── 租户作用域 ─────────────────────────────────────────────────────────────

const SCHOOL_A = '11111111-1111-4111-8111-111111111111'
const SCHOOL_B = '33333333-3333-4333-8333-333333333333'

test('同 key 资产：本校覆盖优先于平台内置', () => {
  const rows = [
    { tenant_id: PLATFORM_TENANT_ID, key: 'soft-ui', name: '平台版' },
    { tenant_id: SCHOOL_A, key: 'soft-ui', name: '本校版' },
  ]
  assert.equal(preferTenant(rows, SCHOOL_A, (row) => row.key)?.name, '本校版')
  assert.equal(preferTenant(rows, SCHOOL_B, (row) => row.key)?.name, '平台版')
})

test('没有本校覆盖时回退平台内置，而不是返回空', () => {
  const rows = [{ tenant_id: PLATFORM_TENANT_ID, key: 'quiz' }]
  assert.equal(preferTenant(rows, SCHOOL_A, (row) => row.key)?.tenant_id, PLATFORM_TENANT_ID)
})

test('列表去重：每个 key 只留一条，本校版优先', () => {
  const rows = [
    { tenant_id: PLATFORM_TENANT_ID, key: 'quiz', name: '平台版' },
    { tenant_id: SCHOOL_A, key: 'quiz', name: '本校版' },
    { tenant_id: PLATFORM_TENANT_ID, key: 'timeline', name: '时间线' },
  ]
  const picked = preferTenantAll(rows, SCHOOL_A, (row) => row.key)
  assert.equal(picked.length, 2)
  assert.equal(picked.find((row) => row.key === 'quiz')?.name, '本校版')
  assert.equal(picked.find((row) => row.key === 'timeline')?.name, '时间线')
})

test('空列表不抛异常', () => {
  assert.equal(preferTenant([], SCHOOL_A, (row: { tenant_id: string; key: string }) => row.key), undefined)
  assert.deepEqual(preferTenantAll([], SCHOOL_A, (row: { tenant_id: string; key: string }) => row.key), [])
})

test('可见范围：平台租户只看内置，学校租户看内置加本校', () => {
  // 只断言不抛错且返回 SQL 条件对象（真正过滤在数据库里）
  assert.ok(visibleScope({} as never, PLATFORM_TENANT_ID))
  assert.ok(visibleScope({} as never, SCHOOL_A))
})

// ── 密码 ──────────────────────────────────────────────────────────────────

test('密码哈希可验证，错误密码不通过', async () => {
  const hash = await hashPassword('Teaching@2026')
  assert.equal(await verifyPassword('Teaching@2026', hash), true)
  assert.equal(await verifyPassword('Teaching@2025', hash), false)
  assert.equal(await verifyPassword('', hash), false)
})

test('同一密码两次哈希不同（盐不同），但都能验证', async () => {
  const a = await hashPassword('SamePassword1')
  const b = await hashPassword('SamePassword1')
  assert.notEqual(a, b)
  assert.equal(await verifyPassword('SamePassword1', a), true)
  assert.equal(await verifyPassword('SamePassword1', b), true)
})

test('哈希格式写错不抛异常，只返回 false', async () => {
  for (const bad of ['', 'plain', 'scrypt$1$2$3', 'bcrypt$16384$8$1$aa$bb', 'scrypt$16384$8$1$aaaa$bbbb']) {
    assert.equal(await verifyPassword('anything', bad), false, `脏数据 ${bad} 不该通过`)
  }
})

test('强度检查：太短、太常见、单一字符类型都不通过', () => {
  assert.ok(checkPasswordStrength('abc'))
  assert.ok(checkPasswordStrength('password123'))
  assert.ok(checkPasswordStrength('1234567890'))
  assert.equal(checkPasswordStrength('Teaching2026'), null)
  assert.equal(checkPasswordStrength('x'.repeat(PASSWORD_MIN_LENGTH)), '密码需要同时包含字母与数字（或符号）')
})

// ── 学生身份降级 ───────────────────────────────────────────────────────────

test('所有角色都能被矩阵覆盖，没有遗漏分支', () => {
  const roles: Role[] = ['platform_admin', 'tenant_admin', 'course_lead', 'teacher', 'assistant']
  for (const role of roles) {
    assert.ok(permissionsOf(role).length > 0, `${role} 没有任何权限，可能是矩阵写漏了`)
  }
})
