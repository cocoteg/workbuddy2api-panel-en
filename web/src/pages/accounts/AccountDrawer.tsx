// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 账号详情抽屉：展示后端已有、账号表放不下的运维信息——模型级限额台账、成本台账、
// 最早到期批次、连败 / 熔断计数、最近一次请求、上次测活、代理。数据取自总览（随 5 秒轮询实时更新）。
// 账号备注、分组、优先级、不接的模型也在这里改（存在网关的号池状态里，备注各页的账号名都优先用它）。
import { useState, type ReactNode } from 'react'
import {
  Button, Checkbox, CheckboxGroup, Chip, Description, Drawer, FieldError, Input, Label, Separator, Surface, Tag, TagGroup, TextField, toast, useMediaQuery,
} from '@heroui/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { activeRateLimits, creditsText, livenessSummary, NOTE_MAX, rateLimitInfo, type Health } from '../../lib/accounts'
import { acct, post } from '../../lib/api'
import { chargeText } from '../../lib/billing'
import { ago, dateTime, formatLatency, formatRate, formatTokenCount, fmtTok, timeMs, until } from '../../lib/format'
import { toastError } from '../../lib/hooks'
import { qk, useGroups } from '../../lib/queries'
import type { Account, BlockedModel, Overview, ProxyAccount } from '../../lib/types'
import { ModelPatternInput } from '../../components/ModelPatternInput'
import { AccountButtons } from './AccountButtons'
import { HealthChip, RealmChips } from './AccountCells'
import { PriorityField } from './BatchMenu'
import { ExportOneButton } from './ExportBar'
import type { AccountAction } from './useAccountActions'

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="min-w-0 text-right tabular-nums">{children}</span>
    </div>
  )
}

function Section({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col">
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  )
}

const when = (iso?: string) => {
  const t = timeMs(iso)
  return t == null ? '—' : dateTime(t)
}

export function AccountDrawer({ account: a, health, proxy, now, busy, run, onBind, onClose }: {
  account: Account | null
  health: Health | null
  /** 号的代理情况；没绑也没被拦时没有 */
  proxy?: ProxyAccount
  now: number
  busy: string | null
  run: (a: Account, action: AccountAction) => void
  /** 打开绑定代理的弹窗；没用代理池时不给（详情里也不显示代理一节） */
  onBind?: (uid: string) => void
  onClose: () => void
}) {
  const isWide = useMediaQuery('(min-width: 640px)')
  return (
    <Drawer.Backdrop isOpen={!!a} onOpenChange={(v) => { if (!v) onClose() }}>
      <Drawer.Content placement={isWide ? 'right' : 'bottom'}>
        <Drawer.Dialog className={isWide ? 'w-[440px] max-w-full' : 'max-h-[88dvh]'}>
          {isWide ? <Drawer.CloseTrigger /> : <Drawer.Handle />}
          {a && health && <Body a={a} health={health} proxy={proxy} now={now} busy={busy} run={run} onBind={onBind} />}
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  )
}

/** 改总览缓存里这个号的几个字段，不等下一次轮询 */
function usePatchAccount(uid: string) {
  const qc = useQueryClient()
  return (patch: Partial<Account>) =>
    qc.setQueryData<Overview>(qk.overview, (o) => o && { ...o, accounts: (o.accounts || []).map((x) => x.uid === uid ? { ...x, ...patch } : x) })
}

/** 改备注：改完点保存，清空再保存就是去掉备注。存好后直接改总览缓存，不等下一次轮询 */
function NoteEditor({ a }: { a: Account }) {
  const patch = usePatchAccount(a.uid)
  const [value, setValue] = useState(a.note || '')
  const note = value.trim()
  const tooLong = [...note].length > NOTE_MAX
  const save = useMutation({
    mutationFn: () => post<{ note: string }>(acct(a.uid, 'note'), { note }),
    onSuccess: (d) => {
      patch({ note: d.note })
      setValue(d.note)
      toast.success(d.note ? 'Note saved' : 'Note cleared')
    },
    onError: toastError,
  })
  return (
    <div className="flex items-start gap-2">
      <TextField value={value} onChange={setValue} isInvalid={tooLong} autoComplete="off" className="min-w-0 flex-1">
        <Label>Note</Label>
        <Input placeholder="e.g. whose account this is, what it's used for" />
        {tooLong ? <FieldError>Up to {NOTE_MAX} characters</FieldError> : <Description>Shown only in the panel; account names on every page prefer it</Description>}
      </TextField>
      <Button size="sm" variant="secondary" className="mt-6" isDisabled={tooLong || note === (a.note || '')} isPending={save.isPending} onPress={() => save.mutate()}>
        Save
      </Button>
    </div>
  )
}

