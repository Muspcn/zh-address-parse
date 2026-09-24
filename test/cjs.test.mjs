import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)

test('CommonJS：require 直接拿到可调用函数与数据对象', () => {
  const AddressParse = require('../dist/index.cjs')
  const areaData = require('../dist/data/area.cjs')
  const streetData = require('../dist/data/street.cjs')

  assert.equal(typeof AddressParse, 'function', 'require 应直接得到解析函数，而非命名空间对象')
  assert.equal(typeof areaData.p, 'string', 'require 应直接得到数据对象')
  assert.equal(typeof streetData.s, 'string')

  AddressParse.use(areaData)
  const r = AddressParse('上海市浦东新区世纪大道100号')
  assert.equal(r.province, '上海市')
  assert.equal(r.city, '上海市')
  assert.equal(r.area, '浦东新区')
  assert.equal(r.detail, '世纪大道100号')
})

test('CommonJS：静态方法与 ESM 命名导出一致', () => {
  const AddressParse = require('../dist/index.cjs')
  const areaData = require('../dist/data/area.cjs')

  assert.equal(typeof AddressParse.use, 'function')
  assert.equal(typeof AddressParse.dataVersion, 'function')
  assert.equal(typeof AddressParse.createParser, 'function')

  const parse = AddressParse.createParser(areaData)
  assert.equal(parse('北京市海淀区中关村大街1号').area, '海淀区')
  assert.match(AddressParse.dataVersion(), /^\d{4}-\d{2}-\d{2}$/)
})

test('浏览器全局产物可通过包名子路径解析', () => {
  const file = require.resolve('@qisen/zh-address-parse/dist/zh-address-parse.global.js')
  assert.ok(file.endsWith('zh-address-parse.global.js'), file)
})
