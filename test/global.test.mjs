import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'

const bundlePath = fileURLToPath(new URL('../dist/zh-address-parse.global.js', import.meta.url))

function loadInBrowserLikeContext() {
  const sandbox = { console }
  sandbox.window = sandbox
  createContext(sandbox)
  runInContext(readFileSync(bundlePath, 'utf8'), sandbox)
  return sandbox
}

test('script 标签构建：暴露可调用的全局函数', () => {
  const sandbox = loadInBrowserLikeContext()
  assert.equal(typeof sandbox.ZhAddressParse, 'function', 'window.ZhAddressParse 未挂载')
  assert.equal(typeof sandbox.ZhAddressParseArea, 'object')
})

test('script 标签构建：内置三级数据，无需手动注册即可解析', () => {
  const { ZhAddressParse } = loadInBrowserLikeContext()
  const r = ZhAddressParse('广东省深圳市南山区深南大道1234号 王五 13800138000')
  assert.equal(r.province, '广东省')
  assert.equal(r.city, '深圳市')
  assert.equal(r.area, '南山区')
  assert.equal(r.name, '王五')
  assert.equal(r.phone, '13800138000')
})

test('script 标签构建：数据版本可查询', () => {
  const { ZhAddressParse } = loadInBrowserLikeContext()
  assert.match(ZhAddressParse.dataVersion(), /^\d{4}-\d{2}-\d{2}$/)
})

test('script 标签构建：两个沙箱互不干扰', () => {
  const a = loadInBrowserLikeContext()
  const b = loadInBrowserLikeContext()
  assert.notEqual(a.ZhAddressParse, b.ZhAddressParse)
  assert.deepEqual(a.ZhAddressParse('北京市海淀区中关村大街1号').area, '海淀区')
  assert.deepEqual(b.ZhAddressParse('北京市海淀区中关村大街1号').area, '海淀区')
})