/** 不接的模型：加一项、点 × 删一项都马上保存（整份发给网关）。上游拒绝后自动加的标出来，删掉就是解除 */
function BlockedModelsEditor({ a }: { a: Account }) {
  const patch = usePatchAccount(a.uid)
  const list = a.blocked_models || []
  const names = list.map((b) => b.model)
  const save = useMutation({
    mutationFn: (models: string[]) => post<{ blocked_models?: BlockedModel[] }>(acct(a.uid, 'blocked_models'), { models }),
    onSuccess: (d) => {
      patch({ blocked_models: d.blocked_models })
      toast.success('Blocked models saved')
    },
    onError: (e) => toastError(e),
  })
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted">
        These models are never routed to this account. When the upstream returns 11158 (this account type can't use the model), it's added automatically, marked “Upstream rejected”, and stays blocked; click × to unblock.
        You can also add manually — matches the model name without the cn: / global: prefix, * wildcard supported.
      </p>
      {list.length > 0 && (
        <TagGroup aria-label="Blocked models" onRemove={(keys) => save.mutate(names.filter((m) => !keys.has(m)))}>
          <TagGroup.List items={list.map((b) => ({ ...b, id: b.model }))}>
            {(b) => (
              <Tag id={b.id} textValue={b.model} className="font-mono">
                {b.model}
                {b.auto && <span className="font-sans text-muted" title={b.reason}>· Upstream rejected</span>}
              </Tag>
            )}
          </TagGroup.List>
        </TagGroup>
      )}
      <ModelPatternInput workbuddyOnly value={names} onChange={(next) => save.mutate(next)} isDisabled={save.isPending} />
    </div>
  )
}

