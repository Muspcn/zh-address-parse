/**
 * Node 端演示：四级（省 / 市 / 区县 / 街道）解析。
 * 运行前先执行 npm run build。
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
if (!existsSync(path.join(dist, 'index.js'))) {
  console.error('未找到构建产物，请先执行：npm run build')
  process.exit(1)
}

const AddressParse = (await import('../dist/index.js')).default
const areaData = (await import('../dist/data/area.js')).default
const streetData = (await import('../dist/data/street.js')).default

AddressParse.use(areaData, streetData)

const SAMPLES = [
  '广东省东莞市东莞市凤岗镇-嘉辉豪庭-嘉怡苑7D',
]

const displayWidth = (text) =>
  [...String(text)].reduce((sum, ch) => sum + (/[^\x00-\xff]/.test(ch) ? 2 : 1), 0)

const pad = (text, width) => String(text) + ' '.repeat(Math.max(0, width - displayWidth(text)))

const COLUMNS = [
  ['省', 'province', 18],
  ['市', 'city', 18],
  ['区/县', 'area', 12],
  ['街道/镇/乡', 'street', 14],
  ['姓名', 'name', 12],
  ['电话', 'phone', 13],
  ['详细地址', 'detail', 24],
]

console.log(`数据版本：${AddressParse.dataVersion()}（含街道四级数据）\n`)
console.log(COLUMNS.map(([title, , width]) => pad(title, width)).join('') + '邮编')
console.log('-'.repeat(COLUMNS.reduce((sum, [, , width]) => sum + width, 0) + 8))

for (const text of SAMPLES) {
  const r = AddressParse(text)
  const cells = COLUMNS.map(([, key, width]) => pad(r[key] || '—', width)).join('')
  console.log(cells + (r.postalCode || '—'))
  console.log(`  原文：${text}`)
  console.log(
    `  区划码：${r.provinceCode || '—'} / ${r.cityCode || '—'} / ${r.areaCode || '—'} / ${r.streetCode || '—'}\n`,
  )
}

console.log('按需解析：createParser 持有独立数据，不依赖全局注册')
const threeLevel = AddressParse.createParser(areaData)
const r = threeLevel('广东省广州市天河区员村街道黄埔大道中1号')
console.log(`  三级 => ${r.province}/${r.city}/${r.area}，detail：${r.detail}`)

console.log('\nextraGovData：追加接口尚未收录的自定义区划，仅对本次解析生效')
const custom = AddressParse('广东省深圳市虚拟区科技园路1号 张三 13800138000', {
  extraGovData: { area: [{ code: '999999', name: '虚拟区', cityCode: '4403' }] },
})
console.log(`  ${custom.province}/${custom.city}/${custom.area}（${custom.areaCode}），detail：${custom.detail}`)
console.log(`  下一次调用不受影响：${AddressParse('广东省深圳市虚拟区科技园路1号').area || '（未识别，留在 detail）'}`)
