// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 日志留存（/panel/api/log_storage）的几类与展示口径：配置页「日志留存」每类一张卡片，下面显示占用并能清空。
import { fmtBytes } from './format'
import type { ArchiveStats, LogStorage, UsageStoreStats } from './types'

export type StoreKind = keyof LogStorage

export const STORE_LABEL: Record<StoreKind, string> = {
  requests: 'Request logs',
  task: 'Task logs',
  system: 'System logs',
  usage: 'Usage stats',
  credit: 'Credit earnings',
}

/** 清空前的确认文案：说清删掉的是什么、哪些不受影响 */
export const CLEAR_NOTE: Record<StoreKind, string> = {
  requests: 'Deletes all request archive files, including the one being written today. The request log page will only show new requests afterwards; in-memory metrics are unaffected.',
  task: 'Deletes all task log files, including the one being written today. The run log page\'s "latest 500 lines" are unaffected.',
  system: 'Deletes all system log files, including the one being written today. The run log page\'s "latest 500 lines" are unaffected.',
  usage: 'Clears all usage details; the usage page starts from zero. Per-client-key daily and total limits have separate counters and are unaffected.',
  credit: 'Deletes all credit earnings records, including the one being written today. The credit earnings page will only show newly earned credits afterwards; account balances and credit breakdowns are unaffected.',
}

/** 保留天数的说法：0 = 永久保留 */
export const retentionText = (days?: number) => (days ? 'Keep ' + days + ' days' : 'Keep forever')

/** 「10-21」：最早一条的日期，省掉年份 */
const shortDay = (day?: string) => (day ? day.slice(5) : '')

/** 一类日志现在的占用：「3 个文件 · 1.2 MiB · 最早 10-21」；还没有文件时「还没有记录」 */
export function storageSummary(kind: StoreKind, st: ArchiveStats | UsageStoreStats | null | undefined): string {
  if (!st) return 'Not supported by the current gateway'
  if (kind === 'usage') {
    const u = st as UsageStoreStats
    if (!u.buckets) return 'No usage yet'
    return [u.buckets.toLocaleString('en-US') + ' entries', fmtBytes(u.bytes), u.oldest_day && 'Earliest ' + shortDay(u.oldest_day)].filter(Boolean).join(' · ')
  }
  const a = st as ArchiveStats
  if (!a.files) return 'No records yet'
  return [a.files + ' files', fmtBytes(a.bytes), a.oldest_day && 'Earliest ' + shortDay(a.oldest_day)].filter(Boolean).join(' · ')
}

/** 归档的异常：写不进磁盘的错误、队列满了丢掉的条数；没有异常返回空串 */
export function storageProblem(st: ArchiveStats | UsageStoreStats | null | undefined): string {
  if (!st || !('enabled' in st)) return ''
  return [st.last_error && 'Error: ' + st.last_error, st.dropped_writes ? 'Dropped ' + st.dropped_writes + ' entries' : ''].filter(Boolean).join(' · ')
}
