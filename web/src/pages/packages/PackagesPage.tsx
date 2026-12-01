// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 积分构成：积分到期分布（按剩余天数、账号分色）、账号对比卡片、单账号逐包明细。
// 数据逐账号实时查上游（慢），与账号池页的到期提醒共用一份缓存：第一次进来自动查，之后切回来直接用缓存
// 并标出数据年龄，点「刷新」才实时查（同上游 8391a05）。
import { memo, useCallback, useMemo } from 'react'
import { Accordion, Card, Chip, Label, ListBox, Select, Table } from '@heroui/react'
import { useReducedMotion } from 'motion/react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChevronDown } from '@gravity-ui/icons'
import { accountName } from '../../lib/accounts'
import { fmtTok } from '../../lib/format'
import { useNow, useStoredChoice } from '../../lib/hooks'
import type { TipProps } from '../../lib/chart'
import {
  pkAccountColorMap, pkAccountSegments, pkBySource, pkColor, pkCreditOpacity, pkDetailGroups, pkDetailLimit,
  pkDetailLimitValue, pkExpiryDateTime, pkExpiryText, pkSourceKey, PK_SORT_OPTIONS, summarizeCreditDays, VIZ_OTHER, type CreditDayRow,
  type PkSortMode,
} from '../../lib/packages'
import { useAccountNames, useConfig, useOverview, usePackages, useProviders } from '../../lib/queries'
import { targetName } from '../../lib/targets'
import type { CreditPackage, PackageAccount } from '../../lib/types'
import { ChartTooltipCard, ChartTooltipRow } from '../../components/ChartTooltip'
import { BusyButton, Empty, Loaded } from '../../components/Feedback'
import { Hint } from '../../components/Hint'
import { Panel } from '../../components/Panel'
import { ProviderQuota } from '../../components/ProviderQuota'

export function PackagesPage() {
  const query = usePackages()
  const providers = useProviders()
  const providersFirst = useOverview().data?.total === 0
  const cfg = useConfig()
  const limit = pkDetailLimit(cfg.data?.config)
  const names = useAccountNames()
  // 接口不带备注，从总览补上，下面各处的账号名都用 accountName
  const list = useMemo(() => (query.data?.accounts || []).map((a) => ({ ...a, note: names.note(a.uid) })), [query.data, names])
  const colorOf = useMemo(() => sourceColors(list), [list])
  const [sortMode, setSortMode] = useStoredChoice<PkSortMode>('wb2api.pkSort', PK_SORT_OPTIONS.map((o) => o.id), 'end_asc')
  const quotaPanel = providers.data?.accounts.length || providers.isError ? (
    <Panel title="Trae / Qoder account quotas" desc="Each account shows its official balance, used quota, and original units; queried automatically on first view, refresh with 'Refresh quotas' afterwards.">
      <Loaded query={providers} rows={2}>{({ accounts }) => (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {accounts.map((a) => <Card key={a.account_id} variant="secondary" className="gap-2 p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <Card.Title>{a.name}</Card.Title>
              {a.targets.map((t) => <Chip key={t} size="sm" variant="soft">{targetName(t)}</Chip>)}
            </div>
            <ProviderQuota account={a} />
          </Card>)}
        </div>
      )}</Loaded>
    </Panel>
  ) : null
  return (
    <>
      {providersFirst && quotaPanel}
      <Panel title={providers.data?.accounts.length ? 'WorkBuddy credit expiry distribution' : 'Credit expiry distribution'} desc="Aggregated by batch expiry date, colored by account">
        <Loaded query={query} rows={4}>{() => <ExpiryDistribution list={list} now={query.dataUpdatedAt} />}</Loaded>
      </Panel>
      <Panel
        title="Account comparison"
        desc={query.data ? <CompareAgeDesc count={list.length} updatedAt={query.dataUpdatedAt} /> : 'Live upstream query per account'}
        actions={
          <>
            <Select aria-label="Sort package details" value={sortMode} onChange={(k) => k != null && setSortMode(k as PkSortMode)} className="w-32">
              <Label className="sr-only">Sort package details</Label>
              <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {PK_SORT_OPTIONS.map((o) => <ListBox.Item key={o.id} id={o.id} textValue={o.label}>{o.label}<ListBox.ItemIndicator /></ListBox.Item>)}
                </ListBox>
              </Select.Popover>
            </Select>
            <BusyButton size="sm" variant="secondary" busy={query.isFetching} onPress={() => void query.refetch()}>Refresh</BusyButton>
          </>
        }
      >
        <Loaded query={query} rows={3}>{() => <Compare list={list} now={query.dataUpdatedAt} />}</Loaded>
      </Panel>
      {!providersFirst && quotaPanel}
      {query.data && list.filter((a) => !a.error).map((a) => <Detail key={a.uid} a={a} limit={limit} sortMode={sortMode} colorOf={colorOf} />)}
    </>
  )
}

