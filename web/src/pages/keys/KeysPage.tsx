// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 密钥：给别人用的Client keys，只能调 /v1/*，登不了面板。每个密钥可以设到期时间、每天和总量的用量上限、
// 模型白名单、只用哪些账号分组的号，列表里看今天和累计用量。管理员密钥是配置页的 api_key，不受这些限制。
// 网关把密钥存在 data/api_keys.json（0600，含原文），面板只认管理员密钥，所以这里能随时复制原文。
import { useState } from 'react'
import { ArrowsRotateRight, Copy, Ellipsis, Eye, EyeSlash, Pencil, Plus, TrashBin } from '@gravity-ui/icons'
import { Alert, Button, Chip, Dropdown, Label, Meter, Surface, toast, Typography } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { post } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { ago, fmtCredit, fmtLocalDateTime, fmtTok, timeMs, until } from '../../lib/format'
import { toastError } from '../../lib/hooks'
import { KEY_STATUS, fmtLimit, keyFormFrom, keyInput, keyStatus, limitRows, maskSecret } from '../../lib/keys'
import { qk, useGroups, useHasProviderData, useKeys } from '../../lib/queries'
import { WORKBUDDY_TARGETS, targetName } from '../../lib/targets'
import type { ApiKey, KeyLimits, KeysResp, KeyUsage } from '../../lib/types'
import { Empty, Loaded } from '../../components/Feedback'
import { InfoTip, Panel } from '../../components/Panel'
import { useConfirm } from '../../components/useConfirm'
import { KeyEditor, KeyUsageGuide } from './KeyEditor'

export function KeysPage() {
  const query = useKeys(10_000)
  const [editing, setEditing] = useState<ApiKey | 'new' | null>(null)
  const [shown, setShown] = useState<ApiKey | null>(null)
  const count = query.data?.keys?.length ?? 0
  return (
    <>
      <Panel
        title={
          <span className="flex items-center gap-1">
            Client keys
            <InfoTip label="About keys">
              {'Client keys can only call /v1/* (the OpenAI, Claude Code, and Codex endpoints plus the model list) — they cannot open the panel.\n' +
                'Once a client key exists, /v1/* requires a valid key, even if the admin key is empty.\n' +
                'Usage limits reset daily at 00:00 Beijing time. Request counts only include successful requests (no accounts available or upstream errors don’t count); tokens and credits are counted after the upstream reply, so concurrent requests may slightly exceed the limit.\n' +
                'The model allowlist matches the model name after model-route rewriting — the name actually sent upstream — and only supports the * wildcard.\n' +
                'Keys restricted to account groups only use accounts in those groups; if none of them can serve the request, it returns 503 instead of borrowing another account.'}
            </InfoTip>
          </span>
        }
        desc={count ? `${count} keys · usage refreshes every 10s` : undefined}
        actions={<Button size="sm" onPress={() => setEditing('new')}><Plus />New key</Button>}
        contentClassName="flex flex-col gap-3"
      >
        <Loaded query={query} rows={3}>
          {(d) => (
            <>
              <AuthNotice d={d} />
              {(d.keys || []).length === 0 ? (
                <Empty title="No client keys yet" action={<Button size="sm" onPress={() => setEditing('new')}><Plus />New key</Button>}>
                  Create a key to share with others: you can limit its expiry, daily and total usage, and which models it can use. Usage is tracked separately.
                </Empty>
              ) : (
                <ul className="flex flex-col gap-3">
                  {(d.keys || []).map((k) => <KeyRow key={k.id} k={k} onEdit={() => setEditing(k)} onShowGuide={() => setShown(k)} />)}
                </ul>
              )}
            </>
          )}
        </Loaded>
      </Panel>
      <KeyEditor
        target={editing}
        onClose={() => setEditing(null)}
        onCreated={(k) => {
          setEditing(null)
          setShown(k)
        }}
      />
      <KeyUsageGuide k={shown} onClose={() => setShown(null)} />
    </>
  )
}

