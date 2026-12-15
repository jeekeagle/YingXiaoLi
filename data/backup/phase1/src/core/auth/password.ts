// ---------------------------------------------------------------------------
// 密码哈希（scrypt，Node 内置，不引第三方依赖）
//
// 为什么不用 bcrypt/argon2：都要编译原生模块，部署到服务器时多一个失败点。
// scrypt 是 Node 标准库自带、抗 GPU 暴力破解的现成选择，N=16384 约 100ms/次。
//
// 存储格式：scrypt$N$r$p$saltB64$hashB64
//   参数写进格式里，将来调强度不需要迁移旧密码——旧格式仍可验证。
// ---------------------------------------------------------------------------

import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>

const PARAMS = { N: 16384, r: 8, p: 1 }
const KEY_LEN = 64
const MAX_MEM = 64 * 1024 * 1024

export const PASSWORD_MIN_LENGTH = 10

/** 强度检查返回 null 表示通过 */
export function checkPasswordStrength(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `密码至少 ${PASSWORD_MIN_LENGTH} 位`
  if (password.length > 200) return '密码过长'
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length
  if (kinds < 2) return '密码需要同时包含字母与数字（或符号）'
  if (/^(password|123456|qwerty|admin)/i.test(password)) return '这个密码太常见了，换一个'
  return null
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, KEY_LEN, { ...PARAMS, maxmem: MAX_MEM })
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), hash.toString('base64')].join('$')
}

/**
 * 验证密码。格式不认识、参数越界一律返回 false，不抛异常——
 * 登录路径上不该因为一条脏数据让整个页面 500。
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const parts = stored.split('$')
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false
    const [, n, r, p, saltB64, hashB64] = parts
    const N = Number(n)
    const R = Number(r)
    const P = Number(p)
    if (!Number.isInteger(N) || !Number.isInteger(R) || !Number.isInteger(P)) return false
    if (N < 1024 || N > 1 << 20) return false
    const salt = Buffer.from(saltB64, 'base64')
    const expected = Buffer.from(hashB64, 'base64')
    if (!salt.length || expected.length !== KEY_LEN) return false
    const actual = await scrypt(password, salt, expected.length, { N, r: R, p: P, maxmem: MAX_MEM })
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

/** 生成一次性初始密码（邀请成员时用），保证能过强度检查 */
export function generateInitialPassword(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = randomBytes(14)
  let body = ''
  for (const byte of bytes) body += alphabet[byte % alphabet.length]
  // 强制含数字与符号，避免生成的密码自己过不了强度检查
  return `${body.slice(0, 10)}-${body.slice(10)}7`
}
