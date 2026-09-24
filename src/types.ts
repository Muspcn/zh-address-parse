export type RegionLevel = 1 | 2 | 3 | 4

/** 一个行政区划节点（省 / 市 / 区县 / 街道） */
export interface Region {
  /** 完整 12 位行政区划码，如 "440305000000" */
  code: string
  /** 官方名称，如 "南山区" */
  name: string
  level: RegionLevel
  parent: Region | null
  children: Region[]
}

/** 省市区三级数据（由 `npm run update:area` 生成） */
export interface AreaData {
  /** 数据日期 */
  v: string
  /** 省：`<2位码> <名称>`，换行分隔 */
  p: string
  /** 市：`<4位码> <名称>`，换行分隔 */
  c: string
  /** 区县：`<6位码> <名称> <所属市4位码>`，换行分隔 */
  a: string
}

/** 街道四级数据（由 `npm run update:street` 生成，可选） */
export interface StreetData {
  v: string
  /** 街道：`<9位码> <名称> <所属区县6位码>`，换行分隔 */
  s: string
}

/** 兼容旧版的自定义区划条目 */
export interface GovData {
  code: string
  name: string
  provinceCode?: string
  cityCode?: string
}

export interface ExtraGovData {
  province?: GovData[]
  city?: GovData[]
  area?: GovData[]
  street?: GovData[]
}

export interface ParseResult {
  province: string
  city: string
  area: string
  /** 街道 / 镇 / 乡，仅在引入街道数据时可能有值 */
  street: string
  detail: string
  name: string
  phone: string
  postalCode: string
  provinceCode: string
  cityCode: string
  areaCode: string
  streetCode: string
}

export interface ParseOptions {
  /** 省市区数据。未注册默认数据时必填 */
  area?: AreaData
  /** 街道数据，传入后自动开启街道级解析 */
  street?: StreetData
  /** 额外的自定义区划数据，仅对本次解析生效，不会污染全局 */
  extraGovData?: ExtraGovData
  /** 解析前需要剔除的关键词 */
  textFilter?: string[]
  /** 姓名最大长度，默认 4 */
  nameMaxLength?: number
  /** 是否解析街道级，默认在存在街道数据时为 true */
  parseStreet?: boolean
  /** 兼容旧版：0 正则 1 树查找。本实现统一使用索引树查找，此参数仅保留不生效 */
  type?: 0 | 1
}
