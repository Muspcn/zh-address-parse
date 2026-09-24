import type { AreaData, Region, RegionLevel, StreetData } from '../types'

/** 行政区划名称后缀，按长度倒序用于剥离简称 */
const SUFFIXES = [
  '特别行政区',
  '维吾尔自治区',
  '壮族自治区',
  '回族自治区',
  '自治区',
  '自治州',
  '自治县',
  '自治旗',
  '地区',
  '林区',
  '新区',
  '矿区',
  '街道',
  '办事处',
  '省',
  '市',
  '区',
  '县',
  '盟',
  '旗',
  '镇',
  '乡',
].sort((a, b) => b.length - a.length)

export interface RegionIndex {
  version: string
  provinces: Region[]
  byCode: Map<string, Region>
  /** 名称 / 简称 -> 候选区划，按 code 升序，保证结果稳定 */
  alias: Map<string, Region[]>
  maxAliasLen: number
  hasStreet: boolean
}

/** 紧凑数据里存的是有效位前缀，补零还原成官方 12 位码 */
const fullCode = (short: string): string => short.padEnd(12, '0')

function stripSuffix(name: string): string {
  for (const suffix of SUFFIXES) {
    if (name.length > suffix.length && name.endsWith(suffix)) return name.slice(0, -suffix.length)
  }
  return name
}

/**
 * 生成一个区划的所有可匹配写法：全称、去后缀简称、民族自治地方的族名前缀，
 * 省市两级额外补充 2~3 字前缀（「内蒙古」「石家庄」「黑龙江」这类常见省略写法）。
 */
function aliasesOf(region: Region): string[] {
  const { name, level } = region
  const out = new Set<string>()
  out.add(name)

  const stripped = stripSuffix(name)
  if (stripped !== name) out.add(stripped)

  // 民族自治地方取「族」之前的通名作简称，自治州再补一个「X州」写法：
  // 大理白族自治州 -> 大理 / 大理州，凉山彝族自治州 -> 凉山 / 凉山州
  const ethnic = name.indexOf('族')
  if (ethnic >= 2) {
    const stem = name.slice(0, ethnic)
    out.add(stem)
    if (name.endsWith('自治州')) {
      // 「X州」是自治州最常见的省略写法，两种取法各有覆盖：
      // 大理白族自治州 -> 大理州，西双版纳傣族自治州 -> 西双版纳州，黔西南布依族苗族自治州 -> 黔西南州
      if (stem.length <= 4) out.add(`${stem}州`)
      out.add(`${name.slice(0, 2)}州`)
    }
  } else {
    const autonomous = name.indexOf('自治')
    if (autonomous >= 2) out.add(name.slice(0, autonomous))
  }

  if (level <= 2) {
    if (name.length >= 3) out.add(name.slice(0, 2))
    if (name.length >= 4) out.add(name.slice(0, 3))
  }

  return [...out].filter((item) => item.length >= 2)
}

export function buildIndex(area: AreaData, street?: StreetData): RegionIndex {
  const byCode = new Map<string, Region>()
  const provinces: Region[] = []

  const add = (short: string, name: string, level: RegionLevel, parent: Region | null): Region => {
    const code = fullCode(short)
    const node: Region = { code, name, level, parent, children: [] }
    byCode.set(code, node)
    if (parent) parent.children.push(node)
    return node
  }

  const splitLine = (line: string): string[] | null => {
    const first = line.indexOf(' ')
    if (first < 1) return null
    const second = line.indexOf(' ', first + 1)
    return second < 0
      ? [line.slice(0, first), line.slice(first + 1)]
      : [line.slice(0, first), line.slice(first + 1, second), line.slice(second + 1)]
  }

  for (const line of area.p.split('\n')) {
    const row = line && splitLine(line)
    if (!row) continue
    provinces.push(add(row[0], row[1], 1, null))
  }

  for (const line of area.c.split('\n')) {
    const row = line && splitLine(line)
    if (!row) continue
    add(row[0], row[1], 2, byCode.get(fullCode(row[0].slice(0, 2))) ?? null)
  }

  for (const line of area.a.split('\n')) {
    const row = line && splitLine(line)
    if (!row) continue
    // 第三列是所属市码；缺失时退回按省码挂接，兼容用户自定义数据
    const parent = byCode.get(fullCode(row[2] ?? row[0].slice(0, 4))) ?? null
    add(row[0], row[1], 3, parent)
  }

  let hasStreet = false
  if (street && street.s) {
    hasStreet = true
    for (const line of street.s.split('\n')) {
      const row = line && splitLine(line)
      if (!row) continue
      const parent = byCode.get(fullCode(row[2] ?? row[0].slice(0, 6))) ?? null
      add(row[0], row[1], 4, parent)
    }
  }

  const alias = new Map<string, Region[]>()
  let maxAliasLen = 0
  for (const node of byCode.values()) {
    for (const key of aliasesOf(node)) {
      const bucket = alias.get(key)
      if (bucket) bucket.push(node)
      else alias.set(key, [node])
      if (key.length > maxAliasLen) maxAliasLen = key.length
    }
  }
  for (const bucket of alias.values()) {
    if (bucket.length > 1) bucket.sort((x, y) => (x.code < y.code ? -1 : x.code > y.code ? 1 : 0))
  }

  return {
    version: area.v,
    provinces,
    byCode,
    alias,
    maxAliasLen,
    hasStreet,
  }
}

/** a 是否为 b 的祖先（或 b 自身） */
export function isAncestorOrSelf(a: Region, b: Region): boolean {
  let node: Region | null = b
  while (node) {
    if (node === a) return true
    node = node.parent
  }
  return false
}

/**
 * 候选区划与已解析链路是否相容：已确定的每一级都必须是候选的祖先、后代或自身。
 * 这是替代旧版「全表线性扫描 + JSON 字符串正则」的核心，匹配复杂度与数据量无关。
 */
export function isConsistent(candidate: Region, state: (Region | null)[]): boolean {
  for (const resolved of state) {
    if (!resolved || resolved === candidate) continue
    if (!isAncestorOrSelf(candidate, resolved) && !isAncestorOrSelf(resolved, candidate)) return false
  }
  return true
}
