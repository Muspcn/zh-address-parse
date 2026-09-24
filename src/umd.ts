import areaData from './data/area'
import AddressParse from './index'

// script 标签直接引入时开箱即用：这里显式注册三级数据。
// 街道数据体积较大，需要时另行引入 @qisen/zh-address-parse/street 并调用 AddressParse.use(area, street)。
AddressParse.use(areaData)

// 直接挂到全局，不依赖打包器的 globalName / footer：
// tsup 的 iife footer 会被注入到包装函数内部，此时导出变量尚未赋值。
const globalScope = globalThis as unknown as Record<string, unknown>
globalScope.ZhAddressParse = AddressParse
globalScope.ZhAddressParseArea = areaData

export const area = areaData
export default AddressParse
