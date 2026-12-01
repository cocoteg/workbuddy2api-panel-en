// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 添加账号：先选产品与地区，再使用对应的授权或导入表单。
// 建过代理池时两种方式都能选池：登录请求走池里分到的代理，新号绑在它上面；导入的号放进选的池（规则见 docs/proxy.md）。
import { useEffect, useState } from 'react'
import { ArrowUpRightFromSquare, Copy } from '@gravity-ui/icons'
import {
  Alert, Button, Description, Label, ListBox, Modal, Select, Spinner, Tabs, toast, Typography,
} from '@heroui/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { creditsText } from '../lib/accounts'
import { api, errorMessage, post, upload } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { defaultPoolOf, poolSummary } from '../lib/proxies'
import { qk, useProxies } from '../lib/queries'
import { TARGETS } from '../lib/targets'
import type { ImportResp, LoginPoll, LoginStart } from '../lib/types'
import { BusyButton } from './Feedback'
import { FileDropZone } from './FileDropZone'
import { ProviderAccountForm } from './ProviderAccountForm'
import { TargetSelect } from './TargetSelect'

/** 选池的两个特殊项：默认池（发给网关是空串）、不绑代理（同 internal/proxies 的 NoPool） */
const DEFAULT_POOL = 'default'
const NO_POOL = '-'
const poolParam = (v: string) => (v === DEFAULT_POOL ? '' : v)

/**
 * 登录、导入账号时选代理池：默认池 / 某个池 / 不绑代理。没建过池时不显示。
 * realm 是登录的版本（默认池按它找）；导入时不给，各号按自己的版本放进默认池。
 */
