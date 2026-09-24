#!/usr/bin/env node
/**
 * 更新国家地理信息（行政区划）数据。
 *
 * 数据源：民政部行政区划代码 https://dmfw.mca.gov.cn/interface.html
 *   GET /9095/xzqh/getList?maxLevel=3            -> 省 / 市 / 区县
 *   GET /9095/xzqh/getList?code=<区县码>&maxLevel=2 -> 该区县的街道 / 镇 / 乡
 *
 * 用法：
 *   npm run update:area                 仅更新省市区三级
 *   npm run update:street               同时更新街道四级（约 2800 次请求）
 *   npx zh-address-parse-update --with-street --out ./src/data
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const HOST = 'https://dmfw.mca.gov.cn'
const LIST_PATH = '/9095/xzqh/getList'
const REFERER = 'https://dmfw.mca.gov.cn/interface.html'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

const argv = process.argv.slice(2)
const hasFlag = (...names) => names.some((n) => argv.includes(n))
const getOpt = (name, fallback) => {
  const i = argv.indexOf(name)
  return i > -1 && argv[i + 1] ? argv[i + 1] : fallback
}

if (hasFlag('--help', '-h')) {
  console.log(`从民政部接口拉取行政区划，生成 src/data/area.ts（可选 street.ts）

用法：zh-address-parse-update [选项]

  --with-street, --street  同时拉取街道/镇/乡四级数据（约 2850 次请求，10 分钟左右）
  --out <dir>              输出目录，默认包内 src/data
  --concurrency <n>        并发数，默认 1（带 --with-street 时为 3）
  --throttle <ms>          每次请求的最小间隔，默认 250
  --retry <n>              失败重试次数，默认 4
  --timeout <ms>           单次请求超时，默认 30000
  --help, -h               显示本帮助`)
  process.exit(0)
}

const WITH_STREET = hasFlag('--with-street', '--street')
const DEFAULT_OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data')
const OUT_DIR = path.resolve(getOpt('--out', DEFAULT_OUT))
const CONCURRENCY = Number(getOpt('--concurrency', WITH_STREET ? '3' : '1'))
const RETRY = Number(getOpt('--retry', '4'))
const TIMEOUT = Number(getOpt('--timeout', '30000'))
const THROTTLE = Number(getOpt('--throttle', '250'))

// 各级行政区划码的有效位数：省 2、市 4、区县 6、街道 9
const LEVEL_WIDTH = { 1: 2, 2: 4, 3: 6, 4: 9 }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getJson(params, attempt = 1) {
  const url = new URL(HOST + LIST_PATH)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Referer: REFERER, Accept: 'application/json, text/plain, */*' },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json = await res.json()
    // 限流等异常同样返回 HTTP 200，只有 body 里能看出来：
    // {"data":null,"message":"接口调用过于频繁","status":2}
    if (!json || json.data == null || (json.status !== undefined && json.status !== 200)) {
      throw new Error(json?.message || '响应缺少 data 字段')
    }
    return json
  } catch (err) {
    if (attempt < RETRY) {
      await sleep(1000 * 2 ** attempt)
      return getJson(params, attempt + 1)
    }
    throw new Error(`${url.href} 获取失败：${err.message}`)
  } finally {
    clearTimeout(timer)
  }
}

/** 12 位区划码截取为该层级的有效前缀 */
const trimCode = (code, level) => String(code).slice(0, LEVEL_WIDTH[level] ?? 6)

/** 把名称里可能出现的分隔符去掉，避免破坏紧凑格式 */
const safeName = (name) => String(name ?? '').replace(/[\s\n]+/g, '')

/** 接口名称里的注释性后缀，如「岭上乡（2021年撤销）」 */
const ANNOTATION = /[（(【[〈<][^）)】\]〉>]*[）)】\]〉>]/g
/** 已撤销 / 已变更的区划不应参与地址匹配 */
const ABOLISHED = /撤销|废止|更名|已合并/

/**
 * 清洗区划名称。返回 null 表示该条目应当丢弃（已撤销等）。
 */
function normalizedName(rawName) {
  const raw = safeName(rawName)
  const annotation = raw.match(ANNOTATION)
  if (annotation && ABOLISHED.test(annotation.join(''))) return null
  return raw.replace(ANNOTATION, '')
}

async function runPool(items, limit, worker, onProgress) {
  const results = new Array(items.length)
  let cursor = 0
  let done = 0
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (cursor < items.length) {
      const i = cursor++
      results[i] = await worker(items[i], i)
      if (onProgress) onProgress(++done, items.length, items[i])
    }
  })
  await Promise.all(runners)
  return results
}

