// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 账号分组（账号池页下方）：建、改名、写备注、删；每组看有几个号、哪些客户端密钥限定了它，点「筛选」只看组里的号。
// 号进出分组在账号详情里改，或多选后批量加进、退出。分组本身不影响选号，客户端密钥限定了分组才只用组里的号。
import { useState } from 'react'
import { Button, Card, Description, FieldError, Input, Label, Modal, TextField, toast } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { post } from '../../lib/api'
import { toastError, useLast } from '../../lib/hooks'
import { qk } from '../../lib/queries'
import type { Group } from '../../lib/types'
import { BusyButton } from '../../components/Feedback'
import { InfoTip, Panel } from '../../components/Panel'
import { useConfirm } from '../../components/useConfirm'

/** 分组名字、备注最长几个字（同 internal/panel/groups.go） */
const NAME_MAX = 20
const NOTE_MAX = 100

export function GroupsPanel({ groups, onFilter }: { groups: Group[]; onFilter: (id: string) => void }) {
  const qc = useQueryClient()
  const [edit, setEdit] = useState<Group | 'new' | null>(null)
  const [confirmEl, ask] = useConfirm()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.groups })
    void qc.invalidateQueries({ queryKey: qk.overview })
    void qc.invalidateQueries({ queryKey: qk.providers })
  }
  const remove = (g: Group) => {
    if (g.keys.length > 0) {
      toast.danger(`These keys are limited to group “${g.name}” — remove it from the keys first: ${g.keys.join(', ')}`)
      return
    }
    ask({
      title: `Delete group “${g.name}”?`,
      body: g.accounts ? `The ${g.accounts} accounts in the group leave it; the accounts themselves stay.` : 'The group has no accounts.',
      confirmLabel: 'Delete',
      onConfirm: () => void post(`groups/${encodeURIComponent(g.id)}/delete`).then(() => {
        toast.success(`Group “${g.name}” deleted`)
        refresh()
      }, (e: unknown) => toastError(e, 'Delete failed: ')),
    })
  }

  return (
    <Panel
      title={
        <span className="flex items-center gap-1">
          Account groups
          <InfoTip label="About account groups">
            Groups carve up accounts for client keys: when a key is limited to a group, requests using it only use accounts in that group — if none of them can take it, the request gets a 503 and no other account is borrowed; keys without a limit keep using all accounts.{'\n'}
            An account can be in several groups. Add or remove accounts in the account details, or select multiple rows in the account table and use “Bulk actions”.{'\n'}
            Which account goes first depends on account priority (set in account details) — not on groups.
          </InfoTip>
        </span>
      }
      desc={groups.length ? undefined : 'No groups yet. To make a client key use only some accounts, create a group, put accounts in it, then tick it on the key.'}
      actions={<Button size="sm" variant="secondary" onPress={() => setEdit('new')}>New group</Button>}
    >
      {groups.length > 0 && (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,260px),1fr))]">
          {groups.map((g) => (
            <Card key={g.id} variant="secondary" className="gap-2 p-4">
              <span className="truncate font-medium">{g.name}</span>
              {g.note && <span className="line-clamp-2 text-sm text-muted">{g.note}</span>}
              <span className="text-sm">{g.accounts} accounts</span>
              <span className="text-xs text-muted">{g.keys.length ? 'Keys limited to it: ' + g.keys.join(', ') : 'No key is limited to it'}</span>
              <div className="-mx-1 mt-auto flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" isDisabled={g.accounts === 0} onPress={() => onFilter(g.id)}>Filter</Button>
                <Button size="sm" variant="ghost" onPress={() => setEdit(g)}>Edit</Button>
                <Button size="sm" variant="ghost" className="text-danger" onPress={() => remove(g)}>Delete</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      <GroupEditor target={edit} onClose={() => setEdit(null)} onSaved={refresh} />
      {confirmEl}
    </Panel>
  )
}

function GroupEditor({ target, onClose, onSaved }: { target: Group | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const shown = useLast(target)
  const editing = target && target !== 'new' ? target : null
  return (
    <Modal.Backdrop isOpen={target != null} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="md" placement="auto">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{shown && shown !== 'new' ? `Edit group “${shown.name}”` : 'New group'}</Modal.Heading>
          </Modal.Header>
          {target != null && <EditorBody key={editing?.id ?? 'new'} editing={editing} onClose={onClose} onSaved={onSaved} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function EditorBody({ editing, onClose, onSaved }: { editing: Group | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(editing?.name ?? '')
  const [note, setNote] = useState(editing?.note ?? '')
  const [saving, setSaving] = useState(false)
  const trimmed = name.trim()
  const nameErr = name !== '' && !trimmed ? 'Name cannot be empty' : [...trimmed].length > NAME_MAX ? `Up to ${NAME_MAX} characters` : ''
  const noteErr = [...note.trim()].length > NOTE_MAX ? `Up to ${NOTE_MAX} characters` : ''

  const save = async () => {
    setSaving(true)
    try {
      await post(editing ? `groups/${encodeURIComponent(editing.id)}` : 'groups', { name: trimmed, note: note.trim() })
      toast.success(editing ? `Group “${trimmed}” saved` : `Group “${trimmed}” created`)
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
        <TextField value={name} onChange={setName} isInvalid={!!nameErr} autoComplete="off" autoFocus>
          <Label>Name</Label>
          <Input placeholder="e.g. “For Xiaowang”, “Global”, “Backup”" />
          {nameErr ? <FieldError>{nameErr}</FieldError> : <Description>Must not duplicate another group’s name. Renaming doesn’t affect the accounts already in it or the keys limited to it.</Description>}
        </TextField>
        <TextField value={note} onChange={setNote} isInvalid={!!noteErr}>
          <Label>Note</Label>
          <Input placeholder="Optional: what this group is for" />
          {noteErr && <FieldError>{noteErr}</FieldError>}
        </TextField>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="tertiary" onPress={onClose}>Cancel</Button>
        <BusyButton busy={saving} isDisabled={!trimmed || !!nameErr || !!noteErr} onPress={() => void save()}>{editing ? 'Save' : 'Create'}</BusyButton>
      </Modal.Footer>
    </>
  )
}