function PoolPicker({ value, onChange, realm, description }: { value: string; onChange: (v: string) => void; realm?: string; description: string }) {
  const query = useProxies()
  const view = query.data?.view
  if (!view || view.pools.length === 0) return null
  const def = realm ? defaultPoolOf(view.pools, realm) : undefined
  const required = view.settings.require_bound
  const defaultLabel = !realm ? 'Default pool for each realm' : def ? `Default pool "${def.name}"` : required ? 'Default pool (not set for this realm — pick a pool)' : 'Default pool (not set for this realm — no proxy bound)'
  return (
    <Select value={value} onChange={(k) => k != null && onChange(String(k))}>
      <Label>Proxy pool</Label>
      <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
      <Select.Popover>
        <ListBox>
          <ListBox.Item id={DEFAULT_POOL} textValue={defaultLabel}>{defaultLabel}<ListBox.ItemIndicator /></ListBox.Item>
          {view.pools.map((p) => (
            <ListBox.Item key={p.id} id={p.id} textValue={p.name}>
              <div className="flex flex-col">
                <Label>{p.name}</Label>
                <Description>{poolSummary(p)}</Description>
              </div>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
          <ListBox.Item id={NO_POOL} textValue="No proxy" isDisabled={required}>
            {required ? 'No proxy (“account-bound proxy only” is on, cannot select)' : 'No proxy'}
            <ListBox.ItemIndicator />
          </ListBox.Item>
        </ListBox>
      </Select.Popover>
      <Description>{description}</Description>
    </Select>
  )
}

/** 登录完成后要告诉用户的代理情况和签到结果；没有返回空数组 */
function loginNotes(d: LoginPoll): string[] {
  const p = d.proxy
  const proxy = d.proxy_kept
    ? (p?.proxy_name ? `Already in the account pool, keeping its proxy "${p.proxy_name}"` : p?.pool ? `Already in the account pool, keeping its pool "${p.pool_name || p.pool}"` : '')
    : p?.proxy_name ? `Bound to proxy "${p.proxy_name}" (pool "${p.pool_name || p.pool}")`
    : p?.waiting ? `Waiting for a proxy: pool "${p.pool_name || p.pool}" has no free slots — one will be assigned automatically once a proxy is added or the limit is raised`
    : ''
  return [proxy, d.checkin_message].filter((s): s is string => !!s)
}

export function AddAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal.Backdrop isOpen={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="md" placement="auto">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Add account</Modal.Heading>
          </Modal.Header>
          {/* 每次打开都是新的一轮：关闭时卸载内容，登录轮询随之停止 */}
          {open && <AddAccountBody onClose={onClose} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function AddAccountBody({ onClose }: { onClose: () => void }) {
  const [target, setTarget] = useState('workbuddy:cn')
  return (
    <Modal.Body className="flex flex-col gap-4">
      <TargetSelect label="Product & region" value={target} onChange={setTarget} targets={TARGETS} />
      {target.startsWith('workbuddy:') ? <Tabs key={target}>
        <Tabs.ListContainer>
          <Tabs.List aria-label="Add method">
            <Tabs.Tab id="login">Browser sign-in<Tabs.Indicator /></Tabs.Tab>
            <Tabs.Tab id="import">Import JSON<Tabs.Indicator /></Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel id="login" className="pt-4"><LoginPanel realm={target === 'workbuddy:global' ? 'global' : 'cn'} onClose={onClose} /></Tabs.Panel>
        <Tabs.Panel id="import" className="pt-4"><ImportPanel /></Tabs.Panel>
      </Tabs> : <>
        <p className="text-sm text-muted">This is an experimental integration; tested coverage per channel and model is in the multi-platform doc (docs/multi-platform.md). Added accounts are managed in the "Account Pool".</p>
        <ProviderAccountForm key={target} target={target} />
      </>}
    </Modal.Body>
  )
}

function LoginPanel({ realm, onClose }: { realm: string; onClose: () => void }) {
  const qc = useQueryClient()
  const [pool, setPool] = useState(DEFAULT_POOL)
  const [session, setSession] = useState<LoginStart | null>(null)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState('')

  // 授权完成前每 3 秒查一次；完成或出错后停
  const poll = useQuery({
    queryKey: ['login-poll', session?.state],
    queryFn: () => api<LoginPoll>('login/poll?state=' + encodeURIComponent(session!.state)),
    enabled: !!session,
    retry: false,
    refetchInterval: (q) => (q.state.data?.done || q.state.error ? false : 3000),
  })
  const done = poll.data?.done ? poll.data : null
  const notes = done ? loginNotes(done) : []

  // 登录完成后自动关；有代理、签到的说明要看时不自动关
  const autoClose = !!done && notes.length === 0
  useEffect(() => {
    if (!done) return
    void qc.invalidateQueries({ queryKey: qk.overview })
    void qc.invalidateQueries({ queryKey: qk.proxies })
    if (!autoClose) return
    const t = setTimeout(onClose, 1600)
    return () => clearTimeout(t)
  }, [done, autoClose, qc, onClose])

  const start = async () => {
    setStarting(true)
    setStartError('')
    try {
      setSession(await post<LoginStart>('login/start', { realm, pool: poolParam(pool) }))
    } catch (e) {
      setStartError(errorMessage(e))
    } finally {
      setStarting(false)
    }
  }

  if (done) {
    const credits = done.credits != null && done.credits >= 0 ? ' · Credits ' + creditsText(done.credits, done.credits_total) : ''
    return (
      <Alert status="success">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Added {done.nickname || done.uid}{done.realm === 'global' ? ' (Global)' : ''}</Alert.Title>
          <Alert.Description>
            Account loaded into the pool{credits}
            {notes.map((n) => <span key={n} className="block break-all">{n}</span>)}
          </Alert.Description>
        </Alert.Content>
      </Alert>
    )
  }

  if (session) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm">Open the following link in your browser and sign in:</p>
        <Typography.Code className="select-all break-all rounded-xl bg-surface-secondary px-3 py-2.5 text-xs text-accent">{session.url}</Typography.Code>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onPress={() => window.open(session.url, '_blank', 'noopener')}>
            <ArrowUpRightFromSquare />Open in browser
          </Button>
          <Button variant="secondary" onPress={() => copyText(session.url).then(() => toast.success('Link copied'), () => toast.danger('Copy failed — please select and copy manually'))}>
            <Copy />Copy link
          </Button>
        </div>
        {poll.error ? (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Authorization failed</Alert.Title>
              <Alert.Description>{errorMessage(poll.error)} (close and add again)</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted"><Spinner size="sm" />Waiting for authorization to finish, detecting automatically…</p>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {realm === 'global' && <p className="text-sm text-muted">After signing in to the Global edition, the gateway automatically completes region registration, activation, and trial credit claiming — no manual steps needed.</p>}
      <PoolPicker
        value={pool}
        onChange={setPool}
        realm={realm}
        description="The sign-in request goes through the proxy assigned from the pool; after a successful sign-in the new account is bound to it. Accounts already in the pool keep their existing binding."
      />
      {startError && <p className="text-sm text-danger">{startError}</p>}
      <div>
        <BusyButton variant="primary" busy={starting} onPress={() => void start()}>Get authorization link</BusyButton>
      </div>
    </div>
  )
}

function ImportPanel() {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [pool, setPool] = useState(DEFAULT_POOL)
  const [result, setResult] = useState<ImportResp | null>(null)
  const [error, setError] = useState('')

  const onFile = async (file: File) => {
    setBusy(true)
    setResult(null)
    setError('')
    const fd = new FormData()
    fd.append('file', file)
    fd.append('proxy_pool', poolParam(pool))
    try {
      setResult(await upload<ImportResp>('import', fd))
      void qc.invalidateQueries({ queryKey: qk.overview })
      void qc.invalidateQueries({ queryKey: qk.proxies })
    } catch (e) {
      setError('Import failed: ' + errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const errors = result?.errors ?? []
  const notes = result?.notes ?? []
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">Choose a JSON file from the Account Pool’s “Export credentials” (single or batch), or an account array exported by cockpit tools. Files exported by the gateway keep enterprise/global info as-is; cockpit tools files don’t have it, so the edition is guessed from the domain.</p>
      <PoolPicker
        value={pool}
        onChange={setPool}
        description={pool === DEFAULT_POOL
          ? 'Credentials that include a proxy follow the credential (gateway exports include proxy_url); accounts already in the pool keep their binding, the rest go into each realm’s default pool.'
          : pool === NO_POOL ? 'Not placed in a pool; credentials that include a proxy are still recognized, and accounts already in the pool keep their binding.' : 'Accounts go into this pool; credentials that include a proxy get that proxy assigned individually (new proxies are also created in this pool).'}
      />
      <FileDropZone
        accept=".json,application/json"
        title="Drop a JSON credential file here"
        hint="Supports single/batch files exported by the gateway or cockpit tools account arrays"
        buttonLabel="Choose JSON file"
        busy={busy}
        onFile={onFile}
      />
      {error && <p className="text-sm text-danger">{error}</p>}
      {result && (
        <Alert status={errors.length || notes.length ? 'warning' : 'success'}>
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>
              Import complete: {result.imported} succeeded{result.skipped ? ', skipped ' + result.skipped : ''}
              {errors.length ? ', ' + errors.length + ' failed' : ''}
            </Alert.Title>
            {(errors.length > 0 || notes.length > 0) && (
              <Alert.Description>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                  {errors.map((e, i) => <li key={'e' + i} className="break-all">{e}</li>)}
                  {notes.map((n, i) => <li key={'n' + i} className="break-all">{n}</li>)}
                </ul>
              </Alert.Description>
            )}
          </Alert.Content>
        </Alert>
      )}
    </div>
  )
}