function collect(root) {
  const provinces = []
  const cities = []
  const counties = []
  const cityCodes = new Set()

  const addCity = (code, name) => {
    if (cityCodes.has(code)) return
    cityCodes.add(code)
    cities.push([code, name])
  }

  for (const pv of root.children ?? []) {
    const pvName = normalizedName(pv.name)
    if (!pvName) continue
    const pvCode = trimCode(pv.code, 1)
    provinces.push([pvCode, pvName])

    for (const child of pv.children ?? []) {
      if (child.level === 2) {
        const cityName = normalizedName(child.name)
        if (!cityName) continue
        const cityCode = trimCode(child.code, 2)
        addCity(cityCode, cityName)
        const kids3 = (child.children ?? []).filter((c3) => c3.level === 3)
        if (kids3.length === 0) {
          // 直筒子市（东莞 / 中山 / 儋州 / 嘉峪关）没有区县级子节点，街道直接挂在市下。
          // 统计口径的区县级码就是「市码 + 00」，据此合成区县节点，街道才有父级可挂，
          // 解析时再把这个层级还原成三级之一（见 src/core/parse.ts）。
          counties.push([`${cityCode}00`, cityName, cityCode])
        }
        for (const c3 of kids3) {
          const countyName = normalizedName(c3.name)
          if (!countyName) continue
          counties.push([trimCode(c3.code, 3), countyName, cityCode])
        }
      } else if (child.level === 3) {
        // 直辖市，以及省直辖县级市（济源市 / 仙桃市 / 石河子市 …）没有地级市层级。
        // 用区县码前 4 位合成市码：90 段是省直辖保留段，不会与真实地级市码冲突。
        const countyName = normalizedName(child.name)
        if (!countyName) continue
        const countyCode = trimCode(child.code, 3)
        const cityCode = countyCode.slice(0, 4)
        addCity(cityCode, pvName)
        counties.push([countyCode, countyName, cityCode])
      }
    }
  }
  return { provinces, cities, counties }
}

const toLines = (rows) => rows.map((r) => r.join(' ')).join('\n')

function tsFile(varName, fields, banner) {
  const body = Object.entries(fields)
    .map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`)
    .join('\n')
  return `// ${banner}
// 本文件由 scripts/update-gov-data.mjs 自动生成，请勿手动修改。
/* eslint-disable */
export const ${varName} = {
${body}
}

export default ${varName}
`
}

async function main() {
  console.log(`→ 拉取省市区三级数据 …`)
  const t0 = Date.now()
  const root = (await getJson({ maxLevel: 3 })).data
  const { provinces, cities, counties } = collect(root)
  const version = new Date().toISOString().slice(0, 10)

  console.log(
    `  省 ${provinces.length} / 市 ${cities.length} / 区县 ${counties.length}（${Date.now() - t0}ms）`,
  )

  await mkdir(OUT_DIR, { recursive: true })

  const areaPath = path.join(OUT_DIR, 'area.ts')
  await writeFile(
    areaPath,
    tsFile(
      'areaData',
      { v: version, p: toLines(provinces), c: toLines(cities), a: toLines(counties) },
      `民政部行政区划数据（省/市/区县），数据日期 ${version}`,
    ),
    'utf8',
  )
  console.log(`✓ 写入 ${areaPath}`)

  if (!WITH_STREET) {
    console.log('  未指定 --with-street，跳过街道四级数据。')
    return
  }

  console.log(`→ 拉取 ${counties.length} 个区县的街道数据（并发 ${CONCURRENCY}）…`)
  const t1 = Date.now()
  const streets = []
  const failed = []
  let dropped = 0

  await runPool(
    counties,
    CONCURRENCY,
    async ([countyCode]) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const json = await getJson({ code: countyCode.padEnd(12, '0'), maxLevel: 2 })
          const kids = json.data?.children ?? []
          for (const s of kids) {
            if (s.level !== 4) continue
            const name = normalizedName(s.name)
            if (!name) {
              dropped++
              continue
            }
            streets.push([trimCode(s.code, 4), name, countyCode])
          }
          if (THROTTLE) await sleep(THROTTLE)
          return true
        } catch {
          await sleep(600)
        }
      }
      failed.push(countyCode)
      return false
    },
    (done, total) => {
      if (done % 200 === 0 || done === total) {
        console.log(`  ${done}/${total} 已收集街道 ${streets.length}`)
      }
    },
  )

  streets.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  console.log(
    `  街道 ${streets.length} 条（已剔除撤销/废止 ${dropped} 条），耗时 ${((Date.now() - t1) / 1000).toFixed(1)}s`,
  )
  if (failed.length) console.warn(`  ! ${failed.length} 个区县获取失败：${failed.slice(0, 20).join(', ')}`)

  const streetPath = path.join(OUT_DIR, 'street.ts')
  await writeFile(
    streetPath,
    tsFile(
      'streetData',
      { v: version, s: toLines(streets) },
      `民政部行政区划数据（街道/镇/乡），数据日期 ${version}`,
    ),
    'utf8',
  )
  console.log(`✓ 写入 ${streetPath}`)
}

main().catch((err) => {
  console.error('× 更新失败：', err.message)
  process.exit(1)
})
