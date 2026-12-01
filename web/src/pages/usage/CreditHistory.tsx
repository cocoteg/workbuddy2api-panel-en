// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 积分扣除历史：按所选时间范围统计上游返回的 usage.credit，按账号、按模型（带请求时的积分倍率）两个维度页内切换。
// 只统计明确返回了积分的请求；升级前只有 token 的历史不会伪造积分，所以「积分 / 1M Token」只用同时
// 有积分和 token 的样本算。缓存命中率 = 上游前缀缓存命中 / (命中 + 未命中)，低命中意味着费用成倍放大。
import { useMemo, useState, type ReactNode } from 'react'
import { Chip, Table, ToggleButton, ToggleButtonGroup, type SortDescriptor } from '@heroui/react'
import { fmtCreditRatio, fmtModelRate, fmtTok } from '../../lib/format'
import { chargeText, creditUnitName } from '../../lib/billing'
import { useAccountNames } from '../../lib/queries'
import { cacheLevel, cacheRate, cacheRateText } from '../../lib/requests'
import { targetName } from '../../lib/targets'
import type { CreditUsage, UsageAgg, UsageResp } from '../../lib/types'
import { Empty } from '../../components/Feedback'
import { Panel, Stat } from '../../components/Panel'

type Kind = 'account' | 'model'

const LEVEL_TONE = { ok: 'success', warn: 'warning', error: 'danger' } as const
const LEVEL_TEXT = { ok: 'text-success', warn: 'text-warning', error: 'text-danger' } as const

const ratio = (r: CreditUsage) => fmtCreditRatio(r.credits_per_1m_tokens, r.credit_samples, r.credit_tokens)

function CacheCell({ r }: { r: CreditUsage }) {
  const rate = cacheRate(r.cache_hit_tokens, r.cache_miss_tokens)
  if (rate == null) return <span className="text-muted">—</span>
  return (
    <span className="inline-flex flex-col items-end">
      <span className={LEVEL_TEXT[cacheLevel(rate)]}>{cacheRateText(r.cache_hit_tokens, r.cache_miss_tokens)}</span>
      <span className="whitespace-nowrap text-xs text-muted">Hit {fmtTok(r.cache_hit_tokens)} / Miss {fmtTok(r.cache_miss_tokens)}</span>
    </span>
  )
}

const NUM_COLS: { id: string; label: string; val: (r: CreditUsage) => number; fmt: (r: CreditUsage) => ReactNode }[] = [
  { id: 'requests', label: 'Known charged requests', val: (r) => r.credit_samples, fmt: (r) => fmtTok(r.credit_samples) },
  { id: 'credits', label: 'Credits charged', val: (r) => r.credits, fmt: (r) => chargeText(r.credits) },
  { id: 'credit_tokens', label: 'Valid sample tokens', val: (r) => r.credit_tokens, fmt: (r) => fmtTok(r.credit_tokens) },
  { id: 'credits_per_1m_tokens', label: 'Credits / 1M tokens', val: (r) => r.credits_per_1m_tokens, fmt: ratio },
  // 没有样本的行排在有样本的后面（-1），不和「命中 0%」混在一起
  { id: 'cache', label: 'Cache hit rate', val: (r) => cacheRate(r.cache_hit_tokens, r.cache_miss_tokens) ?? -1, fmt: (r) => <CacheCell r={r} /> },
]

const EMPTY_LINE = 'No credit deduction records yet; pre-upgrade token-only history is not backfilled with credits.'

