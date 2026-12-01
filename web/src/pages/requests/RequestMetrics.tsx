// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 请求记录页：完成数、成功率、HTTP 成功率、平均耗时、进行中，以及请求明细（最新的在前）。
// 只展示请求元数据（时间、状态、失败原因、模型、账号、调用来源、耗时、token、积分、请求 ID），不含提示词与响应正文。
// 失败原因是回给客户端的错误消息；网关的系统日志在「运行日志」页。
// 归档开着时按时间范围与条数从 JSONL 归档读；关键字与结果筛选只在已读到的条目上做，不发新请求。
import { useMemo, useState } from 'react'
import { Chip, Label, ListBox, SearchField, Select, Table, useMediaQuery } from '@heroui/react'
import { dayClock, fmtMs, fmtTok } from '../../lib/format'
import { useAccountNames, useRequestMetrics } from '../../lib/queries'
import {
  OUTCOME_LABEL, cacheRateText, matchRequest, outcomeLevel, requestCredit, requestCreditCell, requestLogText, requestTokens,
} from '../../lib/requests'
import { retentionText, storageProblem, storageSummary } from '../../lib/storage'
import { initialRange } from '../../lib/timerange'
import type { RequestEvent, RequestMetrics as Metrics } from '../../lib/types'
import { BusyButton, Empty, ErrorBox, Loaded } from '../../components/Feedback'
import { Hint } from '../../components/Hint'
import { InfoTip, Panel } from '../../components/Panel'
import { TimeRangePicker } from '../../components/TimeRangePicker'

const LEVEL_COLOR = { ok: 'success', warn: 'warning', error: 'danger' } as const
const OUTCOMES = [{ id: '', label: 'All outcomes' }, ...Object.entries(OUTCOME_LABEL).map(([id, label]) => ({ id, label }))]
const LIMITS = [100, 300, 1000]

function summary(m: Metrics | null): string {
  if (!m) return 'This gateway has no request metrics endpoint'
  const pct = (v?: number) => (v == null ? '—' : Number(v).toFixed(1) + '%')
  return `Completed ${fmtTok(m.completed)} · success ${pct(m.success_rate)} · HTTP ${pct(m.http_success_rate)} · avg ${fmtMs(m.avg_duration_ms)} · in flight ${m.in_flight || 0}`
}

function archiveNote(m: Metrics | null): string {
  const a = m?.archive
  if (!a?.enabled) return 'In-memory metrics only (latest 100), JSONL archive is off'
  return ['JSONL archive', retentionText(a.retention_days), storageSummary('requests', a), storageProblem(a)].filter(Boolean).join(' · ')
}

const clock = (e: RequestEvent) => dayClock(e.time) || '—'

function Outcome({ e }: { e: RequestEvent }) {
  return (
    <Chip size="sm" variant="soft" color={LEVEL_COLOR[outcomeLevel(e.outcome)]}>
      {e.status || '—'} {OUTCOME_LABEL[e.outcome] || e.outcome || '—'}
    </Chip>
  )
}

/** Token 数；上游返回了前缀缓存时下面带一行命中率 */
function Tokens({ e }: { e: RequestEvent }) {
  const cache = cacheRateText(e.cache_hit_tokens, e.cache_miss_tokens)
  return (
    <span className="inline-flex flex-col items-end">
      {requestTokens(e) == null ? 'Unknown' : fmtTok(requestTokens(e))}
      {cache !== '—' && <span className="whitespace-nowrap text-xs text-muted">Hit rate {cache}</span>}
    </span>
  )
}

const dash = <span className="text-muted">—</span>

