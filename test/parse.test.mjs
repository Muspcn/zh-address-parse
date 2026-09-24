import assert from 'node:assert/strict'
import { test } from 'node:test'

import areaData from '../dist/data/area.js'
import AddressParse, { createParser } from '../dist/index.js'

AddressParse.use(areaData)

const pick = (r) => ({
  province: r.province,
  city: r.city,
  area: r.area,
  detail: r.detail,
  name: r.name,
  phone: r.phone,
  postalCode: r.postalCode,
})

test('直辖市：省 / 市 同名，区县正确', () => {
  const r = AddressParse('北京市朝阳区望京街道阜通东大街6号院3号楼 张三 13800138000')
  assert.equal(r.province, '北京市')
  assert.equal(r.city, '北京市')
  assert.equal(r.area, '朝阳区')
  assert.equal(r.name, '张三')
  assert.equal(r.phone, '13800138000')
  assert.equal(r.areaCode, '110105000000')
  assert.ok(!r.detail.includes('13800138000'), '手机号不应残留在详细地址中')
})

test('完整省市区 + 手机号 + 邮编互不干扰', () => {
  const r = AddressParse('广东省深圳市南山区科技园南路1号 李四 13900139000 518000')
  assert.equal(r.province, '广东省')
  assert.equal(r.city, '深圳市')
  assert.equal(r.area, '南山区')
  assert.equal(r.name, '李四')
  assert.equal(r.phone, '13900139000')
  assert.equal(r.postalCode, '518000')
})

test('无行政后缀的简称写法', () => {
  const r = AddressParse('广东深圳南山科技园路1号')
  assert.equal(r.province, '广东省')
  assert.equal(r.city, '深圳市')
  assert.equal(r.area, '南山区')
  assert.equal(r.detail, '科技园路1号')
})

test('只写区县时反推省市', () => {
  const r = AddressParse('海淀区中关村大街1号')
  assert.equal(r.province, '北京市')
  assert.equal(r.city, '北京市')
  assert.equal(r.area, '海淀区')
})

test('省直辖县级市挂到正确的省，且不会错配到同省地级市', () => {
  const r = AddressParse('河南省济源市济水街道xx路1号')
  assert.equal(r.province, '河南省')
  assert.equal(r.area, '济源市')
  assert.equal(r.areaCode, '419001000000')
  assert.notEqual(r.cityCode, '410100000000', '济源市不属于郑州市')
})

test('民族自治区简称', () => {
  const r = AddressParse('内蒙古呼和浩特市新城区中山路1号')
  assert.equal(r.province, '内蒙古自治区')
  assert.equal(r.city, '呼和浩特市')
  assert.equal(r.area, '新城区')
})

test('姓名与门牌粘连时仍可切分', () => {
  const r = AddressParse('广东省广州市天河区天河路100号201房王五')
  assert.equal(r.area, '天河区')
  assert.equal(r.name, '王五')
  assert.ok(!r.detail.includes('王五'))
})

test('表单式文本：标签、全角标点、固话', () => {
  const r = AddressParse('收件人：赵六 联系电话：010-88886666 地址：浙江省杭州市余杭区文一西路969号 邮编：311121')
  assert.equal(r.province, '浙江省')
  assert.equal(r.city, '杭州市')
  assert.equal(r.area, '余杭区')
  assert.equal(r.name, '赵六')
  assert.equal(r.phone, '01088886666')
  assert.equal(r.postalCode, '311121')
})

test('路名中的城市名不被误判为行政区划', () => {
  const r = AddressParse('上海市黄浦区天津路1号')
  assert.equal(r.area, '黄浦区')
  assert.ok(r.detail.includes('天津路1号'), `天津路应留在详细地址中，实际：${r.detail}`)
})

test('同名区县在缺乏上文时结果稳定', () => {
  const a = AddressParse('朝阳区建国路88号')
  const b = AddressParse('朝阳区建国路88号')
  assert.deepEqual(pick(a), pick(b))
  assert.equal(a.province, '北京市')
})

test('手机号常见分隔写法', () => {
  for (const raw of ['138-0013-8000', '138 0013 8000', '8613800138000', '13800138000']) {
    const r = AddressParse(`江苏省南京市鼓楼区山西路84号 ${raw}`)
    assert.equal(r.phone, '13800138000', `无法识别：${raw}`)
  }
})

test('空输入返回空结果', () => {
  const r = AddressParse('')
  assert.deepEqual(pick(r), {
    province: '',
    city: '',
    area: '',
    detail: '',
    name: '',
    phone: '',
    postalCode: '',
  })
})

