import assert from 'node:assert/strict'
import { test } from 'node:test'

import areaData from '../dist/data/area.js'
import streetData from '../dist/data/street.js'
import AddressParse, { createParser } from '../dist/index.js'

AddressParse.use(areaData, streetData)

test('四级解析：省 / 市 / 区县 / 街道全部命中', () => {
  const r = AddressParse('广东省深圳市南山区南头街道深南大道1234号')
  assert.equal(r.province, '广东省')
  assert.equal(r.city, '深圳市')
  assert.equal(r.area, '南山区')
  assert.equal(r.street, '南头街道')
  assert.equal(r.streetCode, '440305001000')
  assert.equal(r.detail, '深南大道1234号')
})

test('四级解析：直辖市 + 街道 + 姓名 + 手机号', () => {
  const r = AddressParse('北京市朝阳区望京街道阜通东大街6号院3号楼 张三 13800138000')
  assert.equal(r.province, '北京市')
  assert.equal(r.city, '北京市')
  assert.equal(r.area, '朝阳区')
  assert.equal(r.street, '望京街道')
  assert.equal(r.detail, '阜通东大街6号院3号楼')
  assert.equal(r.name, '张三')
  assert.equal(r.phone, '13800138000')
})

test('四级解析：镇 / 乡 同样支持', () => {
  const town = AddressParse('广东省广州市白云区人和镇xx村1组')
  assert.equal(town.area, '白云区')
  assert.equal(town.street, '人和镇')
  assert.equal(town.streetCode, '440111103000')

  const village = AddressParse('北京市朝阳区南磨房乡xx路1号')
  assert.equal(village.street, '南磨房乡')
  assert.equal(village.streetCode, '110105021000')
})

test('街道名与路名相邻时不被简称误切', () => {
  // 「宁海路街道」既含街道名又含路名，简称「宁海路」若被切走会污染 detail
  const r = AddressParse('江苏省南京市鼓楼区宁海路街道山西路84号')
  assert.equal(r.area, '鼓楼区')
  assert.equal(r.street, '宁海路街道')
  assert.equal(r.streetCode, '320106001000')
  assert.equal(r.detail, '山西路84号')
})

test('同名街道按上级链路消歧', () => {
  // 全国有 82 个「城关镇」，必须靠已解析的省市县定位
  const tj = AddressParse('天津市武清区城关镇xx村')
  assert.equal(tj.street, '城关镇')
  assert.equal(tj.streetCode, '120114110000')

  const nm = AddressParse('内蒙古呼和浩特市和林格尔县城关镇xx村')
  assert.equal(nm.street, '城关镇')
  assert.equal(nm.streetCode, '150123100000')

  assert.notEqual(tj.streetCode, nm.streetCode)
})

test('parseStreet=false 可退回三级，街道名留在 detail', () => {
  const r = AddressParse('浙江省杭州市余杭区五常街道文一西路969号', { parseStreet: false })
  assert.equal(r.area, '余杭区')
  assert.equal(r.street, '')
  assert.ok(r.detail.includes('五常街道'), `detail 应保留街道名，实际：${r.detail}`)
})

test('未注册街道数据时只解析三级', () => {
  const parse = createParser(areaData)
  const r = parse('广东省广州市天河区员村街道黄埔大道中1号')
  assert.equal(r.area, '天河区')
  assert.equal(r.street, '')
  assert.ok(r.detail.includes('员村街道'))
})

test('createParser 持有独立街道数据', () => {
  const parse = createParser(areaData, streetData)
  const r = parse('广东省广州市天河区员村街道xx路1号')
  assert.equal(r.street, '员村街道')
  assert.equal(r.streetCode, '440106002000')
})

test('街道数据质量：无撤销/注释残留，父级区县均存在', () => {
  const rows = streetData.s.split('\n').filter(Boolean).map((l) => l.split(' '))
  assert.ok(rows.length >= 38000, `街道数量异常：${rows.length}`)

  const counties = new Set(areaData.a.split('\n').map((l) => l.split(' ')[0]))
  let orphans = 0
  for (const [code, name, parent] of rows) {
    assert.equal(code.length, 9, `街道码位数异常：${code}`)
    assert.ok(!/[（）()【】]/.test(name), `名称含注释残留：${name}`)
    assert.ok(!/撤销|废止|更名/.test(name), `已撤销区划未剔除：${name}`)
    if (!counties.has(parent)) orphans++
  }
  assert.equal(orphans, 0, `${orphans} 条街道的父级区县不存在`)
})

