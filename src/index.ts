import { emptyResult } from './core/extract'
import { parseWithIndex } from './core/parse'
import { buildIndex, type RegionIndex } from './core/region'
import type {
  AreaData,
  ExtraGovData,
  GovData,
  ParseOptions,
  ParseResult,
  StreetData,
} from './types'

const LEVEL_WIDTH: Record<number, number> = { 1: 2, 2: 4, 3: 6, 4: 9 }

let defaultArea: AreaData | null = null
let defaultStreet: StreetData | null = null
let defaultIndex: RegionIndex | null = null

const indexCache = new WeakMap<AreaData, { street: StreetData | null; index: RegionIndex }>()
const mergedCache = new WeakMap<ExtraGovData, { area: AreaData; street: StreetData | null }>()

function indexFor(area: AreaData, street: StreetData | null): RegionIndex {
  const hit = indexCache.get(area)
  if (hit && hit.street === street) return hit.index
  const index = buildIndex(area, street ?? undefined)
  indexCache.set(area, { street, index })
  return index
}

function extraLines(list: GovData[] | undefined, level: 1 | 2 | 3 | 4): string {
  if (!list || !list.length) return ''
  const width = LEVEL_WIDTH[level]
  const parentWidth = LEVEL_WIDTH[level - 1] ?? 0
  const digits = (value: unknown): string => String(value ?? '').replace(/\D/g, '')

  return list
    .filter((item) => item && item.code && item.name)
    .map((item) => {
      const short = digits(item.code).slice(0, width)
      if (level === 1) return `${short} ${item.name}`
      const explicit = level === 2 ? item.provinceCode : item.cityCode
      const parent = (explicit ? digits(explicit) : short).slice(0, parentWidth) || short.slice(0, parentWidth)
      return `${short} ${item.name} ${parent}`
    })
    .join('\n')
}

function joinLines(base: string, extra: string): string {
  if (!extra) return base
  return base ? `${base}\n${extra}` : extra
}

function mergeExtra(area: AreaData, street: StreetData | null, extra: ExtraGovData) {
  const mergedArea: AreaData = {
    v: area.v,
    p: joinLines(area.p, extraLines(extra.province, 1)),
    c: joinLines(area.c, extraLines(extra.city, 2)),
    a: joinLines(area.a, extraLines(extra.area, 3)),
  }
  const extraStreet = extraLines(extra.street, 4)
  const mergedStreet: StreetData | null =
    extraStreet || street
      ? { v: street?.v ?? area.v, s: joinLines(street?.s ?? '', extraStreet) }
      : null
  return { area: mergedArea, street: mergedStreet }
}

function resolveIndex(options: ParseOptions): RegionIndex {
  const area = options.area ?? defaultArea
  if (!area) {
    throw new Error(
      '[@qisen/zh-address-parse] 未注册行政区划数据。请先引入独立数据文件：\n' +
        "  import AddressParse from '@qisen/zh-address-parse'\n" +
        "  import areaData from '@qisen/zh-address-parse/area'\n" +
        '  AddressParse.use(areaData)',
    )
  }

  let street = options.street ?? defaultStreet

  if (options.extraGovData) {
    const extra = options.extraGovData
    if (extra.province || extra.city || extra.area || extra.street) {
      let merged = mergedCache.get(extra)
      if (!merged || merged.area.v !== area.v) {
        merged = mergeExtra(area, street, extra)
        mergedCache.set(extra, merged)
      }
      // 按 extra 对象身份缓存索引：不会像旧版那样把自定义数据永久累加进全局数组
      return indexFor(merged.area, merged.street)
    }
  }

  if (options.area) return indexFor(area, street)
  return defaultIndex ?? indexFor(area, street)
}

/** 注册默认的省市区（及可选街道）数据 */
export function use(area: AreaData, street?: StreetData): void {
  defaultArea = area
  defaultStreet = street ?? null
  defaultIndex = buildIndex(area, defaultStreet ?? undefined)
}

/** 创建一个持有独立数据的解析函数，互不干扰，也不依赖全局注册 */
export function createParser(
  area: AreaData,
  street?: StreetData,
): (address: string, options?: ParseOptions) => ParseResult {
  const index = buildIndex(area, street)
  return (address: string, options: ParseOptions = {}) =>
    address ? parseWithIndex(String(address), index, options) : emptyResult()
}

/** 当前已注册数据的版本（数据日期） */
export function dataVersion(): string {
  return defaultArea?.v ?? ''
}

function AddressParse(address: string, options?: ParseOptions | 0 | 1): ParseResult {
  const opts: ParseOptions = typeof options === 'number' ? { type: options } : (options ?? {})
  if (!address) return emptyResult()
  return parseWithIndex(String(address), resolveIndex(opts), opts)
}

AddressParse.use = use
AddressParse.createParser = createParser
AddressParse.dataVersion = dataVersion

export { buildIndex, emptyResult }
export type { AreaData, ExtraGovData, GovData, ParseOptions, ParseResult, Region, StreetData } from './types'
export type { RegionIndex } from './core/region'
export default AddressParse