export function CreditHistory({ data }: { data: UsageResp }) {
  const [kind, setKind] = useState<Kind>('account')
  const t = data.totals
  const accounts = data.credit_by_account || []
  const models = data.credit_by_model || []
  const rate = cacheRate(t.cache_hit_tokens, t.cache_miss_tokens)
  const units = t.credit_by_unit || (t.credit_samples ? [{ ...t, key: t.credit_unit || 'workbuddy:credits', unit: t.credit_unit }] : [])
  const single = units[0]
  const cache = <Stat label="Cache hit rate" value={cacheRateText(t.cache_hit_tokens, t.cache_miss_tokens)}
    tone={rate == null ? undefined : LEVEL_TONE[cacheLevel(rate)]} sub="Upstream prefix cache hits / (hits + misses)" />
  return (
    <Panel
      title="Credit deduction history"
      desc={`${accounts.length} accounts · ${models.length} model rate groups · ${units.length > 1 ? 'Costs tracked separately per platform' : 'Only tokens observed together with a charge are counted'}`}
      actions={
        <ToggleButtonGroup aria-label="Credit deduction dimension" size="sm" selectionMode="single" disallowEmptySelection
          selectedKeys={[kind]} onSelectionChange={(k) => setKind([...k][0] as Kind)}>
          <ToggleButton id="account">By account<Chip size="sm" variant="soft" className="ml-1">{accounts.length}</Chip></ToggleButton>
          <ToggleButton id="model"><ToggleButtonGroup.Separator />By model<Chip size="sm" variant="soft" className="ml-1">{models.length}</Chip></ToggleButton>
        </ToggleButtonGroup>
      }
      contentClassName="flex flex-col gap-4"
    >
      {units.length <= 1 ? <>
        {single?.unit && single.unit !== 'workbuddy:credits' && <span className="text-sm font-medium">{creditUnitName(single.unit)}</span>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <CreditStats data={single} workBuddy={!single?.unit || single.unit === 'workbuddy:credits'} />
          {cache}
        </div>
      </> : <>
        {units.map((u) => <div key={u.key} className="flex flex-col gap-2 rounded-lg border border-separator p-3">
          <span className="text-sm font-medium">{creditUnitName(u.unit)}</span>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><CreditStats data={u} workBuddy={u.unit === 'workbuddy:credits'} /></div>
        </div>)}
        {cache}
      </>}
      <CreditTable key={kind} kind={kind} rows={kind === 'account' ? accounts : models} />
    </Panel>
  )
}

function CreditStats({ data, workBuddy }: { data?: Pick<UsageAgg, 'credits' | 'credit_tokens' | 'credit_samples' | 'credits_per_1m_tokens'>; workBuddy: boolean }) {
  return <>
    <Stat label={workBuddy ? 'Credits charged' : 'Known charges total'} value={data?.credit_samples ? chargeText(data.credits ?? 0) : 'Unknown'} sub="Only sums single charges returned by upstream" />
    <Stat label="Matched tokens" value={fmtTok(data?.credit_tokens)} sub="Tokens observed together with charges" />
    <Stat label={workBuddy ? 'Avg credits / 1M tokens' : 'credits / 1M tokens'} value={fmtCreditRatio(data?.credits_per_1m_tokens, data?.credit_samples, data?.credit_tokens)} sub="Only samples pairing charges with tokens" />
    <Stat label={workBuddy ? 'Valid credit samples' : 'Valid charge samples'} value={data?.credit_samples || 0} sub="Unknown charges excluded from totals" />
  </>
}

function CreditTable({ kind, rows }: { kind: Kind; rows: CreditUsage[] }) {
  const names = useAccountNames()
  const [sort, setSort] = useState<SortDescriptor | undefined>()
  const sorted = useMemo(() => {
    const col = NUM_COLS.find((c) => c.id === sort?.column)
    if (!sort || !col) return rows
    const out = [...rows].sort((a, b) => (col.val(a) || 0) - (col.val(b) || 0))
    return sort.direction === 'descending' ? out.reverse() : out
  }, [rows, sort])
  const showUnit = rows.some((r) => !!r.unit && r.unit !== 'workbuddy:credits')
  if (!rows.length) return <Empty title="No data">{EMPTY_LINE}</Empty>
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={kind === 'account' ? 'Credit deductions by account' : 'Credit deductions by model'} className="min-w-[720px]" sortDescriptor={sort} onSortChange={setSort}>
          <Table.Header>
            {showUnit ? <Table.Column id="unit">Billing unit</Table.Column> : null}
            <Table.Column id="key" isRowHeader>{kind === 'account' ? 'Account' : 'Model'}</Table.Column>
            {kind === 'model' ? <Table.Column id="rate">Credit rate</Table.Column> : null}
            {NUM_COLS.map((c) => (
              <Table.Column key={c.id} id={c.id} allowsSorting className="text-right">
                {({ sortDirection }) => <Table.SortableColumnHeader sortDirection={sortDirection} className="justify-end gap-1">{c.label}</Table.SortableColumnHeader>}
              </Table.Column>
            ))}
          </Table.Header>
          <Table.Body>
            {sorted.map((r) => (
              // 按模型的行：同一模型不同倍率各占一行，键要带上倍率
              <Table.Row key={r.key + '|' + (r.rate || '') + '|' + (r.unit || '')} id={r.key + '|' + (r.rate || '') + '|' + (r.unit || '')}>
                {showUnit ? <Table.Cell>{creditUnitName(r.unit)}</Table.Cell> : null}
                <Table.Cell>
                  {kind === 'account' ? (
                    <div className="flex flex-col">
                      <span className="font-medium">{names.name(r.key, r.nickname) || '—'}</span>
                      <span className="font-mono text-xs text-muted">
                        {[r.realm ? targetName(r.realm.includes(':') ? r.realm : 'workbuddy:' + r.realm) : '', r.key.slice(0, 8)].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  ) : <span className="break-all">{r.key || '—'}</span>}
                </Table.Cell>
                {kind === 'model' ? <Table.Cell className="font-mono tabular-nums">{fmtModelRate(r.rate)}</Table.Cell> : null}
                {NUM_COLS.map((c) => <Table.Cell key={c.id} className="text-right font-mono tabular-nums">{c.fmt(r)}</Table.Cell>)}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}