/** 包来源 → 稳定色（按各账号里该来源的最大面额排序，跨账号同色即同类） */
function sourceColors(list: PackageAccount[]) {
  const size = new Map<string, number>()
  for (const a of list) for (const s of pkBySource(a.packages || [])) size.set(s.key, Math.max(size.get(s.key) ?? 0, s.size))
  const keys = [...size.keys()].sort((x, y) => size.get(y)! - size.get(x)!)
  return (key: string) => pkColor(keys.indexOf(key))
}

interface ExpiryRow { label: string; total: string; days: number; row: CreditDayRow; [uid: string]: unknown }

function ExpiryTip({ active, payload, colors }: TipProps & { colors: Map<string, string> }) {
  const r = payload?.[0]?.payload as ExpiryRow | undefined
  if (!active || !r) return null
  const segs = r.row.segments
  return (
    <ChartTooltipCard
      title={`${r.label} · ${r.total} credits total`}
      footer={segs.length > 8 ? `…${segs.length - 8} more segments` : undefined}
      className="max-w-80"
    >
      {segs.slice(0, 8).map((s, i) => (
        <ChartTooltipRow
          key={i}
          color={colors.get(s.uid) ?? VIZ_OTHER}
          label={`${s.accountName} · ${s.source}`}
          value={fmtTok(s.amount)}
          sub={`Expires ${pkExpiryDateTime(s.expiresAt)} (${pkExpiryText(s.expiresAt)})`}
        />
      ))}
    </ChartTooltipCard>
  )
}

/** 数据年龄时钟独立更新，避免整页和堆叠柱状图每分钟被重渲染并重播动画 */
function CompareAgeDesc({ count, updatedAt }: { count: number; updatedAt: number }) {
  const now = useNow(60_000)
  const age = updatedAt ? Math.floor((now - updatedAt) / 60_000) : 0
  return <>{count} accounts · {age > 0 ? 'data from ' + age + ' min ago, press "Refresh" to update' : 'live upstream query'}</>
}

// now 取数据拉取时刻：剩余天数按查询那一刻算，与旧版一致；memo + useMemo 稳定引用，切换明细排序不重播柱状图动画
const ExpiryDistribution = memo(function ExpiryDistribution({ list, now }: { list: PackageAccount[]; now: number }) {
  const reducedMotion = useReducedMotion()
  const summary = useMemo(() => summarizeCreditDays(list, now), [list, now])
  const colors = useMemo(() => pkAccountColorMap(list), [list])
  const uids = useMemo(
    () => [...colors.keys()].filter((uid) => summary.rows.some((r) => r.segments.some((s) => s.uid === uid))),
    [colors, summary],
  )
  const data = useMemo<ExpiryRow[]>(() => summary.rows.map((row) => {
    const d: ExpiryRow = { label: row.days === 0 ? 'Expired' : row.days + 'd', total: fmtTok(row.credits), days: row.days, row }
    for (const s of row.segments) d[s.uid] = ((d[s.uid] as number | undefined) ?? 0) + s.amount
    return d
  }), [summary])
  const renderTip = useCallback((props: TipProps) => <ExpiryTip {...props} colors={colors} />, [colors])
  // 图例：前 8 个账号各占一色；第 9 个起同为「其他」灰，合并成一项（名字在悬停明细里）
  const inChart = list.filter((a) => uids.includes(a.uid))
  const legend = inChart.filter((a) => colors.get(a.uid) !== VIZ_OTHER)
  const others = inChart.length - legend.length
  const foot = summary.accountCount + ' accounts' + (summary.unavailable ? ' · ' + summary.unavailable + ' without balance data' : '')
  if (!data.length) return <><Empty title="No credits to summarize" /><p className="text-xs text-muted">{foot}</p></>
  const tick = { fill: 'var(--muted)', fontSize: 11 }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex text-xs text-muted">
        <span className="w-16 shrink-0">Days left</span>
        <span className="flex-1 text-center">Remaining per account in batch</span>
        <span className="w-16 shrink-0 text-right">Credits left</span>
      </div>
      <div className="max-h-72 overflow-y-auto overscroll-contain">
        <ResponsiveContainer width="100%" height={data.length * 30 + 8}>
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 0, bottom: 4, left: 0 }} barCategoryGap={9}>
            <XAxis type="number" hide />
            <YAxis yAxisId="days" type="category" dataKey="label" width={64} tick={tick} tickLine={false} axisLine={false} />
            <YAxis yAxisId="total" type="category" dataKey="total" orientation="right" width={64} tick={{ ...tick, fontFamily: 'ui-monospace, monospace' }} tickLine={false} axisLine={false} />
            <Tooltip content={renderTip} cursor={{ fill: 'var(--surface-secondary)' }} />
            {uids.map((uid) => (
              // 不按剩余天数调透明度：天数已由行标签表示，再淡化会让账号色（按不透明校验过）在快到期的几行里分不清
              <Bar key={uid} yAxisId="days" dataKey={uid} stackId="c" fill={colors.get(uid)} stroke="var(--surface)" strokeWidth={1} isAnimationActive={!reducedMotion} animationDuration={420} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
        {legend.map((a) => (
          <span key={a.uid} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: colors.get(a.uid) }} />{accountName(a)}
          </span>
        ))}
        {others > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm" style={{ background: VIZ_OTHER }} />{others} other accounts
          </span>
        )}
      </div>
      <p className="border-t border-separator pt-2 text-xs text-muted">{foot}</p>
    </div>
  )
})

