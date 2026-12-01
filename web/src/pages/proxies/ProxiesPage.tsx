// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 代理页（规则见 docs/proxy.md）：统计和提醒 + 代理池（增删改、池内重新均分）+ 代理表（批量导入先预览、
// 导出、全部重测、删掉不可用；每个代理看状态、出口 IP、到期、绑了哪些号，能测、改、删）+ 代理池设置。
// 数据 5 秒一刷：健康检查、查出口 IP 都在后台跑。号绑哪个代理在账号池页多选绑定，或在账号详情里改。
import { useMemo, useState } from 'react'
import { CircleCheck, Globe, ShieldExclamation } from '@gravity-ui/icons'
import {
  Button, Card, Checkbox, Chip, Label, ListBox, SearchField, Select, Table, ToggleButton, ToggleButtonGroup, toast, useMediaQuery, type Selection,
} from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { apiText, post } from '../../lib/api'
import { download, stamp } from '../../lib/credentials'
import { ago, dateTime, fmtLocalDateTime, timeMs, until } from '../../lib/format'
import { toastError, useNow } from '../../lib/hooks'
import { defaultForLabels, exitGeo, filterProxies, loadText, PROXY_FILTERS, proxyStatus, type ProxyFilter } from '../../lib/proxies'
import { qk, useAccountNames, useProxies } from '../../lib/queries'
import type { ProxiesResp, ProxyItem, ProxyPool } from '../../lib/types'
import { Empty, ErrorBox, Loaded } from '../../components/Feedback'
import { FloatingActionBar } from '../../components/FloatingActionBar'
import { Hint } from '../../components/Hint'
import { InfoTip, Panel, Stat } from '../../components/Panel'
import { useConfirm } from '../../components/useConfirm'
import { SelectionCheckbox } from '../accounts/ExportBar'
import { ProxyReminder } from '../accounts/ProxyReminder'
import { ImportProxies } from './ImportProxies'
import { PoolEditor } from './PoolEditor'
import { ProxyEditor } from './ProxyEditor'
import { ProxySettingsPanel } from './ProxySettingsPanel'

export function ProxiesPage() {
  const query = useProxies(5000)
  return (
    <Loaded query={query} rows={6}>
      {(d) => (d ? <Proxies data={d} /> : <ErrorBox title="Proxy pool unavailable" error="This gateway doesn't have a proxy pool installed." />)}
    </Loaded>
  )
}

