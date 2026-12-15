/**
 * 确定性随机：同一 seed + 同一调用序列 = 同一结果。
 * 教学实验的所有"人"由此产生，保证课堂可复现、可对比、可复盘。
 */

/** FNV-1a 32 位字符串哈希 */
export function hashString(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

export interface Rng {
  next(): number
  /** [min, max) 均匀分布 */
  range(min: number, max: number): number
  /** 正态分布（Box-Muller），已截断到 [min, max] */
  normal(mean: number, sd: number, min: number, max: number): number
  pick<T>(list: readonly T[]): T
}

export function createRng(seed: string): Rng {
  let state = hashString(seed) || 1
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const range = (min: number, max: number) => min + next() * (max - min)
  return {
    next,
    range,
    normal(mean, sd, min, max) {
      const u = Math.max(next(), Number.EPSILON)
      const v = next()
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
      return Math.min(max, Math.max(min, mean + z * sd))
    },
    pick<T>(list: readonly T[]): T {
      return list[Math.floor(next() * list.length)]
    },
  }
}
