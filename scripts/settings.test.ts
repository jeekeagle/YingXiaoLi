import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coerceSetting, SETTING_DEFS, type SettingDef } from '../src/core/settings/defs'

const text: SettingDef = { key: 'a.text', label: '文本', type: 'text', defaultValue: '默认', hint: '' }
const bool: SettingDef = { key: 'a.bool', label: '开关', type: 'boolean', defaultValue: true, hint: '' }
const num: SettingDef = { key: 'a.num', label: '数字', type: 'number', defaultValue: 2000, min: 200, max: 8000, hint: '' }

test('缺值时用默认值，不让页面因为一条空配置打不开', () => {
  assert.equal(coerceSetting(text, null), '默认')
  assert.equal(coerceSetting(text, undefined), '默认')
  assert.equal(coerceSetting(num, null), 2000)
})

test('数字越界夹到区间内，非数字退回默认值', () => {
  assert.equal(coerceSetting(num, 50), 200)
  assert.equal(coerceSetting(num, 99999), 8000)
  assert.equal(coerceSetting(num, '1500'), 1500)
  assert.equal(coerceSetting(num, 'abc'), 2000)
  assert.equal(coerceSetting(num, Number.NaN), 2000)
})

test('开关只认真值，字符串 "false" 不等于关闭', () => {
  assert.equal(coerceSetting(bool, true), true)
  assert.equal(coerceSetting(bool, false), false)
  // 表单未勾选时根本不会提交该字段，落到这里就是 false
  assert.equal(coerceSetting(bool, 0), false)
  assert.equal(coerceSetting(bool, 'on'), true)
})

test('文本值非字符串时转成字符串，不返回对象', () => {
  assert.equal(coerceSetting(text, 12), '12')
  assert.equal(typeof coerceSetting(text, { a: 1 }), 'string')
})

test('定义表本身合法：键唯一、默认值能通过自己的收敛', () => {
  const keys = SETTING_DEFS.map((def) => def.key)
  assert.equal(new Set(keys).size, keys.length)
  for (const def of SETTING_DEFS) {
    assert.match(def.key, /^[a-z][a-zA-Z]*\.[a-zA-Z]+$/, `${def.key} 命名不合规`)
    assert.equal(coerceSetting(def, def.defaultValue), def.defaultValue, `${def.key} 的默认值不合法`)
    if (def.type === 'number') assert.ok((def.min ?? 0) <= Number(def.defaultValue), `${def.key} 默认值低于下限`)
  }
})
