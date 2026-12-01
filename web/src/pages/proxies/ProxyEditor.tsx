// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 修改一个代理：名字、地址（密码还是 *** 就沿用原密码）、池、到期时间。换了池，绑在上面的号跟着换池；
// 改了地址，检测结果清空重测；续费后改到期时间，到期的代理就恢复。
import { useState } from 'react'
import { Button, Description, Input, Label, ListBox, Modal, Select, TextField, toast } from '@heroui/react'
import { post } from '../../lib/api'
import { timeMs } from '../../lib/format'
import { toastError, useLast } from '../../lib/hooks'
import type { ProxyInput, ProxyItem, ProxyPool } from '../../lib/types'
import { ExpiryField } from '../../components/ExpiryField'
import { BusyButton } from '../../components/Feedback'

export function ProxyEditor({ target, pools, onClose, onSaved }: {
  target: ProxyItem | null
  pools: ProxyPool[]
  onClose: () => void
  onSaved: () => void
}) {
  const shown = useLast(target)
  return (
    <Modal.Backdrop isOpen={target != null} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="md" placement="auto">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Edit proxy "{shown?.name}"</Modal.Heading>
          </Modal.Header>
          {target != null && <EditorBody key={target.id} p={target} pools={pools} onClose={onClose} onSaved={onSaved} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function EditorBody({ p, pools, onClose, onSaved }: { p: ProxyItem; pools: ProxyPool[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(p.name)
  const [url, setUrl] = useState(p.url)
  const [pool, setPool] = useState(p.pool)
  const [expires, setExpires] = useState<number | null>(timeMs(p.expires_at))
  const [saving, setSaving] = useState(false)
  const moving = pool !== p.pool && p.accounts.length > 0

  const save = async () => {
    setSaving(true)
    const input: ProxyInput = {
      name: name.trim(),
      url: url.trim(),
      pool,
      expires_at: expires == null ? null : new Date(expires).toISOString(),
      clear_expiry: expires == null,
    }
    try {
      await post(`proxies/${encodeURIComponent(p.id)}`, input)
      toast.success(`Proxy "${input.name || p.name}" saved`, url.trim() !== p.url ? { description: 'Address changed, re-testing connectivity and exit IP.' } : undefined)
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
        <TextField value={name} onChange={setName} autoComplete="off">
          <Label>Name</Label>
          <Input placeholder={p.host} />
          <Description>Shown on account pool cards and in request logs; leave empty to keep it.</Description>
        </TextField>
        <TextField value={url} onChange={setUrl} autoComplete="off">
          <Label>Address</Label>
          <Input className="font-mono" spellCheck={false} />
          <Description>Password shows as ***: keep *** when only changing host/port to keep the current password. Changing the address clears test results and re-tests immediately.</Description>
        </TextField>
        <Select value={pool} onChange={(k) => k != null && setPool(String(k))}>
          <Label>Pool</Label>
          <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
          <Select.Popover>
            <ListBox>
              {pools.map((pl) => <ListBox.Item key={pl.id} id={pl.id} textValue={pl.name}>{pl.name}<ListBox.ItemIndicator /></ListBox.Item>)}
            </ListBox>
          </Select.Popover>
          <Description>{moving ? `${p.accounts.length} bound accounts will move to the new pool.` : 'Changing pools moves the bound accounts to the new pool.'}</Description>
        </Select>
        <ExpiryField
          value={expires}
          onChange={setExpires}
          description="Warns on the proxy and account pool pages a few days before expiry; after expiry it's treated as unavailable (bound accounts stop outbound traffic). Extend the expiry after renewal to restore it."
          pastWarning="This time has passed; after saving, this proxy will be treated as expired right away."
          presets={[30, 90, 365]}
        />
      </Modal.Body>
      <Modal.Footer>
        <Button variant="tertiary" onPress={onClose}>Cancel</Button>
        <BusyButton busy={saving} isDisabled={!url.trim()} onPress={() => void save()}>Save</BusyButton>
      </Modal.Footer>
    </>
  )
}
