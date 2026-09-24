import type { AreaData, ParseOptions, ParseResult, Region, StreetData } from '../types'
import { cleanAddress, emptyResult, extractName, extractPhone, extractPostalCode } from './extract'
import { ABBREV_REJECT_TAIL } from './names'
import { buildIndex, isConsistent, type RegionIndex } from './region'

/** 单个位置的最长扫描长度，避免超长地名带来的无谓回溯 */
const MAX_SCAN_LEN = 16
const CJK_START = 0x4e00
const CJK_END = 0x9fa5

const isCjk = (code: number): boolean => code >= CJK_START && code <= CJK_END

/** 直辖市省市同名，只写到省级时市级直接沿用 */
const MUNICIPALITY = /^(?:北京|天津|上海|重庆)市$/

/**
 * 直筒子市（东莞 / 中山 / 儋州 / 嘉峪关）没有真实区县级区划，数据里按统计口径
 * 合成「市码 + 00」的同名区县节点；真实区县级区划的县段不会为 00。
 */
const isBareCounty = (region: Region | null): boolean =>
  !!region && region.level === 3 && region.code.slice(4, 6) === '00'

/** 简称后面紧跟这些字词时，它其实是更长地名的一部分，不应作为区划命中 */
function isPartOfLongerName(text: string, end: number): boolean {
  if (end >= text.length) return false
  return ABBREV_REJECT_TAIL.includes(text.charAt(end))
}

interface Match {
  region: Region
  len: number
}

/**
 * 逐级定位省 / 市 / 区县 / 街道。
 *
 * 与旧实现的差别：旧版把区划数组 JSON.stringify 后拿正则去扫，复杂度与数据量线性相关且依赖字段顺序；
 * 这里在建模阶段就把「名称/简称 -> 候选区划」建成哈希索引，匹配时用已确定的上级链路约束候选，
 * 复杂度只与地址长度相关。
 */
export function resolveRegions(
  text: string,
  index: RegionIndex,
  parseStreet: boolean,
): { state: (Region | null)[]; consumed: Uint8Array } {
  const state: (Region | null)[] = [null, null, null, null]
  const consumed = new Uint8Array(text.length)
  const maxLevel = parseStreet && index.hasStreet ? 4 : 3
  const scanLen = Math.min(index.maxAliasLen, MAX_SCAN_LEN)

  let pos = 0
  while (pos < text.length) {
    if (!isCjk(text.charCodeAt(pos))) {
      pos++
      continue
    }

    let best: Match | null = null
    let bestScore = -1
    let bestStreet: Match | null = null
    let bestStreetScore = -1
    let streetHits = 0
    const limit = Math.min(scanLen, text.length - pos)

    for (let len = limit; len >= 2; len--) {
      const bucket = index.alias.get(text.substr(pos, len))
      if (!bucket) continue
      for (const region of bucket) {
        if (region.level > maxLevel) continue
        if (!isConsistent(region, state)) continue
        const abbrev = len < region.name.length
        if (abbrev && isPartOfLongerName(text, pos + len)) continue
        // 长匹配优先；同长时层级越浅越可信（地址自粗到细书写，同名的深层节点
        // 多是省直辖县级区划补位出来的市级节点）；再同则全称优于简称
        const score = len * 100 - region.level * 10 + (abbrev ? 0 : 5)
        if (region.level === 4) {
          // 街道/镇/乡与路名、姓氏、地名用字高度重名，只认全称；区县尚未确定时
          // 还要求该写法经已解析上级链路过滤后只剩唯一候选，否则「新疆街道」
          // 「司马镇」会凭空反推出整条省市链
          if (abbrev) continue
          streetHits++
          if (score > bestStreetScore) {
            bestStreetScore = score
            bestStreet = { region, len }
          }
          continue
        }
        if (score > bestScore) {
          bestScore = score
          best = { region, len }
        }
      }
    }

    // 区县已确定时街道可与省市区候选正常比分；未确定时，要求经上级链路过滤后只剩
    // 唯一街道候选，且同一位置没有更浅的层级可匹配，才用街道名反推上级
    if (bestStreet && (state[2] ? bestStreetScore > bestScore : streetHits === 1 && !best)) {
      best = bestStreet
    }

    if (best) {
      for (let i = 0; i < best.len; i++) consumed[pos + i] = 1
      for (let node: Region | null = best.region; node; node = node.parent) {
        if (!state[node.level - 1]) state[node.level - 1] = node
      }
      pos += best.len
    } else {
      pos++
    }
  }

  return { state, consumed }
}

export function parseWithIndex(
  address: string,
  index: RegionIndex,
  options: ParseOptions = {},
): ParseResult {
  const result = emptyResult()
  if (!address) return result

  const { textFilter = [], nameMaxLength = 4 } = options
  const parseStreet = options.parseStreet ?? index.hasStreet

  let text = cleanAddress(address, textFilter)

  const phone = extractPhone(text)
  text = phone.text
  result.phone = phone.phone

  const postal = extractPostalCode(text)
  text = postal.text
  result.postalCode = postal.postalCode

  const { state, consumed } = resolveRegions(text, index, parseStreet)

  let rest = ''
  for (let i = 0; i < text.length; i++) {
    if (!consumed[i]) rest += text.charAt(i)
  }
  rest = rest.replace(/\s{2,}/g, ' ').trim()

  const province = state[0]

  // 与省同名的市级节点是数据构建时为省直辖县级区划补位出来的（如「4690 海南省」下挂五指山市），
  // 不是真实城市，不作为市级输出。直辖市省市本就同名，属例外：缺市级时反而要用它补上。
  const municipality = !!province && MUNICIPALITY.test(province.name)
  let city = state[1]
  if (province && city && city.name === province.name && !municipality) city = null
  if (province && !city && municipality) {
    city = province.children.find((child) => child.name === province.name) ?? null
  }

  // 直筒子市没有真实区县：命中街道/镇时把街道提到区县槽，保证省市县三级完整；
  // 地址没写到街道时，用合成的同名区县兜底，三级同样不缺。
  let area = state[2]
  let street = state[3]
  if (isBareCounty(area)) {
    if (street) {
      area = street
      street = null
    }
  } else if (!area && city) {
    const only = city.children.length === 1 ? city.children[0] : null
    if (isBareCounty(only)) area = only
  }

  result.province = province?.name ?? ''
  result.city = city?.name ?? ''
  result.area = area?.name ?? ''
  result.street = street?.name ?? ''
  result.provinceCode = province?.code ?? ''
  result.cityCode = city?.code ?? ''
  result.areaCode = area?.code ?? ''
  result.streetCode = street?.code ?? ''

  const named = extractName(rest, nameMaxLength)
  result.name = named.name
  result.detail = named.detail

  return result
}

export { buildIndex }
export type { AreaData, StreetData }
