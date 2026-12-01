// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 模型与档位：上方是模型路由规则和对外隐藏的模型；下方实时查询上游模型目录（国内版、国际版两个域），展示积分倍率、思考档位、上下文与输出上限。
// 输出上限列若有 scripts/probe_max_tokens.py 的实测结果，标注钳制情况；没有则显示上游声称值。
import { useMemo, useState, type ReactNode } from 'react'
import {
  Button, Card, Chip, Label, ListBox, SearchField, Select, Table, ToggleButton, ToggleButtonGroup, useMediaQuery,
} from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { dateTime, fmtK, timeMs } from '../../lib/format'
import {
  EMPTY_MODEL_FILTER, filterModels, hiddenFromConfig, hiddenModelSet, modelAvailability, probeFor, type Capability, type EffortFilter,
  type ModelAvailability, type ModelFilter, type ModelSort, type PromoFilter, type RealmFilter,
} from '../../lib/models'
import { qk, useConfig, useModels, useOverview, useProbes, useRecentRequests } from '../../lib/queries'
import type { Model, Probe } from '../../lib/types'
import { parseModelTarget, targetName } from '../../lib/targets'
import { BusyButton, Empty, Loaded } from '../../components/Feedback'
import { Hint } from '../../components/Hint'
import { InfoTip, Panel } from '../../components/Panel'
import { HiddenModels } from './HiddenModels'
import { ModelRoutes } from './ModelRoutes'
import { TargetSelect } from '../../components/TargetSelect'

function probeDays(ts?: string): number | null {
  if (!ts) return null
  const d = (Date.now() - new Date(String(ts).replace(' ', 'T')).getTime()) / 86400000
  return Number.isNaN(d) ? null : Math.floor(d)
}

/** 最大输出：有实测按实测标注（钳制 ⚠ / 达标 ✓ / 至少 ≥ / 未测出 ?），没有就显示上游声称值 */
function OutputCell({ m, pr }: { m: Model; pr?: Probe }) {
  if (!pr) return <span className="tabular-nums">{m.max_output_tokens ? fmtK(m.max_output_tokens) : '—'}</span>
  const tip = [
    'Claimed ' + (pr.claimed ? fmtK(pr.claimed) : '?') + ' · Measured ' + (pr.measured ? fmtK(pr.measured) : '?'),
    pr.note, pr.tested_at && 'Probed at ' + pr.tested_at,
  ].filter(Boolean).join('\n')
  const days = probeDays(pr.tested_at)
  const stale = days !== null && days > 30 ? ' · ' + days + 'd ago' : ''
  let body: ReactNode
  if (pr.verdict === 'clamped' && pr.measured) {
    if (pr.claimed && pr.measured < pr.claimed) {
      const x = pr.claimed / pr.measured
      body = (
        <span className="flex flex-col">
          <span className="font-semibold text-warning">{fmtK(pr.measured)} ⚠</span>
          <span className="text-xs text-muted">Clamped {x >= 10 ? Math.round(x) : Math.round(x * 10) / 10}×{stale}</span>
        </span>
      )
    } else {
      body = <span className="text-success">{fmtK(pr.measured)}{pr.claimed && pr.measured > pr.claimed ? ' ↑' : ' ✓'}</span>
    }
  } else if (pr.verdict === 'at_least' && pr.measured) {
    body = <span className="text-muted">≥{fmtK(pr.measured)}</span>
  } else {
    body = <span className="flex flex-col"><span className="text-muted">?</span><span className="text-xs text-muted">Not measured{stale}</span></span>
  }
  return <span className="flex items-center gap-1 tabular-nums">{body}<InfoTip label="Probe details">{tip}</InfoTip></span>
}

