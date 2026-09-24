#!/usr/bin/env node
/** 输出各构建产物的原始体积与 gzip 体积，用于核对「打包后占用空间小」这一目标。 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })

const kb = (n) => `${(n / 1024).toFixed(2)} KB`.padStart(11)

let coreRaw = 0
let coreGzip = 0

console.log('产物'.padEnd(38), '  原始体积     gzip')
console.log('-'.repeat(64))
for (const file of walk(dist).sort()) {
  const rel = path.relative(dist, file).replace(/\\/g, '/')
  const raw = readFileSync(file)
  const gzip = gzipSync(raw, { level: 9 }).length
  console.log(rel.padEnd(38), kb(raw.length), kb(gzip))
  if (/^index\.js$/.test(rel)) {
    coreRaw = raw.length
    coreGzip = gzip
  }
}
console.log('-'.repeat(64))
console.log(`核心解析器（不含区划数据）：${kb(coreRaw)} / gzip ${kb(coreGzip)}`)