test('返回 12 位官方区划码', () => {
  const r = AddressParse('广东省深圳市南山区')
  assert.equal(r.provinceCode, '440000000000')
  assert.equal(r.cityCode, '440300000000')
  assert.equal(r.areaCode, '440305000000')
})

test('createParser 持有独立数据，不依赖全局注册', () => {
  const parse = createParser(areaData)
  const r = parse('四川省成都市武侯区人民南路1号')
  assert.equal(r.province, '四川省')
  assert.equal(r.city, '成都市')
  assert.equal(r.area, '武侯区')
})

test('extraGovData 仅对本次解析生效，不污染后续调用', () => {
  const extra = {
    area: [{ code: '999999', name: '虚拟区', cityCode: '4403' }],
  }
  const withExtra = AddressParse('广东省深圳市虚拟区某路1号', { extraGovData: extra })
  assert.equal(withExtra.area, '虚拟区')

  const withoutExtra = AddressParse('广东省深圳市虚拟区某路1号')
  assert.notEqual(withoutExtra.area, '虚拟区', '自定义区划泄漏到了全局')
  assert.ok(withoutExtra.detail.includes('虚拟区'))

  // 连续多次传入同一个 extra 对象，结果应保持一致（旧版会不断累加）
  const again = AddressParse('广东省深圳市虚拟区某路1号', { extraGovData: extra })
  assert.deepEqual(pick(withExtra), pick(again))
})

test('textFilter 可剔除自定义噪声词', () => {
  const r = AddressParse('電話13800138000 聯系人张三 广东省深圳市南山区科技园路1号', {
    textFilter: ['電話', '聯系人'],
  })
  assert.equal(r.area, '南山区')
  assert.equal(r.phone, '13800138000')
})

test('数据完整性：每个区县都能挂到存在的市，每个市都能挂到存在的省', () => {
  const provinces = new Set(areaData.p.split('\n').map((l) => l.split(' ')[0]))
  const cities = new Set(areaData.c.split('\n').map((l) => l.split(' ')[0]))
  const cityRows = areaData.c.split('\n').map((l) => l.split(' '))
  const areaRows = areaData.a.split('\n').map((l) => l.split(' '))

  assert.ok(provinces.size >= 30, `省级数量异常：${provinces.size}`)
  assert.ok(cities.size >= 300, `市级数量异常：${cities.size}`)
  assert.ok(areaRows.length >= 2800, `区县数量异常：${areaRows.length}`)

  for (const [code, , parent] of cityRows) {
    assert.ok(provinces.has(code.slice(0, 2)), `市 ${code} 的省不存在`)
    assert.ok(parent === undefined || cities.has(code), `市 ${code} 自引用异常`)
  }
  for (const [code, name, parent] of areaRows) {
    assert.ok(cities.has(parent), `区县 ${name}(${code}) 的所属市 ${parent} 不存在`)
  }
})

test('与省同名的补位市级节点不作为 city 输出', () => {
  // 4690/4190 这类节点只是为省直辖县级区划补位，名字沿用省名
  const r = AddressParse('河南省济源市xx路1号')
  assert.equal(r.province, '河南省')
  assert.equal(r.city, '')
  assert.equal(r.area, '济源市')
  assert.equal(r.areaCode, '419001000000')
})

test('省名与省内自治州同名时不串位', () => {
  // 青海省有「海南藏族自治州」，不能让 4690 海南省 抢走省级匹配后阻塞三亚市
  const r = AddressParse('海南省三亚市吉阳区xx路2号')
  assert.equal(r.province, '海南省')
  assert.equal(r.city, '三亚市')
  assert.equal(r.cityCode, '460200000000')
  assert.equal(r.area, '吉阳区')
  assert.equal(r.detail, 'xx路2号')
})

test('自治州「X州」简称可识别，不残留「州」字', () => {
  const dl = AddressParse('云南省大理州大理市xx路5号')
  assert.equal(dl.province, '云南省')
  assert.equal(dl.city, '大理白族自治州')
  assert.equal(dl.area, '大理市')
  assert.ok(!dl.detail.includes('州'), `detail 不应残留「州」，实际：${dl.detail}`)

  const ls = AddressParse('四川省凉山州西昌市xx路6号')
  assert.equal(ls.province, '四川省')
  assert.equal(ls.city, '凉山彝族自治州')
  assert.equal(ls.area, '西昌市')

  const qh = AddressParse('青海海南州共和县xx路1号')
  assert.equal(qh.province, '青海省')
  assert.equal(qh.city, '海南藏族自治州')
  assert.equal(qh.area, '共和县')
})

test('只写直辖市名时 city 沿用同名结果', () => {
  const r = AddressParse('北京市')
  assert.equal(r.province, '北京市')
  assert.equal(r.city, '北京市')
  assert.equal(r.cityCode, '110100000000')
})