function Proxies({ data }: { data: ProxiesResp }) {
  const v = data.view
  const qc = useQueryClient()
  const [confirmEl, ask] = useConfirm()
  const [poolEdit, setPoolEdit] = useState<ProxyPool | 'new' | null>(null)
  const [proxyEdit, setProxyEdit] = useState<ProxyItem | null>(null)
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.proxies })
    void qc.invalidateQueries({ queryKey: qk.overview })
  }
  const w = v.warnings
  const usable = v.proxies.filter((p) => p.usable).length
  const bad = v.proxies.filter((p) => p.expired || p.health.state === 'down')

  const deletePool = (p: ProxyPool) => {
    if (p.proxies > 0) {
      toast.danger(`Pool "${p.name}" still has ${p.proxies} proxies; delete them or move them to another pool first`)
      return
    }
    ask({
      title: `Delete pool "${p.name}"?`,
      body: p.accounts ? `${p.accounts} accounts bound to this pool and waiting for a proxy will be unbound.` : 'The pool has no proxies and no accounts.',
      confirmLabel: 'Delete',
      onConfirm: () => void post(`proxy_pools/${encodeURIComponent(p.id)}/delete`).then(() => {
        toast.success(`Pool "${p.name}" deleted`)
        refresh()
      }, (e: unknown) => toastError(e, 'Delete failed: ')),
    })
  }
  const rebalance = (p: ProxyPool) => ask({
    title: `Rebalance pool "${p.name}"?`,
    body: 'Accounts in the pool without an individually assigned proxy are all redistributed to the least-bound proxies. Accounts that switch proxies get a new exit IP — to the provider it looks like a network change, so don\'t do this often without a reason.',
    confirmLabel: 'Rebalance',
    onConfirm: () => void post<{ moved: number }>(`proxy_pools/${encodeURIComponent(p.id)}/rebalance`).then((r) => {
      toast.success(r.moved ? `${r.moved} accounts switched proxies` : 'Already balanced; no accounts need to move')
      refresh()
    }, (e: unknown) => toastError(e, 'Rebalance failed: ')),
  })
  const deleteProxies = (list: ProxyItem[], onDone?: () => void) => {
    const bound = list.reduce((n, p) => n + p.accounts.length, 0)
    const platformBound = list.reduce((n, p) => n + (p.platform_accounts?.length ?? 0), 0)
    ask({
      title: list.length === 1 ? `Delete proxy "${list[0].name}"?` : `Delete ${list.length} proxies?`,
      body: (bound ? `${bound} bound WorkBuddy accounts will rebind to other proxies in the same pool, or wait if no slot is free.` : '') + (platformBound ? `${platformBound} Trae/Qoder accounts will stop outbound traffic and need a proxy re-selected in account settings.` : '') || 'No accounts are bound to these proxies.',
      confirmLabel: 'Delete',
      onConfirm: () => void post<{ deleted: number }>('proxies/delete', { ids: list.map((p) => p.id) }).then((r) => {
        toast.success(`Deleted ${r.deleted} proxies`)
        onDone?.()
        refresh()
      }, (e: unknown) => toastError(e, 'Delete failed: ')),
    })
  }
  const deleteBad = () => {
    const down = bad.filter((p) => !p.expired).length
    const bound = bad.reduce((n, p) => n + p.accounts.length, 0)
    const platformBound = bad.reduce((n, p) => n + (p.platform_accounts?.length ?? 0), 0)
    ask({
      title: `Delete ${bad.length} unavailable proxies?`,
      body: `${down} unreachable, ${bad.length - down} expired (never-tested ones are kept).` +
        (bound ? `${bound} bound WorkBuddy accounts will rebind to usable proxies in the same pool, or wait if no slot is free.` : '') +
        (platformBound ? `${platformBound} Trae/Qoder accounts will stop outbound traffic and need a proxy re-bound.` : ''),
      confirmLabel: 'Delete',
      onConfirm: () => void post<{ deleted: number }>('proxies/delete_unavailable').then((r) => {
        toast.success(`Deleted ${r.deleted} unavailable proxies`)
        refresh()
      }, (e: unknown) => toastError(e, 'Delete failed: ')),
    })
  }
  const testAll = () => void post<{ total: number }>('proxies/test_all').then((r) => {
    toast.success(`Re-testing ${r.total} proxies`, { description: 'Connectivity and exit IP are both tested; results appear in the list as they come in.' })
  }, (e: unknown) => toastError(e))
  const exportAll = async () => {
    setExporting(true)
    try {
      download({ name: `proxies-${stamp(new Date())}.txt`, text: await apiText('proxies/export') }, 'text/plain')
      toast.success(`Exported ${v.proxies.length} proxies`, {
        description: 'The file contains full addresses including passwords — keep it safe. Grouped by pool (lines starting with # are pool names); when importing back, each pool\'s lines go into their own pool.',
        timeout: 8000,
      })
    } catch (e) {
      toastError(e, 'Export failed: ')
    } finally {
      setExporting(false)
    }
  }

  const exit = v.default_exit
  const exitDesc = exit?.ip
    ? `Accounts without a proxy exit via ${exit.ip}${exitGeo(exit) ? ' (' + exitGeo(exit) + ')' : ''}.`
    : 'Accounts without a proxy use the server\'s own network (exit IP not checked yet).'

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="Proxies" value={v.proxies.length} icon={<Globe className="size-4" />} sub={`${v.pools.length} pools`} />
        <Stat label="Usable" value={usable} tone={usable ? 'success' : undefined} icon={<CircleCheck className="size-4" />} />
        <Stat label="Unreachable" value={w.down} tone={w.down ? 'danger' : undefined} icon={w.down ? <ShieldExclamation className="size-4" /> : undefined} />
        <Stat label="Expired" value={w.expired} tone={w.expired ? 'danger' : undefined} />
        <Stat label={`Expiring soon (within ${v.settings.expiry_warn_days} days)`} value={w.expiring} tone={w.expiring ? 'warning' : undefined} />
        <Stat label="Accounts waiting for a proxy" value={w.waiting} tone={w.waiting ? 'warning' : undefined} />
      </div>

      <ProxyReminder warnings={w} link={false} />

      <Panel
        title={
          <span className="flex items-center gap-1">
            Proxy pools
            <InfoTip label="About proxy pools">
              Accounts bind to a pool, and the pool assigns proxies to the least-bound ones; once assigned it stays fixed. An account can also be given a specific proxy, overriding the pool assignment.{'\n'}
              China and Global can each have one default pool: newly logged-in or imported accounts with no pool go into the default pool.{'\n'}
              Max accounts per proxy is set per pool; when full, new accounts wait (no requests) and fill in automatically after adding proxies or raising the limit.{'\n'}
              When a proxy is unreachable, accounts pause outbound traffic without penalty; if it stays unavailable past the configured time and another proxy in the pool works, they rebind to it — never back to a direct connection.
            </InfoTip>
          </span>
        }
        desc="Accounts bind to pools, pools assign proxies. Change an account's pool with multi-select 'Bind proxy' on the account pool page, or in the account details."
        actions={<Button size="sm" variant="secondary" onPress={() => setPoolEdit('new')}>New pool</Button>}
      >
        {v.pools.length === 0 ? (
          <Empty title="No proxy pools yet">Create a pool first (e.g. "China" or "Global"), then import proxies into it.</Empty>
        ) : (
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr))]">
            {v.pools.map((p) => (
              <PoolCard key={p.id} p={p} onEdit={() => setPoolEdit(p)} onRebalance={() => rebalance(p)} onDelete={() => deletePool(p)} />
            ))}
          </div>
        )}
      </Panel>

      <Panel
        title="Proxies"
        desc={exitDesc}
        actions={
          <>
            <Button size="sm" variant="primary" isDisabled={v.pools.length === 0} onPress={() => setImporting(true)}>Import proxies</Button>
            <Button size="sm" variant="secondary" isDisabled={v.proxies.length === 0} isPending={exporting} onPress={() => void exportAll()}>Export</Button>
            <Button size="sm" variant="secondary" isDisabled={v.proxies.length === 0} onPress={testAll}>Re-test all</Button>
            <Button size="sm" variant="secondary" isDisabled={bad.length === 0} onPress={deleteBad}>Delete unavailable{bad.length ? ` (${bad.length})` : ''}</Button>
          </>
        }
        contentClassName="flex flex-col gap-3"
      >
        {v.proxies.length === 0 ? (
          <Empty
            title="No proxies yet"
            action={v.pools.length > 0 && <Button size="sm" variant="secondary" onPress={() => setImporting(true)}>Import proxies</Button>}
          >
            {v.pools.length === 0 ? 'Create a pool above first, then import proxies.' : 'Paste proxies one per line or upload a txt file, preview first, then import; connectivity and exit IP are tested automatically after import.'}
          </Empty>
        ) : (
          <ProxyTable data={data} onEdit={setProxyEdit} onDelete={deleteProxies} />
        )}
      </Panel>

      <ProxySettingsPanel settings={v.settings} accounts={data.accounts} />

      <PoolEditor target={poolEdit} accounts={data.accounts} onClose={() => setPoolEdit(null)} onSaved={refresh} />
      <ProxyEditor target={proxyEdit} pools={v.pools} onClose={() => setProxyEdit(null)} onSaved={refresh} />
      <ImportProxies open={importing} pools={v.pools} onClose={() => setImporting(false)} onDone={refresh} />
      {confirmEl}
    </>
  )
}