/** 细条：各段按占比铺满（颜色 + 不透明度由调用方给），段间留 2px 缝 */
function MiniBar({ parts, label }: { parts: { key: string; width: number; color: string; opacity?: number; title: string }[]; label: string }) {
  return (
    // 每段可以悬停或聚焦看明细，所以整条用 group 而不是 img（img 的子元素不能交互）
    <div role="group" aria-label={label} className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-secondary">
      {parts.map((p) => (
        <Hint key={p.key} tip={p.title} className="h-full min-w-0.5" style={{ flex: `${p.width} 1 0`, background: p.color, opacity: p.opacity }} />
      ))}
    </div>
  )
}

function Compare({ list, now }: { list: PackageAccount[]; now: number }) {
  const colorOf = useMemo(() => sourceColors(list), [list])
  const accountColors = useMemo(() => pkAccountColorMap(list), [list])
  if (!list.length) return <Empty title="No accounts" />
  const maxRemain = Math.max(1, ...list.map((a) => Number(a.remain || 0)))
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {list.map((a) => {
        const name = accountName(a)
        if (a.error) {
          return (
            <Card key={a.uid} variant="secondary" className="gap-1 p-4">
              <span className="font-medium">{name} <span className="font-mono text-xs text-muted">{a.realm}</span></span>
              <span className="text-sm text-warning">Query failed: {a.error}</span>
            </Card>
          )
        }
        const srcs = pkBySource(a.packages || [])
        const total = Math.max(1, Number(a.size || 0))
        const expiry = pkAccountSegments(a, now)
        const expiryTotal = Math.max(1, expiry.reduce((s, x) => s + x.amount, 0))
        return (
          <Card key={a.uid} variant="secondary" className="gap-2 p-4">
            <span className="font-medium">{name} <span className="font-mono text-xs text-muted">{a.realm}</span></span>
            <span className="font-mono text-2xl font-semibold tabular-nums">{fmtTok(a.remain)}</span>
            <span className="text-xs text-muted">
              Total {fmtTok(a.size)} · {(a.packages || []).length} packages · {((Number(a.remain || 0) / maxRemain) * 100).toFixed(0)}% of the highest
            </span>
            <MiniBar label="Credit source breakdown" parts={srcs.map((s) => ({ key: s.key, width: s.size / total, color: colorOf(s.key), title: s.name + ' ' + fmtTok(s.size) }))} />
            {expiry.length > 0 && (
              <MiniBar
                label="Credit expiry distribution"
                parts={expiry.map((s, i) => ({
                  key: String(i), width: s.amount / expiryTotal, color: accountColors.get(a.uid) ?? 'var(--accent)', opacity: pkCreditOpacity(s.days),
                  title: s.source + ' ' + fmtTok(s.amount) + ' credits, expires ' + pkExpiryDateTime(s.expiresAt) + ' (' + pkExpiryText(s.expiresAt) + ')',
                }))}
              />
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
              {srcs.map((s) => (
                <span key={s.key} className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm" style={{ background: colorOf(s.key) }} />
                  {s.name.replace(/^CodeBuddy/, '')} ×{s.n} · {fmtTok(s.size)}{s.minCreated ? ' · first issued ' + s.minCreated.slice(5) : ''}
                </span>
              ))}
            </div>
          </Card>
        )
      })}
    </div>
  )
}

function PackTable({ packs, colorOf, label }: { packs: CreditPackage[]; colorOf: (key: string) => string; label: string }) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={label} className="min-w-[640px]">
          <Table.Header>
            <Table.Column isRowHeader>Package / source</Table.Column>
            <Table.Column className="text-right">Face value</Table.Column>
            <Table.Column className="text-right">Remaining</Table.Column>
            <Table.Column className="text-right">Used</Table.Column>
            <Table.Column className="text-right">Issued</Table.Column>
            <Table.Column className="text-right">Expires</Table.Column>
          </Table.Header>
          <Table.Body>
            {packs.map((p, i) => {
              const sub = (p.sub_product_code || '').replace(/^sp_tcaca_codebuddyide_?/, '') || (p.package_code || '').replace(/^TCACA_/, '')
              return (
                <Table.Row key={i} id={i}>
                  <Table.Cell>
                    <span className="flex items-start gap-2">
                      <span className="mt-1.5 size-2.5 shrink-0 rounded-sm" style={{ background: colorOf(pkSourceKey(p)) }} />
                      <span className="flex flex-col">
                        {p.name || '(Unnamed)'}
                        {sub && <span className="font-mono text-xs text-muted">{sub}</span>}
                      </span>
                    </span>
                  </Table.Cell>
                  <Table.Cell className="text-right font-mono tabular-nums">{fmtTok(p.size)}</Table.Cell>
                  <Table.Cell className="text-right font-mono tabular-nums">{fmtTok(p.remain)}</Table.Cell>
                  <Table.Cell className="text-right font-mono tabular-nums">{fmtTok(p.used)}</Table.Cell>
                  <Table.Cell className="whitespace-nowrap text-right font-mono tabular-nums">{(p.created_at || '').slice(0, 16).replace('T', ' ') || '—'}</Table.Cell>
                  <Table.Cell className="whitespace-nowrap text-right font-mono tabular-nums">
                    {(p.end_time || '').slice(0, 10) || '—'}
                    {p.refresh && p.end_time && <span className="ml-1 font-sans text-xs text-muted">Renews</span>}
                  </Table.Cell>
                </Table.Row>
              )
            })}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}