/** 积分倍率：上游 credits 是牌价，promo_* 是当前生效折扣（WorkBuddy 客户端显示的是生效价） */
function RateCell({ m }: { m: Model }) {
  const note = m.promo_note ? <InfoTip label="Promo details">{m.promo_note}</InfoTip> : null
  if (m.promo_factor != null && m.promo_credits) {
    return (
      <span className="flex flex-wrap items-center gap-1">
        <b>{m.promo_credits}</b>
        {m.promo_label && <Chip size="sm" variant="soft" color="success">{m.promo_label}</Chip>}
        {m.credits && <s className="text-xs text-muted">{m.credits}</s>}
        {note}
      </span>
    )
  }
  if (m.promo_label) {
    return (
      <span className="flex flex-wrap items-center gap-1">
        {m.credits || '—'}<Chip size="sm" variant="soft" color="warning">{m.promo_label}</Chip>{note}
      </span>
    )
  }
  return <span>{m.credits || '—'}</span>
}

/** 状态：模型锁和最近一次真实请求合成，悬停看依据和时间 */
function AvailabilityCell({ av }: { av: ModelAvailability | null }) {
  if (!av) return <span className="text-muted">—</span>
  return (
    <Hint tip={av.tip} className="inline-flex">
      <Chip size="sm" variant="soft" color={av.color}>{av.label}</Chip>
    </Hint>
  )
}

const fmtEventTime = (iso: string) => dateTime(timeMs(iso))

function Efforts({ m }: { m: Model }) {
  if (parseModelTarget(m.id).product !== 'workbuddy' && m.supports_reasoning == null) return <span className="text-muted">Unconfirmed</span>
  const eff = [...(m.supported_efforts || [])]
  if (m.can_disable_thinking && eff.length && !eff.includes('off')) eff.push('off (can disable)')
  if (!eff.length) {
    return <span className="text-sm text-muted">{m.supports_reasoning ? 'Fixed tier · default ' + (m.default_effort || '?') : 'No reasoning'}</span>
  }
  return <span className="flex flex-wrap gap-1">{eff.map((e) => <Chip key={e} size="sm" variant="soft" color="warning">{e}</Chip>)}</span>
}

function ModelName({ m, hidden, showTarget }: { m: Model; hidden: boolean; showTarget: boolean }) {
  const caps: [string, 'success' | 'warning' | 'accent' | 'danger'][] = []
  if (hidden) caps.push(['Hidden', 'danger'])
  if (m.enterprise_only) caps.push(['Enterprise only', 'accent'])
  if (m.is_default) caps.push(['Default', 'success'])
  if (m.supports_tool_call) caps.push([parseModelTarget(m.id).product === 'workbuddy' ? 'Tools' : 'Tools protocol', 'warning'])
  if (m.supports_images) caps.push(['Vision', 'warning'])
  if (m.supports_reasoning && !m.can_disable_thinking) caps.push(['Reasoning always on', 'warning'])
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {showTarget && <span className="text-xs text-muted">{targetName(parseModelTarget(m.id).target)}</span>}
      <span className="flex items-center gap-1">
        <span className="break-all font-medium">{m.id}</span>
        {m.description && <InfoTip label="Model info">{m.description}</InfoTip>}
      </span>
      {(m.name || m.vendor) && <span className="text-xs text-muted">{[m.name, m.vendor].filter(Boolean).join(' · ')}</span>}
      {caps.length > 0 && (
        <span className="flex flex-wrap gap-1">{caps.map(([l, c]) => <Chip key={l} size="sm" variant="soft" color={c}>{l}</Chip>)}</span>
      )}
    </div>
  )
}

const EFFORTS: { id: EffortFilter; label: string }[] = [
  { id: '', label: 'All tiers' },
  { id: 'any', label: 'Adjustable tiers' },
  { id: 'off', label: 'Can disable reasoning' },
  ...(['low', 'medium', 'high', 'xhigh', 'max'] as const).map((id) => ({ id, label: id })),
]
const PROMOS: { id: PromoFilter; label: string }[] = [
  { id: '', label: 'All prices' },
  { id: 'promo', label: 'Discounted / free for a limited time' },
  { id: 'free', label: 'Free for a limited time' },
  { id: 'discount', label: 'Discounted (not free)' },
]
const SORTS: { id: ModelSort; label: string }[] = [
  { id: 'default', label: 'Upstream default order' },
  { id: 'rate', label: 'Credit rate low → high' },
  { id: 'context', label: 'Context large → small' },
  { id: 'output', label: 'Max output large → small' },
  { id: 'name', label: 'Model ID A → Z' },
]