function PoolCard({ p, onEdit, onRebalance, onDelete }: { p: ProxyPool; onEdit: () => void; onRebalance: () => void; onDelete: () => void }) {
  return (
    <Card variant="secondary" className="gap-2 p-4 transition-[border-color,box-shadow] duration-200 hover:shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{p.name}</span>
        {defaultForLabels(p).map((l) => <Chip key={l} size="sm" variant="soft" color="accent">{l}</Chip>)}
      </div>
      <div className="text-sm text-muted">
        Proxies {p.proxies}{p.proxies > 0 && `, ${p.usable} usable`} · {p.max_per_proxy ? `max ${p.max_per_proxy} accounts each` : 'no per-proxy account limit'}
      </div>
      <div className="text-sm">
        {p.accounts} accounts bound{p.waiting > 0 && <span className="text-warning">, {p.waiting} waiting for a proxy</span>}
      </div>
      <div className="-mx-1 mt-auto flex flex-wrap gap-1">
        <Button size="sm" variant="ghost" onPress={onEdit}>Edit</Button>
        <Button size="sm" variant="ghost" isDisabled={p.accounts === 0 || p.usable === 0} onPress={onRebalance}>Rebalance</Button>
        <Button size="sm" variant="ghost" className="text-danger" onPress={onDelete}>Delete</Button>
      </div>
    </Card>
  )
}