/** 单账号逐包明细：按排序规则（默认最早到期）展示前 N 条，其余未用完的包和已用完的包各自折叠 */
function Detail({ a, limit, sortMode, colorOf }: { a: PackageAccount; limit: number; sortMode: PkSortMode; colorOf: (key: string) => string }) {
  const g = pkDetailGroups(a.packages || [], limit, sortMode)
  const name = accountName(a) + ' · ' + (a.realm || '')
  return (
    <Panel
      title={name}
      desc={
        'Balance ' + fmtTok(a.remain) + ' / total ' + fmtTok(a.size) + ' · ' + (g.visible.length + g.rest.length) + ' usable packages' +
        (g.used.length ? ' / ' + g.used.length + ' used up' : '') + ' · showing ' + (sortMode === 'size_desc' ? 'largest face value ' : 'earliest expiry ') + pkDetailLimitValue(limit) + ' by default'
      }
      contentClassName="flex flex-col gap-2"
    >
      {g.visible.length > 0 ? <PackTable packs={g.visible} colorOf={colorOf} label={name + ' credit packages'} /> : <Empty title="No unused credit packages" />}
      {(g.rest.length > 0 || g.used.length > 0) && (
        <Accordion allowsMultipleExpanded>
          {g.rest.length > 0 ? (
            <Accordion.Item id="rest">
              <Accordion.Heading>
                <Accordion.Trigger className="text-sm">
                  {g.rest.length} more unused packages (face value total {fmtTok(g.restSize)} · remaining {fmtTok(g.restRemain)})
                  <Accordion.Indicator><ChevronDown /></Accordion.Indicator>
                </Accordion.Trigger>
              </Accordion.Heading>
              <Accordion.Panel><Accordion.Body><PackTable packs={g.rest} colorOf={colorOf} label="Other unused packages" /></Accordion.Body></Accordion.Panel>
            </Accordion.Item>
          ) : null}
          {g.used.length > 0 ? (
            <Accordion.Item id="used">
              <Accordion.Heading>
                <Accordion.Trigger className="text-sm">
                  {g.used.length} used-up packages (face value total {fmtTok(g.usedSize)})
                  <Accordion.Indicator><ChevronDown /></Accordion.Indicator>
                </Accordion.Trigger>
              </Accordion.Heading>
              <Accordion.Panel><Accordion.Body><PackTable packs={g.used} colorOf={colorOf} label="Used-up packages" /></Accordion.Body></Accordion.Panel>
            </Accordion.Item>
          ) : null}
        </Accordion>
      )}
    </Panel>
  )
}
