import { appendFile } from 'node:fs/promises'
import { defineConfig } from 'tsup'

const CJS_ENTRIES = ['dist/index.cjs', 'dist/data/area.cjs', 'dist/data/street.cjs']

/**
 * 让 CommonJS 侧的 require 直接拿到可用值：require('@qisen/zh-address-parse') 得到解析函数，
 * require('@qisen/zh-address-parse/area') 得到数据对象，而不是 { default, ... } 命名空间。
 *
 * esbuild 会把 footer 注入到 exports 赋值之前（那时 module.exports.default 还不存在），
 * 所以只能在构建完成后追加。写成幂等形式，watch 下重复执行也不会把导出置空。
 */
async function promoteCjsDefault(): Promise<void> {
  const line = '\nif (module.exports && module.exports.default) module.exports = module.exports.default\n'
  for (const file of CJS_ENTRIES) await appendFile(file, line)
}

export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'data/area': 'src/data/area.ts',
      'data/street': 'src/data/street.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    minify: true,
    treeshake: true,
    splitting: false,
    clean: true,
    target: 'es2019',
    sourcemap: false,
    outDir: 'dist',
    onSuccess: async () => {
      await promoteCjsDefault()
    },
  },
  {
    entry: { 'zh-address-parse': 'src/umd.ts' },
    format: ['iife'],
    dts: false,
    minify: true,
    treeshake: true,
    target: 'es2019',
    clean: false,
    outDir: 'dist',
  },
])