const SelectBox = ({ label }: { label: string }) => (
  <Checkbox aria-label={label} slot="selection" variant="secondary">
    <Checkbox.Content>
      <Checkbox.Control>
        <Checkbox.Indicator />
      </Checkbox.Control>
    </Checkbox.Content>
  </Checkbox>
)

function ProxyTable({ data, onEdit, onDelete }: {
  data: ProxiesResp
  onEdit: (p: ProxyItem) => void
  onDelete: (list: ProxyItem[], onDone?: () => void) => void
}) {
  const v = data.view
  const qc = useQueryClient()
  const now = useNow(30_000)
  const names = useAccountNames()
  // 窄屏（同请求记录页）：表格换成列表，状态筛选换成下拉框；多选批量操作宽窄屏统一走底部悬浮栏
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const [pool, setPool] = useState('')
  const [filter, setFilter] = useState<ProxyFilter>('all')
  const [q, setQ] = useState('')
  const [testing, setTesting] = useState<string | null>(null)
  const rows = useMemo(() => filterProxies(v.proxies, pool, filter, q), [v.proxies, pool, filter, q])
  const poolOf = (id: string) => v.pools.find((p) => p.id === id)
  // 多选只算当前筛选结果里的代理（同账号池）
  const [selection, setSelection] = useState<Selection>(new Set())
  const selected = selection === 'all' ? rows : rows.filter((p) => selection.has(p.id))
  const toggle = (id: string, on: boolean) => {
    const next = new Set(selection === 'all' ? rows.map((p) => p.id) : selection)
    if (on) next.add(id)
    else next.delete(id)
    setSelection(next)
  }
  const clearSelection = () => setSelection(new Set())
  const selectedActions = (
    <>
      <span className="text-sm text-muted">{selected.length} selected</span>
      <Button size="sm" variant="secondary" className="text-danger" onPress={() => onDelete(selected, clearSelection)}>Delete</Button>
      <Button size="sm" variant="tertiary" onPress={clearSelection}>Clear selection</Button>
    </>
  )

  const test = async (p: ProxyItem) => {
    setTesting(p.id)
    try {
      await post(`proxies/${encodeURIComponent(p.id)}/test`)
      await qc.refetchQueries({ queryKey: qk.proxies })
      const np = qc.getQueryData<ProxiesResp | null>(qk.proxies)?.view.proxies.find((x) => x.id === p.id)
      if (np) {
        const st = proxyStatus(np)
        const title = `"${np.name}" ${st.label}` + (np.health.exit?.ip ? ' · exit ' + np.health.exit.ip : '')
        if (st.color === 'success') toast.success(title)
        else toast.danger(title, st.detail ? { description: st.detail } : undefined)
      }
    } catch (e) {
      toastError(e, 'Test failed: ')
    } finally {
      setTesting(null)
    }
  }
  const actions = (p: ProxyItem) => (
    <>
      <Button size="sm" variant="ghost" isPending={testing === p.id} isDisabled={testing != null && testing !== p.id} onPress={() => void test(p)}>Test</Button>
      <Button size="sm" variant="ghost" onPress={() => onEdit(p)}>Edit</Button>
      <Button size="sm" variant="ghost" className="text-danger" onPress={() => onDelete([p])}>Delete</Button>
    </>
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <SearchField aria-label="Search proxies" value={q} onChange={setQ} className="w-full sm:w-64">
          <SearchField.Group>
            <SearchField.SearchIcon />
            <SearchField.Input placeholder="Search name, address, exit IP" />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
        {v.pools.length > 1 && (
          <Select aria-label="Filter by pool" value={pool || 'all'} onChange={(k) => k != null && setPool(k === 'all' ? '' : String(k))} className="w-40">
            <Label className="sr-only">Pool</Label>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item id="all" textValue="All pools">All pools<ListBox.ItemIndicator /></ListBox.Item>
                {v.pools.map((p) => <ListBox.Item key={p.id} id={p.id} textValue={p.name}>{p.name}<ListBox.ItemIndicator /></ListBox.Item>)}
              </ListBox>
            </Select.Popover>
          </Select>
        )}
        {isDesktop ? (
          <ToggleButtonGroup
            aria-label="Filter by status"
            size="sm"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[filter]}
            onSelectionChange={(keys) => setFilter(([...keys][0] as ProxyFilter) ?? 'all')}
          >
            {PROXY_FILTERS.map((f) => <ToggleButton key={f.id} id={f.id}>{f.label}</ToggleButton>)}
          </ToggleButtonGroup>
        ) : (
          <Select aria-label="Filter by status" value={filter} onChange={(k) => k != null && setFilter(k as ProxyFilter)} className="w-32">
            <Label className="sr-only">Status</Label>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                {PROXY_FILTERS.map((f) => <ListBox.Item key={f.id} id={f.id} textValue={f.label}>{f.label}<ListBox.ItemIndicator /></ListBox.Item>)}
              </ListBox>
            </Select.Popover>
          </Select>
        )}
        {/* 列表没有表头复选框，在这里给「全选」 */}
        {!isDesktop && rows.length > 0 && (
          <SelectionCheckbox
            label="Select all"
            isSelected={selected.length === rows.length}
            isIndeterminate={selected.length > 0 && selected.length < rows.length}
            onChange={(on) => setSelection(on ? new Set(rows.map((p) => p.id)) : new Set())}
          >
            <span className="text-sm">Select all</span>
          </SelectionCheckbox>
        )}
      </div>

      {rows.length === 0 ? (
        <Empty
          title="No proxies match the filters"
          action={<Button size="sm" variant="secondary" onPress={() => { setQ(''); setFilter('all'); setPool('') }}>Clear filters</Button>}
        />
      ) : isDesktop ? (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content
              aria-label="Proxies"
              className="min-w-[1100px]"
              selectionMode="multiple"
              selectedKeys={selection}
              onSelectionChange={setSelection}
              onRowAction={(key) => {
                const p = rows.find((x) => x.id === key)
                if (p) onEdit(p)
              }}
            >
              <Table.Header>
                <Table.Column id="select" className="pe-0"><SelectBox label="Select all" /></Table.Column>
                <Table.Column id="name" isRowHeader className="whitespace-nowrap">Proxy</Table.Column>
                <Table.Column id="pool" className="whitespace-nowrap">Pool</Table.Column>
                <Table.Column id="status" className="whitespace-nowrap">Status</Table.Column>
                <Table.Column id="exit" className="whitespace-nowrap">Exit</Table.Column>
                <Table.Column id="expiry" className="whitespace-nowrap">Expiry</Table.Column>
                <Table.Column id="accounts" className="whitespace-nowrap">Bound accounts</Table.Column>
                <Table.Column id="actions"> </Table.Column>
              </Table.Header>
              <Table.Body>
                {rows.map((p) => (
                  <Table.Row key={p.id} id={p.id} className="cursor-pointer">
                    <Table.Cell className="pe-0"><SelectBox label={'Select ' + p.name} /></Table.Cell>
                    <Table.Cell>
                      <div className="max-w-56 min-w-0">
                        <div className="truncate font-medium">{p.name}</div>
                        <Hint tip={p.url} className="block truncate font-mono text-xs text-muted">{p.url}</Hint>
                      </div>
                    </Table.Cell>
                    <Table.Cell className="whitespace-nowrap">{poolOf(p.pool)?.name ?? '—'}</Table.Cell>
                    <Table.Cell><StatusCell p={p} now={now} /></Table.Cell>
                    <Table.Cell><ExitCell p={p} now={now} /></Table.Cell>
                    <Table.Cell><ExpiryCell p={p} now={now} /></Table.Cell>
                    <Table.Cell><AccountsCell p={p} pool={poolOf(p.pool)} names={names.name} /></Table.Cell>
                    <Table.Cell><div className="flex justify-end gap-1">{actions(p)}</div></Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-separator">
            {rows.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 py-3 text-sm">
                <div className="flex items-start gap-2">
                  <SelectionCheckbox label={'Select ' + p.name} isSelected={selection === 'all' || selection.has(p.id)} onChange={(on) => toggle(p.id, on)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium">{p.name}</span>
                      <span className="text-xs text-muted">{poolOf(p.pool)?.name ?? '—'}</span>
                    </div>
                    <div className="break-all font-mono text-xs text-muted">{p.url}</div>
                  </div>
                </div>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 ps-7">
                  <dt className="text-xs leading-6 text-muted">Status</dt>
                  <dd><StatusCell p={p} now={now} /></dd>
                  <dt className="text-xs leading-6 text-muted">Exit</dt>
                  <dd><ExitCell p={p} now={now} /></dd>
                  {p.expires_at && (
                    <>
                      <dt className="text-xs leading-6 text-muted">Expiry</dt>
                      <dd><ExpiryCell p={p} now={now} /></dd>
                    </>
                  )}
                  <dt className="text-xs leading-6 text-muted">Bound accounts</dt>
                  <dd><AccountsCell p={p} pool={poolOf(p.pool)} names={names.name} /></dd>
                </dl>
                <div className="flex gap-1 ps-6">{actions(p)}</div>
              </li>
            ))}
          </ul>
        </>
      )}
      <FloatingActionBar open={selected.length > 0} ariaLabel="Proxy bulk actions">
        {selectedActions}
      </FloatingActionBar>
    </>
  )
}

function AccountsCell({ p, pool, names }: { p: ProxyItem; pool?: ProxyPool; names: (uid: string) => string }) {
  return (
    <div className="flex max-w-48 flex-col items-start gap-1">
      <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
        {loadText(p, pool)}
        {p.over ? <Chip size="sm" variant="soft" color="warning">Over limit</Chip> : p.full && <Chip size="sm" variant="soft">Full</Chip>}
      </span>
      {p.accounts.length > 0 && (
        <Hint tip={p.accounts.map((uid) => names(uid)).join('\n')} className="line-clamp-2 text-xs text-muted">
          {p.accounts.map((uid) => names(uid)).join(', ')}
        </Hint>
      )}
      {!!p.platform_accounts?.length && <Hint tip={p.platform_accounts.map((uid) => names(uid)).join('\n')} className="text-xs text-muted">Platform-bound {p.platform_accounts.length}: {p.platform_accounts.map((uid) => names(uid)).join(', ')}</Hint>}
    </div>
  )
}

function StatusCell({ p, now }: { p: ProxyItem; now: number }) {
  const st = proxyStatus(p)
  const down = timeMs(p.health.down_since)
  return (
    <div className="flex max-w-48 flex-col items-start gap-1">
      <Chip size="sm" variant="soft" color={st.color}>{st.label}</Chip>
      {!p.expired && p.health.state === 'down' && down != null && <span className="text-xs text-muted">since {fmtLocalDateTime(down)}</span>}
      {st.detail && <Hint tip={st.detail} className="line-clamp-2 wrap-anywhere text-xs text-danger">{st.detail}</Hint>}
      {p.health.checked_at && timeMs(p.health.checked_at) != null && <span className="text-xs text-muted">tested {ago(p.health.checked_at, now)}</span>}
    </div>
  )
}

function ExitCell({ p, now }: { p: ProxyItem; now: number }) {
  const e = p.health.exit
  const geo = exitGeo(e)
  const changed = timeMs(p.health.exit_changed_at)
  return (
    <div className="flex max-w-56 flex-col items-start gap-1">
      {e?.ip ? <span className="font-mono text-sm">{e.ip}</span> : <span className="text-muted">Not checked yet</span>}
      {geo && <span className="text-xs text-muted">{geo}</span>}
      {e?.error && <Hint tip={e.error} className="line-clamp-1 wrap-anywhere text-xs text-danger">Not found this time: {e.error}</Hint>}
      {(!!p.dup_exit?.length || p.same_as_default || p.exit_changed) && (
        <div className="flex flex-wrap gap-1">
          {!!p.dup_exit?.length && (
            <Hint tip={`Same exit IP as "${p.dup_exit.join('" and "')}": these proxies are actually the same exit, so the provider sees their accounts as coming from one IP.`}>
              <Chip size="sm" variant="soft" color="warning">Duplicate exit</Chip>
            </Hint>
          )}
          {p.same_as_default && (
            <Hint tip="Same exit IP as accounts without a proxy (the server's own IP) — this proxy may not be doing anything.">
              <Chip size="sm" variant="soft" color="danger">Same IP as server</Chip>
            </Hint>
          )}
          {p.exit_changed && (
            <Hint tip={`Exit IP changed in the last 24 hours${p.health.prev_exit_ip ? ' (previous ' + p.health.prev_exit_ip + ')' : ''}${changed != null ? ', changed ' + ago(p.health.exit_changed_at, now) : ''}: a dynamic-IP proxy, so bound accounts' exits change with it.`}>
              <Chip size="sm" variant="soft">IP changed</Chip>
            </Hint>
          )}
        </div>
      )}
    </div>
  )
}

function ExpiryCell({ p, now }: { p: ProxyItem; now: number }) {
  const t = timeMs(p.expires_at)
  if (t == null) return <span className="text-muted">—</span>
  return (
    <Hint tip={dateTime(t)} className="flex flex-col items-start gap-1">
      <span className="whitespace-nowrap tabular-nums">{fmtLocalDateTime(t)}</span>
      {p.expired ? <Chip size="sm" variant="soft" color="danger">Expired</Chip>
        : p.expiring ? <Chip size="sm" variant="soft" color="warning">Expires {until(t, now)}</Chip>
        : <span className="text-xs text-muted">Expires {until(t, now)}</span>}
    </Hint>
  )
}
