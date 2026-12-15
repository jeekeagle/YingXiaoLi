import { randomUUID } from 'node:crypto'

/** 全平台统一主键生成（varchar(36)） */
export function newId(): string {
  return randomUUID()
}