/** 鉴权状态提示：管理员密钥没设时面板谁都能打开，能看到密钥原文 */
function AuthNotice({ d }: { d: KeysResp }) {
  if (d.admin_key_set) return null
  const has = (d.keys || []).length > 0
  return (
    <Alert status={has ? 'danger' : 'warning'}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{has ? 'Admin key not set: the panel opens without login, and anyone can see the key secrets here' : 'Auth is off right now: anyone can call /v1/*'}</Alert.Title>
        <Alert.Description>
          {has
            ? '/v1/* already requires a key, but the panel is still open.'
            : 'After the first client key is created, /v1/* requires a valid key; the panel only requires login once an admin key is set.'}
          Go to the <Link to="/config" className="mx-0.5 underline">Settings</Link> page to set api_key (the admin key).
        </Alert.Description>
      </Alert.Content>
    </Alert>
  )
}

function KeyRow({ k, onEdit, onShowGuide }: { k: ApiKey; onEdit: () => void; onShowGuide: () => void }) {
  const qc = useQueryClient()
  const [confirmEl, ask] = useConfirm()
  const [reveal, setReveal] = useState(false)
  const status = KEY_STATUS[keyStatus(k)]
  const groups = useGroups().data
  const hasProvider = useHasProviderData()
  const groupName = (id: string) => groups?.find((g) => g.id === id)?.name ?? id
  const allowedTargets = k.allowed_targets?.length ? k.allowed_targets : WORKBUDDY_TARGETS
  const customTargets = !!k.default_target || allowedTargets.length !== WORKBUDDY_TARGETS.length || !WORKBUDDY_TARGETS.every((t) => allowedTargets.includes(t))

  const run = async (path: string, body: unknown, done: string) => {
    try {
      await post(path, body)
      toast.success(done)
    } catch (e) {
      toastError(e)
    } finally {
      void qc.invalidateQueries({ queryKey: qk.keys })
      if (k.groups?.length) void qc.invalidateQueries({ queryKey: qk.groups })
    }
  }
  const base = 'keys/' + encodeURIComponent(k.id)
  const toggle = () => run(base, { ...keyInput(keyFormFrom(k)), enabled: !k.enabled }, k.enabled ? `Disabled "${k.name}"` : `Enabled "${k.name}"`)
  const regenerate = () => ask({
    title: `Regenerate the key for "${k.name}"?`,
    body: 'The old key stops working immediately, and clients using it must switch to the new key. Usage, limits, and the allowlist stay the same.',
    confirmLabel: 'Regenerate',
    onConfirm: () => void run(base + '/regenerate', undefined, 'Regenerated — remember to send the new key to whoever uses it'),
  })
  const remove = () => ask({
    title: `Delete "${k.name}"?`,
    body: 'Requests using this key will be rejected immediately. Its historical usage stays on the Usage page, shown as "Deleted key".',
    confirmLabel: 'Delete',
    onConfirm: () => void run(base + '/delete', undefined, `Deleted "${k.name}"`),
  })
  const copy = () => copyText(k.secret).then(() => toast.success('Key copied'), (e: unknown) => toastError(e, 'Copy failed:'))

  const expMs = timeMs(k.expires_at)
  return (
    <Surface<'li'> variant="secondary" render={(props) => <li {...props} />} className="flex flex-col gap-3 rounded-2xl p-3">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium break-all">{k.name}</span>
            <Chip size="sm" variant="soft" color={status.color}>{status.label}</Chip>
          </div>
          {k.note && <p className="text-sm whitespace-pre-line text-muted">{k.note}</p>}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button size="sm" variant="ghost" onPress={onShowGuide}>How to connect</Button>
          <Button size="sm" variant="ghost" onPress={onEdit}><Pencil />Edit</Button>
          <Dropdown>
            <Button isIconOnly size="sm" variant="ghost" aria-label={`More actions for "${k.name}"`}><Ellipsis /></Button>
            <Dropdown.Popover placement="bottom end">
              <Dropdown.Menu
                onAction={(id) => {
                  if (id === 'toggle') void toggle()
                  else if (id === 'regenerate') regenerate()
                  else if (id === 'delete') remove()
                }}
              >
                <Dropdown.Item id="toggle" textValue={k.enabled ? 'Disable' : 'Enable'}>
                  <Label>{k.enabled ? 'Disable' : 'Enable'}</Label>
                </Dropdown.Item>
                <Dropdown.Item id="regenerate" textValue="Regenerate key">
                  <ArrowsRotateRight className="size-4 shrink-0 text-muted" />
                  <Label>Regenerate key</Label>
                </Dropdown.Item>
                <Dropdown.Item id="delete" textValue="Delete" variant="danger">
                  <TrashBin className="size-4 shrink-0 text-danger" />
                  <Label>Delete</Label>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </div>
      </div>

      <div className="flex min-w-0 items-center gap-1">
        <Typography.Code className="min-w-0 truncate rounded-lg bg-surface px-2 py-1 select-all">{reveal ? k.secret : maskSecret(k.secret)}</Typography.Code>
        <Button isIconOnly size="sm" variant="ghost" aria-label={reveal ? 'Hide key' : 'Show key'} onPress={() => setReveal((v) => !v)}>
          {reveal ? <EyeSlash /> : <Eye />}
        </Button>
        <Button isIconOnly size="sm" variant="ghost" aria-label="Copy key" onPress={() => void copy()}><Copy /></Button>
      </div>

      <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <UsageBlock title="Today" usage={k.today} limit={k.daily_limit} />
        <UsageBlock title="Total" usage={k.used} limit={k.total_limit} />
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted">Time</span>
          <span>Expires: {expMs == null ? 'Never' : <>{fmtLocalDateTime(expMs)} <span className={k.expired ? 'text-warning' : 'text-muted'}>（{until(expMs)}）</span></>}</span>
          <span className="text-muted">Last used: {ago(k.last_used_at) === '—' ? 'Never used' : ago(k.last_used_at)}</span>
          <span className="text-muted">Created {fmtLocalDateTime(timeMs(k.created_at) ?? 0)}</span>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted">Model allowlist</span>
          {(k.models || []).length ? (
            <div className="flex flex-wrap gap-1">
              {k.models!.map((m) => <Chip key={m} size="sm" variant="secondary" className="font-mono">{m}</Chip>)}
            </div>
          ) : <span className="text-muted">Unlimited</span>}
          {(k.groups || []).length > 0 && (
            <>
              <span className="mt-1 text-xs text-muted">Only accounts in these groups</span>
              <div className="flex flex-wrap gap-1">
                {k.groups!.map((id) => <Chip key={id} size="sm" variant="secondary">{groupName(id)}</Chip>)}
              </div>
            </>
          )}
          {(hasProvider || customTargets) && (
            <>
              <span className="mt-1 text-xs text-muted">
                Allowed upstreams{k.default_target ? ` · Default ${targetName(k.default_target)}` : ''}
              </span>
              <div className="flex flex-wrap gap-1">
                {allowedTargets.map((t) => (
                  <Chip key={t} size="sm" variant="secondary" color={t === k.default_target ? 'accent' : 'default'}>
                    {targetName(t)}
                  </Chip>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      {confirmEl}
    </Surface>
  )
}

/** 一段时间的用量：三项数字，设了上限的项另画一条占用条 */
function UsageBlock({ title, usage, limit }: { title: string; usage: KeyUsage; limit: KeyLimits }) {
  const rows = limitRows(limit, usage)
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{title}{rows.length ? '' : ' · Unlimited'}</span>
      <span className="tabular-nums">
        {fmtTok(usage.requests)} requests · {fmtTok(usage.tokens)} tokens · {fmtCredit(usage.credits)} credits
      </span>
      {rows.map((r) => (
        <Meter
          key={r.kind}
          size="sm"
          value={r.pct}
          color={r.full ? 'danger' : r.pct >= 80 ? 'warning' : 'accent'}
          valueLabel={`${fmtLimit(r.kind, r.used)} / ${fmtLimit(r.kind, r.limit)}`}
          aria-label={`${title} ${r.label} limit`}
        >
          <Label className="text-xs text-muted">{r.label}{r.full ? ' (limit reached)' : ''}</Label>
          <Meter.Output className="text-xs tabular-nums" />
          <Meter.Track><Meter.Fill /></Meter.Track>
        </Meter>
      ))}
    </div>
  )
}
