import type { ParseResult } from '../types'
import {
  COMPOUND_SURNAMES,
  HONORIFICS,
  NAME_BOUNDARY,
  PLACE_TAIL_CHARS,
  PLACE_WORDS,
  SURNAMES,
} from './names'

/** 表单里常见的字段标签，先剔除再解析。长词优先，避免「地址」先于「收货地址」被切走 */
const LABEL_WORDS = [
  '联系人手机号码',
  '省直辖县级行政区划',
  '自治区直辖县级行政区划',
  '收货人手机号码',
  '收货详细地址',
  '收件人姓名',
  '收货人姓名',
  '联系人手机号',
  '收货人电话',
  '所在地区',
  '收货地址',
  '收件地址',
  '详细地址',
  '邮政编码',
  '手机号码',
  '联系电话',
  '电话号码',
  '联系人',
  '收货人',
  '收件人',
  '行政区划',
  '手机号',
  '姓名',
  '邮编',
  '电话',
  '地址',
  '中国',
].sort((a, b) => b.length - a.length)

const MUNICIPALITIES = ['北京', '上海', '天津', '重庆']

const PUNCTUATION =
  /[`~!@#$%^&*()_+\-={}|[\]\\:'";,.<>/?\\！@#￥%……&*（）——|{}【】‘’“”；：。，、？《》【】]+/g

export function emptyResult(): ParseResult {
  return {
    province: '',
    city: '',
    area: '',
    street: '',
    detail: '',
    name: '',
    phone: '',
    postalCode: '',
    provinceCode: '',
    cityCode: '',
    areaCode: '',
    streetCode: '',
  }
}

/** 全角转半角、去标签、去标点、直辖市重复名归一 */
export function cleanAddress(input: string, textFilter: string[] = []): string {
  let text = String(input)
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')

  // 用 split/join 而非 new RegExp(word)：用户传入的关键词无需转义，也不会有正则注入
  for (const word of LABEL_WORDS) text = text.split(word).join(' ')
  for (const word of textFilter) if (word) text = text.split(word).join(' ')

  text = text.replace(PUNCTUATION, ' ')

  for (const name of MUNICIPALITIES) {
    text = text.split(`${name}市${name}市`).join(`${name}市`)
    text = text.split(`${name}市${name}`).join(`${name}市`)
    text = text.split(`${name}${name}市`).join(`${name}市`)
    text = text.split(`${name}${name}`).join(name)
  }

  return text.replace(/\s{2,}/g, ' ').trim()
}

export function extractPhone(text: string): { text: string; phone: string } {
  let work = text
  let phone = ''

  // 允许号码内部带空格或连字符（"138 0013 8000"、"138-0013-8000"），
  // 但不能整体合并数字，否则会把后面的邮编/门牌粘进号码里。
  const mobile = /(^|[^\d])(?:86[- ]?)?(1[3-9]\d[- ]?\d{4}[- ]?\d{4})(?!\d)/.exec(work)
  if (mobile) {
    phone = mobile[2].replace(/\D/g, '')
    work = work.slice(0, mobile.index) + mobile[1] + ' ' + work.slice(mobile.index + mobile[0].length)
  } else {
    const landline = /(^|[^\d])(0\d{2,3}[- ]?\d{7,8})(?!\d)/.exec(work)
    if (landline) {
      phone = landline[2].replace(/\D/g, '')
      work =
        work.slice(0, landline.index) +
        landline[1] +
        ' ' +
        work.slice(landline.index + landline[0].length)
    }
  }
  return { text: work.replace(/\s{2,}/g, ' ').trim(), phone }
}

export function extractPostalCode(text: string): { text: string; postalCode: string } {
  const matched = /(^|[^0-9A-Za-z])([1-8]\d{5})(?![0-9A-Za-z])/.exec(text)
  if (!matched) return { text, postalCode: '' }
  // 「1号楼 100086」这类门牌不该被当成邮编
  const before = matched[1]
  if (before && /[号楼室层栋幢座]/.test(before)) return { text, postalCode: '' }

  const postalCode = matched[2]
  const rest = text.slice(0, matched.index) + before + ' ' + text.slice(matched.index + matched[0].length)
  return { text: rest.replace(/\s{2,}/g, ' ').trim(), postalCode }
}

function looksLikeName(segment: string, nameMaxLength: number): boolean {
  if (!segment) return false

  if (HONORIFICS.some((honorific) => segment.includes(honorific))) {
    return segment.length <= nameMaxLength + 4
  }
  // 少数民族姓名的间隔号
  if (segment.includes('·')) {
    return segment.length <= 15 && /^[\u4e00-\u9fa5]+(?:·[\u4e00-\u9fa5]+)+$/.test(segment)
  }
  if (segment.length < 2 || segment.length > nameMaxLength) return false
  if (!/^[\u4e00-\u9fa5]+$/.test(segment)) return false
  if (PLACE_WORDS.some((word) => segment.includes(word))) return false
  if (PLACE_TAIL_CHARS.includes(segment.charAt(segment.length - 1))) return false

  return (
    SURNAMES.includes(segment.charAt(0)) || COMPOUND_SURNAMES.includes(segment.slice(0, 2))
  )
}

/**
 * 从详细地址中识别收件人姓名。
 * 先按分隔符切片整体判断，再处理与地址粘连的情况（「科技园路1号张三」）。
 */
export function extractName(detail: string, nameMaxLength: number): { name: string; detail: string } {
  if (!detail) return { name: '', detail }
  const segments = detail.split(/[\s,，、;；|]+/).filter(Boolean)

  for (const segment of segments) {
    if (looksLikeName(segment, nameMaxLength)) {
      return { name: segment, detail: detail.replace(segment, ' ').replace(/\s{2,}/g, ' ').trim() }
    }
  }

  for (const segment of segments) {
    const max = Math.min(nameMaxLength, segment.length - 1)
    for (let len = max; len >= 2; len--) {
      const tail = segment.slice(-len)
      const head = segment.slice(0, -len)
      if (NAME_BOUNDARY.test(head) && looksLikeName(tail, nameMaxLength)) {
        return {
          name: tail,
          detail: detail.replace(tail, ' ').replace(/\s{2,}/g, ' ').trim(),
        }
      }
    }
  }

  return { name: '', detail }
}