/** 号在哪些分组里：勾上、取消都马上保存（整份发给网关）。还没建分组时提示去账号池页下方建 */
function GroupsEditor({ a }: { a: Account }) {
  const qc = useQueryClient()
  const patch = usePatchAccount(a.uid)
  const groups = useGroups().data ?? []
  const save = useMutation({
    mutationFn: (ids: string[]) => post<{ groups: string[] }>(acct(a.uid, 'groups'), { groups: ids }),
    onSuccess: (d) => {
      patch({ groups: d.groups })
      void qc.invalidateQueries({ queryKey: qk.groups })
      toast.success('Groups saved')
    },
    onError: (e) => toastError(e),
  })
  if (groups.length === 0) return <p className="text-sm text-muted">No groups yet — create one under “Account groups” at the bottom of the account pool page.</p>
  return (
    <CheckboxGroup value={a.groups || []} onChange={(ids) => save.mutate(ids)} isDisabled={save.isPending}>
      <Label>Groups</Label>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {groups.map((g) => (
          <Checkbox key={g.id} value={g.id}>
            <Checkbox.Content>
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              {g.name}
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
      <Description>Client keys limited to a group only use accounts in that group; groups themselves don't affect routing.</Description>
    </CheckboxGroup>
  )
}

/** 改优先级：改完点保存 */
function PriorityEditor({ a }: { a: Account }) {
  const patch = usePatchAccount(a.uid)
  const [value, setValue] = useState(a.priority ?? 0)
  const save = useMutation({
    mutationFn: () => post<{ priority: number }>(acct(a.uid, 'priority'), { priority: value }),
    onSuccess: (d) => {
      patch({ priority: d.priority })
      toast.success('Priority saved')
    },
    onError: (e) => toastError(e),
  })
  return (
    <div className="flex items-start gap-2">
      <PriorityField value={value} onChange={setValue} className="min-w-0 flex-1" />
      <Button size="sm" variant="secondary" className="mt-6" isDisabled={value === (a.priority ?? 0)} isPending={save.isPending} onPress={() => save.mutate()}>
        Save
      </Button>
    </div>
  )
}

function Body({ a, health, proxy, now, busy, run, onBind }: {
  a: Account
  health: Health
  proxy?: ProxyAccount
  now: number
  busy: string | null
  run: (a: Account, action: AccountAction) => void
  onBind?: (uid: string) => void
}) {
  const limited = activeRateLimits(a)
  const costs = (a.model_costs || []).filter((c) => c.model)
  const tu = a.token_usage || {}
  const earliest = timeMs(a.credits_earliest_expiry)
  const breaker = timeMs(a.breaker_until)
  const degrade = timeMs(a.degrade_until)
  const lv = a.last_liveness

  return (
    <>
      <Drawer.Header>
        <Drawer.Heading className="flex flex-wrap items-center gap-2">
          {a.note || a.nickname || 'Unnamed'}
          {a.note && a.nickname && <span className="text-sm font-normal text-muted">{a.nickname}</span>}
          <RealmChips a={a} />
        </Drawer.Heading>
        <p className="select-all break-all font-mono text-xs text-muted">{a.uid}</p>
      </Drawer.Header>
      <Drawer.Body className="flex flex-col gap-5">
        <NoteEditor key={a.uid} a={a} />

        <Section title="Status">
          <Row label="Current"><HealthChip health={health} now={now} /></Row>
          {a.paused && <Row label="Routing paused">{a.enterprise ? 'Not routed; keep-alive / quota refresh continues' : 'Not routed; check-in / activity reporting / keep-alive / balance refresh continues'}</Row>}
          {health.coolEnd != null && <Row label="Recovery time">{dateTime(health.coolEnd)}</Row>}
          {a.reason && <Row label={a.disabled ? 'Disabled reason' : 'Reason'}><span className="break-all">{a.reason}</span></Row>}
          <Row label="Consecutive failures">{a.consecutive_fails}{degrade != null && degrade > now && <span className="text-warning">(demoted until {dateTime(degrade)})</span>}</Row>
          <Row label="Circuit-breaker count">{a.breaker_fails}{breaker != null && breaker > now && <span className="text-warning">(tripped until {dateTime(breaker)})</span>}</Row>
          {!!a.soft_streak && <Row label="Consecutive soft cooldowns">{a.soft_streak} (exponential backoff)</Row>}
          <Row label="In-flight requests">{a.in_flight}</Row>
        </Section>

        {(onBind || proxy) && (
          <>
            <Separator />
            <Section title="Proxy">
              {proxy?.proxy ? (
                <>
                  <Row label="Proxy">{proxy.proxy_name || proxy.proxy}{proxy.manual && <span className="text-muted"> (assigned individually)</span>}</Row>
                  <Row label="Pool">{proxy.pool_name || '—'}</Row>
                  <Row label="Exit"><span className="break-all">{proxy.exit_ip ? proxy.exit_ip + (proxy.exit_geo ? ' · ' + proxy.exit_geo : '') : 'Not detected yet'}</span></Row>
                </>
              ) : proxy?.waiting ? (
                <Row label="Pool">{proxy.pool_name || proxy.pool} (no free slot in the pool, waiting for a proxy)</Row>
              ) : (
                <p className="text-sm text-muted">No proxy bound — using the server's own network (or the global proxy from environment variables).</p>
              )}
              {a.proxy_blocked && <Row label="Now"><span className="break-all text-warning">{a.proxy_blocked}</span></Row>}
              {onBind && (
                <div className="pt-1">
                  <Button size="sm" variant="secondary" onPress={() => onBind(a.uid)}>{proxy?.proxy || proxy?.waiting ? 'Change proxy' : 'Bind proxy'}</Button>
                </div>
              )}
            </Section>
          </>
        )}

        <Separator />
        <Section title="Groups & priority">
          <div className="flex flex-col gap-4">
            <GroupsEditor a={a} />
            <PriorityEditor key={a.uid} a={a} />
          </div>
        </Section>

        <Separator />
        <Section title={`Model rate limits & unavailable${limited.length ? ` (${limited.length})` : ''}`}>
          {limited.length === 0 ? (
            <p className="text-sm text-muted">All models are available.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {limited.map((m) => {
                const info = rateLimitInfo(m, now)
                return (
                  <Surface<'li'> key={m.model} variant="secondary" render={(props) => <li {...props} />} className="rounded-xl px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{info.model}</span>
                      <Chip size="sm" variant="soft" color={info.unavailable ? 'default' : 'warning'}>
                        {info.unavailable ? 'Model unavailable' : 'Rate limited'}
                      </Chip>
                    </div>
                    <div className="text-xs text-muted">{info.detail}</div>
                    {m.reason && <div className="mt-0.5 break-all text-xs text-muted">{m.reason}</div>}
                  </Surface>
                )
              })}
            </ul>
          )}
        </Section>

        <Separator />
        <Section title={`Blocked models${a.blocked_models?.length ? ` (${a.blocked_models.length})` : ''}`}>
          <BlockedModelsEditor a={a} />
        </Section>

        <Separator />
        <Section title="Credits">
          <Row label={a.enterprise ? 'Remaining / allocated quota' : 'Remaining / total'}>{creditsText(a.credits, a.credits_total)}</Row>
          {a.enterprise && <p className="text-xs text-muted">Enterprise quota resets each cycle; unused quota expires. Only this account's allocated quota is shown here — the enterprise pool total is visible to admins only.</p>}
          {earliest != null && earliest > now && (
            <Row label="Earliest expiry">{fmtTok(a.credits_earliest_remaining)} credits · {until(earliest, now)} ({dateTime(earliest)})</Row>
          )}
          {!!a.credits_expiring && <Row label="Expiring soon window">{fmtTok(a.credits_expiring)} credits</Row>}
        </Section>

        <Separator />
        <Section title="Cost ledger">
          {costs.length === 0 ? (
            <p className="text-sm text-muted">No measured unit price yet (no observations in the valid window).</p>
          ) : (
            costs.map((c) => (
              <Row key={c.model} label={<span className="break-all">{c.model}</span>}>
                {c.cost_per_1k <= 0 ? <span className="text-success">Free</span> : chargeText(Number(c.cost_per_1k.toPrecision(4))) + ' credits/1K'}
                <span className="block text-xs text-muted">{c.samples ? c.samples + ' samples · ' : ''}{ago(c.last_seen, now)}</span>
              </Row>
            ))
          )}
        </Section>

        <Separator />
        <Section title="Requests">
          <Row label="Success / failures">{a.success_count || 0} / <span className="text-danger">{a.err_total || 0}</span></Row>
          <Row label="Last success">{ago(a.last_success, now)}</Row>
          <Row label="Last failure">{ago(a.last_err, now)}</Row>
          <Row label="Total requests">{tu.request_count || 0} requests</Row>
          <Row label="Total tokens">{formatTokenCount(tu.total_tokens)} (in {formatTokenCount(tu.prompt_tokens)} · out {formatTokenCount(tu.completion_tokens)})</Row>
          <Row label="Last request">{tu.last_model || '—'} · {formatLatency(tu.last_latency_ms)} · {formatRate(tu.last_tokens_per_second)}</Row>
          <Row label="Last used">{when(tu.last_used_at)}</Row>
        </Section>

        <Separator />
        <Section title="Last liveness check">
          {lv ? (
            <>
              <Row label="Result"><span className={`break-all ${lv.ok ? 'text-success' : 'text-danger'}`}>{livenessSummary(lv)}</span></Row>
              <Row label="Time">{when(lv.at)} ({lv.scheduled ? 'Scheduled check' : 'Manual check'})</Row>
              {lv.model && <Row label="Model"><span className="break-all">{lv.model}</span></Row>}
              {!!lv.credit && <Row label="Credits charged">{chargeText(lv.credit)}</Row>}
              {lv.recovered && <Row label="Recovered">Cooldown, circuit breaker, or gateway auto-disable was cleared after a successful check</Row>}
            </>
          ) : (
            <p className="text-sm text-muted">Not checked yet. Click “Liveness check” below to send this account a minimal chat message.</p>
          )}
        </Section>
      </Drawer.Body>
      <Drawer.Footer>
        <AccountButtons a={a} health={health} busy={busy} run={run} extra={<ExportOneButton uid={a.uid} />} />
      </Drawer.Footer>
    </>
  )
}
