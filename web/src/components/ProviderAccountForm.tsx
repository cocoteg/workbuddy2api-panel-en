// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

import { useState } from 'react'
import { ArrowUpRightFromSquare, Copy } from '@gravity-ui/icons'
import { Button, Description, Input, Label, ListBox, Select, Tabs, TextArea, TextField, toast, Typography } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { post } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { toastError } from '../lib/hooks'
import { qk, useProxies } from '../lib/queries'
import { targetName } from '../lib/targets'
import { BusyButton } from './Feedback'

interface Login { state: string; url: string; target: string; pending: boolean; account_id?: string; local_callback?: boolean }

/** 顶栏添加账号弹窗中的授权、凭证导入表单；切换目标时由父组件重置。 */
export function ProviderAccountForm({ target }: { target: string }) {
  const qc = useQueryClient()
  const proxyView = useProxies().data?.view
  const proxies = proxyView?.proxies ?? []
  const requireBound = !!proxyView?.settings.require_bound
  const [credential, setCredential] = useState('')
  const [name, setName] = useState('')
  const [proxyID, setProxyID] = useState('')
  const [login, setLogin] = useState<Login | null>(null)
  const [callback, setCallback] = useState('')
  const [busy, setBusy] = useState(false)
  const invalidateMutated = () => {
    void qc.invalidateQueries({ queryKey: qk.providers })
    void qc.invalidateQueries({ queryKey: qk.models })
    void qc.invalidateQueries({ queryKey: qk.groups })
    void qc.invalidateQueries({ queryKey: qk.proxies })
  }
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  const importAccount = () => run(async () => {
    const value: unknown = target.startsWith('qoder:') && !credential.trim().startsWith('[') && !credential.trim().startsWith('{') ? { pat: credential.trim() } : JSON.parse(credential)
    const items = Array.isArray(value) ? value : [value]
    if (!items.length) throw new Error('The import file contains no accounts')
    let imported = 0
    const errors: string[] = []
    for (const [index, item] of items.entries()) {
      try {
        if (item == null || typeof item !== 'object' || Array.isArray(item)) throw new Error('Must be a credential or exported record object')
        const record = item as Record<string, unknown>
        await post('providers/import', record.credential ? record : { target, name, proxy_id: proxyID, credential: record })
        imported++
      } catch (e) { errors.push(`Item ${index + 1}: ${e instanceof Error ? e.message : String(e)}`) }
    }
    if (imported > 0) invalidateMutated()
    if (errors.length) toast.warning(`Imported ${imported} channels, ${errors.length} failed`, { description: errors.join('; '), timeout: 8000 })
    else { setCredential(''); toast.success(`Imported ${imported} channels — view them in "Account Pool"`) }
  })
  const complete = () => run(async () => {
    if (!login) return
    const result = await post<Login>('providers/login/complete', { state: login.state, callback })
    if (result.pending) {
      toast.info('Authorization is not finished yet — complete it in the browser, then check again')
    } else {
      invalidateMutated()
      setLogin(null)
      setCallback('')
      toast.success('Authorization succeeded, account saved')
    }
  })
  const defaultProxyLabel = requireBound ? 'Default route (with “account-bound proxy only” on, you must pick a proxy)' : 'Default route'
  const proxyPicker = (
    <Select value={proxyID || 'default'} onChange={(v) => { if (v != null) setProxyID(v === 'default' ? '' : String(v)) }}>
      <Label>Account outbound proxy (kept after login)</Label>
      <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
      <Select.Popover>
        <ListBox>
          <ListBox.Item id="default" textValue={defaultProxyLabel} isDisabled={requireBound}>
            {defaultProxyLabel}<ListBox.ItemIndicator />
          </ListBox.Item>
          {proxies.map((p) => (
            <ListBox.Item key={p.id} id={p.id} textValue={p.name}>{p.name}<ListBox.ItemIndicator /></ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
      {requireBound && !proxyID && (
        <Description className="text-warning">
          {proxies.length ? '“Account-bound proxy only” is on — please pick an outbound proxy.' : '“Account-bound proxy only” is on and the proxy pool is empty — add a proxy on the Proxies page first.'}
        </Description>
      )}
    </Select>
  )
  return (
    <Tabs>
      <Tabs.ListContainer><Tabs.List aria-label="Add method">
        <Tabs.Tab id="login">Browser sign-in<Tabs.Indicator /></Tabs.Tab>
        <Tabs.Tab id="import">Import credential<Tabs.Indicator /></Tabs.Tab>
      </Tabs.List></Tabs.ListContainer>
      <Tabs.Panel id="login" className="pt-4">
        <div className="flex flex-col gap-4">
          {proxyPicker}
          <div className="flex flex-wrap gap-2">
            <BusyButton busy={busy} isDisabled={requireBound && !proxyID} onPress={() => void run(async () => { setLogin(await post<Login>('providers/login', { target, proxy_id: proxyID })); setCallback('') })}>Authorize in browser</BusyButton>
          </div>
          {login && <div className="flex flex-col gap-3 rounded-lg border border-separator p-3">
            <p className="text-sm">Open the official {targetName(login.target)} authorization page in your browser and sign in:</p>
            <Typography.Code className="select-all break-all rounded-xl bg-surface-secondary px-3 py-2.5 text-xs text-accent">{login.url}</Typography.Code>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onPress={() => window.open(login.url, '_blank', 'noopener')}>
                <ArrowUpRightFromSquare />Open official authorization page
              </Button>
              <Button variant="secondary" onPress={() => void copyText(login.url).then(() => toast.success('Link copied'), () => toast.danger('Copy failed — please select and copy manually'))}>
                <Copy />Copy link
              </Button>
            </div>
            {!login.target.startsWith('qoder:') && <TextField value={callback} onChange={setCallback}><Label>Callback URL after authorization</Label><TextArea rows={3} placeholder="Copy the full 127.0.0.1:1024/authorize URL from the browser address bar" /><p className="text-xs text-muted">Running locally, the callback is received automatically. For container or remote deployments, if the callback page won’t open, paste the full address-bar URL here and click Check.</p></TextField>}
            <BusyButton busy={busy} isDisabled={!login.target.startsWith('qoder:') && !callback.trim() && !login.local_callback} onPress={() => void complete()}>Check and save authorization</BusyButton>
          </div>}
        </div>
      </Tabs.Panel>
      <Tabs.Panel id="import" className="pt-4">
        <div className="flex flex-col gap-4">
          <TextField value={name} onChange={setName}><Label>Note name (used on import)</Label><Input /></TextField>
          {proxyPicker}
          <TextField value={credential} onChange={setCredential}><Label>{target.startsWith('qoder:') ? 'Qoder PAT or full credential JSON' : 'Trae full credential JSON'}</Label><TextArea rows={4} placeholder={target.startsWith('qoder:') ? 'Paste PAT' : '{"access_token":"…","refresh_token":"…","uid":"…","expires_at":…,"device_id":"…","machine_id":"…","device_key":"…"}'} /></TextField>
          <BusyButton busy={busy} isDisabled={!credential.trim()} onPress={() => void importAccount()}>Import account</BusyButton>
          <p className="text-xs text-muted">You can paste a JSON array exported from this panel; items are imported one by one by product and region, and failures are reported individually. The same region and UID merge into one account, keeping existing settings. Add the two Trae channels separately; TraeWork initially supports text chat only.</p>
        </div>
      </Tabs.Panel>
    </Tabs>
  )
}
