// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 新建、修改代理池：名字、每个代理最多几个号（0 = 不限）、设为国内版 / 国际版新号的默认池。
// 新设成默认池时问一句要不要把这个域现有没绑代理的号也放进来（默认不放：放进来就换了这些号的出口 IP）。
import { useState } from 'react'
import { Button, Checkbox, Description, FieldError, Input, Label, Modal, NumberField, TextField, toast } from '@heroui/react'
import { post } from '../../lib/api'
import { toastError, useLast } from '../../lib/hooks'
import { useOverview } from '../../lib/queries'
import type { ProxyAccount, ProxyPool, ProxyPoolInput } from '../../lib/types'
import { BusyButton } from '../../components/Feedback'

const REALM_LABEL: Record<string, string> = { cn: 'China', global: 'Global' }

export function PoolEditor({ target, accounts, onClose, onSaved }: {
  /** new = 新建；null = 关闭 */
  target: ProxyPool | 'new' | null
  /** 每个号的代理情况（算现有没绑代理的号有几个） */
  accounts: Record<string, ProxyAccount>
  onClose: () => void
  onSaved: () => void
}) {
  const shown = useLast(target)
  const title = shown && shown !== 'new' ? `Edit pool "${shown.name}"` : 'New proxy pool'
  const editing = target && target !== 'new' ? target : null
  return (
    <Modal.Backdrop isOpen={target != null} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="md" placement="auto">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
          </Modal.Header>
          {target != null && <EditorBody key={editing?.id ?? 'new'} editing={editing} accounts={accounts} onClose={onClose} onSaved={onSaved} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function EditorBody({ editing, accounts, onClose, onSaved }: {
  editing: ProxyPool | null
  accounts: Record<string, ProxyAccount>
  onClose: () => void
  onSaved: () => void
}) {
  const overview = useOverview()
  const was = editing?.default_for ?? []
  const [name, setName] = useState(editing?.name ?? '')
  const [max, setMax] = useState(editing?.max_per_proxy ?? 0)
  const [cn, setCn] = useState(was.includes('cn'))
  const [global, setGlobal] = useState(was.includes('global'))
  const [adopt, setAdopt] = useState(false)
  const [saving, setSaving] = useState(false)

  // 新设成哪些域的默认池；这些域里现有没绑代理的号（放进来的就是它们，同网关 adoptLocked）
  const realms = [cn && !was.includes('cn') && 'cn', global && !was.includes('global') && 'global'].filter((r): r is string => !!r)
  const defaults = [cn && 'cn', global && 'global'].filter((r): r is string => !!r)
  const unbound = (overview.data?.accounts || []).filter((a) => !accounts[a.uid]?.pool && defaults.includes(a.realm === 'global' ? 'global' : 'cn')).length
  const askAdopt = realms.length > 0 && unbound > 0
  const trimmed = name.trim()

  const save = async () => {
    setSaving(true)
    const input: ProxyPoolInput = { name: trimmed, max_per_proxy: max, default_cn: cn, default_global: global, adopt_unbound: askAdopt && adopt }
    try {
      await post(editing ? `proxy_pools/${encodeURIComponent(editing.id)}` : 'proxy_pools', input)
      toast.success(editing ? `Pool "${trimmed}" saved` : `Pool "${trimmed}" created`, input.adopt_unbound ? { description: `${unbound} unbound accounts added` } : undefined)
      onSaved()
      onClose()
    } catch (e) {
      toastError(e, 'Save failed: ')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Modal.Body className="flex flex-col gap-4">
        <TextField value={name} onChange={setName} isInvalid={!trimmed && name !== ''} autoComplete="off" autoFocus>
          <Label>Name</Label>
          <Input placeholder='e.g. "China", "Global", "HK residential"' />
          {!trimmed && name !== '' ? <FieldError>Name is required</FieldError> : <Description>Accounts bind to pools; pick by name on the account pool page and when logging in or importing accounts.</Description>}
        </TextField>

        <NumberField value={max} onChange={(n) => setMax(Number.isNaN(n) || n < 0 ? 0 : n)} minValue={0} formatOptions={{ maximumFractionDigits: 0 }}>
          <Label>Max accounts per proxy</Label>
          <NumberField.Group>
            <NumberField.DecrementButton />
            <NumberField.Input placeholder="0 = unlimited" />
            <NumberField.IncrementButton />
          </NumberField.Group>
          <Description>0 = unlimited. When full, new accounts wait (no requests); they fill in automatically after adding proxies or raising the limit. Lowering the limit never moves already-bound accounts (marked "Over limit").</Description>
        </NumberField>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Default pool</span>
          <Checkbox isSelected={cn} onChange={setCn}>
            <Checkbox.Content>
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              Default pool for new China accounts
            </Checkbox.Content>
          </Checkbox>
          <Checkbox isSelected={global} onChange={setGlobal}>
            <Checkbox.Content>
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              Default pool for new Global accounts
            </Checkbox.Content>
          </Checkbox>
          <p className="text-xs text-muted">Newly logged-in or imported accounts with no pool go into the default pool. Each region can have only one default pool; setting it here removes the default from other pools.</p>
        </div>

        {askAdopt && (
          <Checkbox isSelected={adopt} onChange={setAdopt} className="rounded-xl bg-surface-secondary p-3">
            <Checkbox.Content>
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              Also add the existing unbound {defaults.map((r) => REALM_LABEL[r]).join(' and ')} accounts ({unbound}) to this pool
            </Checkbox.Content>
            <Description>Added accounts are assigned to the least-bound proxies in the pool, and their exit IP switches from the server to the proxy; if the pool has no free slots they wait.</Description>
          </Checkbox>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="tertiary" onPress={onClose}>Cancel</Button>
        <BusyButton busy={saving} isDisabled={!trimmed} onPress={() => void save()}>{editing ? 'Save' : 'Create pool'}</BusyButton>
      </Modal.Footer>
    </>
  )
}