/** 下拉筛选（选项 id 可能是空串：「全部」） */
function Pick<T extends string>({ label, value, options, onChange, className }: {
  label: string
  value: T
  options: { id: T; label: string }[]
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <Select aria-label={label} value={value} onChange={(k) => k != null && onChange(k as T)} className={className}>
      <Label className="sr-only">{label}</Label>
      <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map((o) => <ListBox.Item key={o.id} id={o.id} textValue={o.label}>{o.label}<ListBox.ItemIndicator /></ListBox.Item>)}
        </ListBox>
      </Select.Popover>
    </Select>
  )
}

const ctx = (m: Model) => (m.context_length ? Math.round(m.context_length / 1000) + 'K' : '—')

export function ModelsPage() {
  const qc = useQueryClient()
  const models = useModels()
  const probes = useProbes()
  const config = useConfig()
  const hidden = useMemo(() => hiddenModelSet(config.data ? hiddenFromConfig(config.data.config) : []), [config.data])
  const overview = useOverview()
  const recent = useRecentRequests()
  const avail = (m: Model) => modelAvailability(m.id, overview.data?.model_locks || [], recent.data || [], fmtEventTime)
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const [filter, setFilter] = useState<ModelFilter>(EMPTY_MODEL_FILTER)
  const [sort, setSort] = useState<ModelSort>('default')
  const set = <K extends keyof ModelFilter>(k: K, v: ModelFilter[K]) => setFilter((f) => ({ ...f, [k]: v }))
  const filtered = JSON.stringify(filter) !== JSON.stringify(EMPTY_MODEL_FILTER)

  const list = useMemo(() => models.data?.models || [], [models.data])
  const multiProduct = list.some((m) => {
    const { product } = parseModelTarget(m.id)
    return !!product && product !== 'workbuddy'
  })
  const shown = useMemo(() => filterModels(list, filter, sort), [list, filter, sort])
  const pr = probes.data?.probes || {}
  const hit = list.filter((m) => probeFor(pr, m.id)).length

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.models })
    void qc.invalidateQueries({ queryKey: qk.probes })
  }

  return (
    <div className="flex flex-col gap-4">
      <ModelRoutes />
      <HiddenModels />
      <Panel
        title="Model capabilities"
        desc={
          <>
            Catalog of models from enabled accounts; missing prices, reasoning tiers, and output limits show as unknown, and being listed doesn't mean a model is actually usable.
            {list.length > 0 && <> {list.length} models · refreshed degraded cache{hit ? ' · ' + hit + ' with probed limits' : ''}</>}
          </>
        }
        actions={<BusyButton size="sm" variant="secondary" busy={models.isFetching} onPress={refresh}>Refresh</BusyButton>}
        contentClassName="flex flex-col gap-3"
      >
        {!!models.data?.warnings?.length && <div role="status" className="rounded-xl bg-warning/10 p-3 text-sm text-warning">Some catalogs failed to load; the other models are still usable: {models.data.warnings.map((warning, i) => <p key={`${i}:${warning}`} className="break-all">{warning}</p>)}</div>}
        <div className="flex flex-wrap items-center gap-3">
          <SearchField aria-label="Search models" value={filter.q} onChange={(v) => set('q', v)} className="w-full sm:w-72">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder="Search ID / name / vendor / description" />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          {(multiProduct || filter.product) && <TargetSelect compact label="Filter by product" value={filter.product || 'all'} onChange={(v) => set('product', v === 'all' ? undefined : v)} targets={[{ id: 'all', name: 'All products' }, { id: 'workbuddy', name: 'WorkBuddy' }, { id: 'traework', name: 'TraeWork' }, { id: 'traecode', name: 'Trae Code' }, { id: 'qoder', name: 'Qoder' }]} />}
          <ToggleButtonGroup aria-label="Filter by region" size="sm" selectionMode="single" disallowEmptySelection
            selectedKeys={[filter.realm]} onSelectionChange={(k) => set('realm', ([...k][0] as RealmFilter) ?? 'all')}>
            <ToggleButton id="all">All</ToggleButton>
            <ToggleButton id="cn"><ToggleButtonGroup.Separator />China</ToggleButton>
            <ToggleButton id="global"><ToggleButtonGroup.Separator />Global</ToggleButton>
          </ToggleButtonGroup>
          <ToggleButtonGroup aria-label="Filter by capability" size="sm" selectionMode="multiple"
            selectedKeys={filter.caps} onSelectionChange={(k) => set('caps', [...k] as Capability[])}>
            <ToggleButton id="tools">Tool calls</ToggleButton>
            <ToggleButton id="vision"><ToggleButtonGroup.Separator />Vision</ToggleButton>
            <ToggleButton id="reasoning"><ToggleButtonGroup.Separator />Reasoning</ToggleButton>
            <ToggleButton id="default"><ToggleButtonGroup.Separator />Default models</ToggleButton>
          </ToggleButtonGroup>
          <Pick label="Filter by reasoning tier" value={filter.effort} options={EFFORTS} onChange={(v) => set('effort', v)} className="w-32" />
          <Pick label="Filter by price" value={filter.promo} options={PROMOS} onChange={(v) => set('promo', v)} className="w-40" />
          <Pick label="Sort" value={sort} options={SORTS} onChange={setSort} className="w-40" />
          {list.length > 0 && (
            <span className={`text-sm sm:ml-auto ${shown.length !== list.length ? 'text-warning' : 'text-muted'}`}>
              {shown.length !== list.length ? `${shown.length} / ${list.length} models matched` : `${list.length} models`}
            </span>
          )}
          {(filtered || sort !== 'default') && (
            <Button size="sm" variant="ghost" onPress={() => { setFilter(EMPTY_MODEL_FILTER); setSort('default') }}>Reset</Button>
          )}
        </div>
        <Loaded query={models} rows={8}>
          {() => shown.length === 0 ? (
            <Empty title={list.length ? 'No models match the filters' : 'Upstream returned no models'} />
          ) : isDesktop ? (
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Model capabilities" className="min-w-[960px]">
                  <Table.Header>
                    <Table.Column isRowHeader>Model</Table.Column>
                    <Table.Column>Status</Table.Column>
                    <Table.Column>Credit rate</Table.Column>
                    <Table.Column>Default tier</Table.Column>
                    <Table.Column>Supported reasoning tiers</Table.Column>
                    <Table.Column>Context length</Table.Column>
                    <Table.Column>Max output</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {shown.map((m) => (
                      <Table.Row key={m.id} id={m.id}>
                        <Table.Cell><div className="max-w-72"><ModelName m={m} hidden={hidden.has(m.id)} showTarget={multiProduct} /></div></Table.Cell>
                        <Table.Cell><AvailabilityCell av={avail(m)} /></Table.Cell>
                        <Table.Cell><RateCell m={m} /></Table.Cell>
                        <Table.Cell>{m.default_effort ? <Chip size="sm" variant="soft" color="success">{m.default_effort}</Chip> : <span className="text-muted">—</span>}</Table.Cell>
                        <Table.Cell><div className="max-w-56"><Efforts m={m} /></div></Table.Cell>
                        <Table.Cell className="tabular-nums">{ctx(m)}</Table.Cell>
                        <Table.Cell><OutputCell m={m} pr={probeFor(pr, m.id)} /></Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          ) : (
            <div className="flex flex-col gap-3">
              {shown.map((m) => (
                <Card key={m.id} variant="secondary" className="gap-3 p-4">
                  <ModelName m={m} hidden={hidden.has(m.id)} showTarget={multiProduct} />
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                    <dt className="text-muted">Status</dt><dd><AvailabilityCell av={avail(m)} /></dd>
                    <dt className="text-muted">Credit rate</dt><dd><RateCell m={m} /></dd>
                    <dt className="text-muted">Default tier</dt><dd>{m.default_effort || '—'}</dd>
                    <dt className="text-muted">Reasoning tiers</dt><dd><Efforts m={m} /></dd>
                    <dt className="text-muted">Context</dt><dd className="tabular-nums">{ctx(m)}</dd>
                    <dt className="text-muted">Max output</dt><dd><OutputCell m={m} pr={probeFor(pr, m.id)} /></dd>
                  </dl>
                </Card>
              ))}
            </div>
          )}
        </Loaded>
      </Panel>
    </div>
  )
}