export function RequestMetrics() {
  const names = useAccountNames()
  const [range, setRange] = useState(() => initialRange('0')) // 默认全部历史：打开页面就是「最近 N 条」
  const [limit, setLimit] = useState(100)
  const [q, setQ] = useState('')
  const [outcome, setOutcome] = useState('')
  const query = useRequestMetrics(true, range, limit)
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const d = query.data
  const m = d?.metrics ?? null
  const all = useMemo(() => d?.recent ?? [], [d])
  const accountName = (e: RequestEvent) => e.account_id ? names.name(e.account_id) : e.account ? names.label(e.account) : '—'
  const shown = all.filter((e) => matchRequest(e, { q, outcome }, accountName(e)))
  // 归档里早于「调用来源」功能的条目没有来源字段：提示一句，免得以为筛选坏了
  const hasSource = all.some((e) => e.client_ip || e.user_agent)
  const count = !all.length ? '' : (shown.length !== all.length ? `${shown.length} / ${all.length} matched` : `${all.length} entries`) + (hasSource ? '' : ' · source not recorded')

  return (
    <Panel
      title={
        <span className="flex items-center gap-1">
          Request log
          <InfoTip label="About call sources">
            Source IP is taken from the first X-Forwarded-For segment, then X-Real-IP, then the TCP peer when no proxy headers exist; User-Agent is kept up to 200 bytes.
            Setting logging.request_client_info off stops recording sources.
          </InfoTip>
        </span>
      }
      desc={d ? <>{summary(m)}<br />{archiveNote(m)}</> : undefined}
      actions={<BusyButton size="sm" variant="secondary" busy={query.isFetching} onPress={() => void query.refetch()}>Reload</BusyButton>}
      contentClassName="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center gap-3">
        <SearchField aria-label="Search request log" value={q} onChange={setQ} className="w-full sm:w-md">
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder="Search model, account, proxy, key, reason, IP, UA, request ID" />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        <Select aria-label="Filter by outcome" value={outcome} onChange={(k) => setOutcome(String(k ?? ''))} className="w-32">
          <Label className="sr-only">Filter by outcome</Label>
          <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
          <Select.Popover>
            <ListBox>
              {OUTCOMES.map((o) => <ListBox.Item key={o.id} id={o.id} textValue={o.label}>{o.label}<ListBox.ItemIndicator /></ListBox.Item>)}
            </ListBox>
          </Select.Popover>
        </Select>
        {/* 时间范围与条数是在归档里取数的条件；归档关闭时只有内存里的最近 100 条，这两项没有意义 */}
        {d?.archiveOn && (
          <>
            <TimeRangePicker value={range} onChange={setRange} />
            <Select aria-label="Entries to load" value={limit} onChange={(k) => k != null && setLimit(Number(k))} className="w-36">
              <Label className="sr-only">Entries to load</Label>
              <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {LIMITS.map((n) => <ListBox.Item key={n} id={n} textValue={`Latest ${n}`}>Latest {n}<ListBox.ItemIndicator /></ListBox.Item>)}
                </ListBox>
              </Select.Popover>
            </Select>
          </>
        )}
        {count && <span className={`text-sm sm:ml-auto ${shown.length !== all.length || !hasSource ? 'text-warning' : 'text-muted'}`}>{count}</span>}
      </div>
      {d?.archiveError && <ErrorBox title="Failed to read request archive" error={d.archiveError} onRetry={() => void query.refetch()} />}
      <Loaded query={query} rows={4}>
        {() => shown.length === 0 ? <Empty title={all.length ? 'No requests match the current filters' : 'No requests yet'} /> : isDesktop ? (
          <Table variant="secondary">
            <Table.ScrollContainer className="max-h-[70dvh] overflow-y-auto">
              <Table.Content aria-label="Request log" className="min-w-[1400px]">
                <Table.Header className="sticky top-0 z-10 bg-surface">
                  <Table.Column isRowHeader>Time</Table.Column>
                  <Table.Column>Outcome</Table.Column>
                  <Table.Column>Reason</Table.Column>
                  <Table.Column>Model</Table.Column>
                  <Table.Column>Account</Table.Column>
                  <Table.Column>Key</Table.Column>
                  <Table.Column>Source IP</Table.Column>
                  <Table.Column>User-Agent</Table.Column>
                  <Table.Column className="text-right">Duration</Table.Column>
                  <Table.Column className="text-right">Tokens</Table.Column>
                  <Table.Column className="text-right">Credits</Table.Column>
                  <Table.Column>Request ID</Table.Column>
                </Table.Header>
                <Table.Body>
                  {shown.map((e, i) => (
                    <Table.Row key={(e.request_id || '') + i} id={(e.request_id || '') + i} aria-label={requestLogText(e)}>
                      <Table.Cell className="whitespace-nowrap font-mono tabular-nums">{clock(e)}</Table.Cell>
                      <Table.Cell><Outcome e={e} /></Table.Cell>
                      <Table.Cell>
                        {e.error ? <Hint tip={e.error} className="block max-w-64 truncate text-xs text-danger">{e.error}</Hint> : dash}
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap font-mono">{e.model || '—'}</Table.Cell>
                      <Table.Cell className="whitespace-nowrap">
                        {accountName(e)}
                        {e.proxy && <div className="text-xs text-muted">Proxy {e.proxy}</div>}
                      </Table.Cell>
                      <Table.Cell className="whitespace-nowrap">{e.api_key || dash}</Table.Cell>
                      <Table.Cell className="whitespace-nowrap font-mono text-xs">{e.client_ip || dash}</Table.Cell>
                      <Table.Cell>
                        {e.user_agent ? <Hint tip={e.user_agent} className="block max-w-56 truncate text-xs">{e.user_agent}</Hint> : dash}
                      </Table.Cell>
                      <Table.Cell className="text-right font-mono tabular-nums">{fmtMs(e.duration_ms)}</Table.Cell>
                      <Table.Cell className="text-right font-mono tabular-nums"><Tokens e={e} /></Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-right font-mono tabular-nums">{requestCreditCell(e)}</Table.Cell>
                      <Table.Cell><span className="select-all font-mono text-xs text-muted">{e.request_id || '—'}</span></Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        ) : (
          <ul className="flex max-h-[70dvh] flex-col divide-y divide-separator overflow-y-auto">
            {shown.map((e, i) => (
              <li key={(e.request_id || '') + i} className="flex flex-col gap-1 py-2.5 text-sm" aria-label={requestLogText(e)}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-muted">{clock(e)}</span>
                  <Outcome e={e} />
                </div>
                {e.error && <p className="wrap-anywhere text-xs text-danger">{e.error}</p>}
                <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                  <span className="font-mono">{e.model || '—'}</span>
                  <span className="text-muted">{accountName(e)}</span>
                  {e.proxy && <span className="text-muted">Proxy {e.proxy}</span>}
                  {e.api_key && <span className="text-muted">Key {e.api_key}</span>}
                </div>
                <div className="flex flex-wrap gap-x-3 text-xs text-muted tabular-nums">
                  <span>{fmtMs(e.duration_ms)}</span>
                  <span>{requestTokens(e) == null ? 'tokens unknown' : fmtTok(requestTokens(e)) + ' tok'}</span>
                  {cacheRateText(e.cache_hit_tokens, e.cache_miss_tokens) !== '—' && <span>Hit rate {cacheRateText(e.cache_hit_tokens, e.cache_miss_tokens)}</span>}
                  <span>{requestCredit(e)}</span>
                </div>
                {(e.client_ip || e.user_agent) && (
                  <div className="break-all font-mono text-xs text-muted">{[e.client_ip, e.user_agent].filter(Boolean).join(' · ')}</div>
                )}
                {e.request_id && <span className="select-all break-all font-mono text-xs text-muted">{e.request_id}</span>}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Panel>
  )
}