test('开启街道数据后 dataVersion 可用', () => {
  assert.match(AddressParse.dataVersion(), /^\d{4}-\d{2}-\d{2}$/)
})

test('直筒子市：街道/镇提升到区县槽，三级完整', () => {
  const r = AddressParse('广东省东莞市石龙镇中山中路85号明兴理发店')
  assert.equal(r.province, '广东省')
  assert.equal(r.city, '东莞市')
  assert.equal(r.area, '石龙镇')
  assert.equal(r.areaCode, '441900102000')
  assert.equal(r.street, '')
  assert.equal(r.streetCode, '')
  assert.equal(r.detail, '中山中路85号明兴理发店')

  const zs = AddressParse('广东省中山市东区街道xx路1号')
  assert.equal(zs.province, '广东省')
  assert.equal(zs.city, '中山市')
  assert.equal(zs.area, '东区街道')
  assert.equal(zs.areaCode, '442000002000')
  assert.equal(zs.street, '')
})

test('直筒子市：镇名与他市重名时靠已解析的市消歧', () => {
  // 「石龙镇」不止东莞有，未写区县时只能靠市级链路定位
  const r = AddressParse('东莞市石龙镇中山中路85号')
  assert.equal(r.province, '广东省')
  assert.equal(r.area, '石龙镇')
  assert.equal(r.areaCode, '441900102000')
})

test('直筒子市：地址未写街道时区县兜底为市名', () => {
  const r = AddressParse('广东省东莞市鸿福路106号 南峰中心七楼')
  assert.equal(r.province, '广东省')
  assert.equal(r.city, '东莞市')
  assert.equal(r.area, '东莞市')
  assert.equal(r.areaCode, '441900000000')
  assert.equal(r.street, '')
  assert.ok(r.detail.includes('鸿福路106号'), `detail：${r.detail}`)
})

test('直筒子市：仅三级数据时区县同样兜底为市名', () => {
  const parse = createParser(areaData)
  const r = parse('广东省东莞市石龙镇中山中路85号')
  assert.equal(r.province, '广东省')
  assert.equal(r.city, '东莞市')
  assert.equal(r.area, '东莞市')
  assert.equal(r.areaCode, '441900000000')
  assert.ok(r.detail.includes('石龙镇'), `detail：${r.detail}`)
})

test('街道名不会凭空反推出整条省市链', () => {
  // 哈尔滨市平房区确有「新疆街道」，若允许它建立链路，整条地址会被劫持到黑龙江
  const xj = AddressParse('新疆乌鲁木齐市天山区解放南路1号')
  assert.equal(xj.province, '新疆维吾尔自治区')
  assert.equal(xj.city, '乌鲁木齐市')
  assert.equal(xj.area, '天山区')
  assert.equal(xj.street, '')
  assert.ok(xj.detail.includes('解放南路1号'), `detail 应保留路名，实际：${xj.detail}`)

  // 山东省金乡县确有「司马镇」，不能吃掉复姓「司马」
  const sm = AddressParse('司马光 山西省运城市盐湖区xx路1号')
  assert.equal(sm.province, '山西省')
  assert.equal(sm.city, '运城市')
  assert.equal(sm.area, '盐湖区')
  assert.equal(sm.street, '')
  assert.equal(sm.name, '司马光')
})

test('区县已确定后，简称街道仍可命中', () => {
  const r = AddressParse('山东省济宁市金乡县司马镇xx村')
  assert.equal(r.area, '金乡县')
  assert.equal(r.street, '司马镇')
  assert.equal(r.streetCode, '370828107000')
  assert.equal(r.detail, 'xx村')
})

test('缺乏上文时只接受全国唯一的街道全称', () => {
  // 望京街道全国唯一，可以据此反推朝阳区 / 北京市
  const unique = AddressParse('望京街道阜通东大街6号院')
  assert.equal(unique.province, '北京市')
  assert.equal(unique.area, '朝阳区')
  assert.equal(unique.street, '望京街道')

  // 全国有 82 个城关镇，无上文时宁可不猜，也不能留下半个「镇」字
  const ambiguous = AddressParse('城关镇人民路1号')
  assert.equal(ambiguous.province, '')
  assert.equal(ambiguous.area, '')
  assert.equal(ambiguous.street, '')
  assert.equal(ambiguous.detail, '城关镇人民路1号')
})
