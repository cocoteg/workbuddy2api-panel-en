// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 新建 / 编辑客户端密钥的弹窗，和建好后的「接入方法」弹窗（密钥原文 + 各客户端的填法）。
import { useMemo, useState } from 'react'
import { Copy } from '@gravity-ui/icons'
import {
  Button, Checkbox, CheckboxGroup, Description, Disclosure, Input, Label, Modal, NumberField, Surface, Switch, Tag, TagGroup, TextArea, TextField, toast,
} from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { post } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { toastError, useLast } from '../../lib/hooks'
import {
  LIMIT_KINDS, allowedModels, emptyKeyForm, keyFormFrom, keyInput, validateKeyForm,
  type KeyForm, type LimitForm,
} from '../../lib/keys'
import { qk, useGroups, useModels } from '../../lib/queries'
import type { ApiKey } from '../../lib/types'
import { TARGETS, WORKBUDDY_TARGETS, targetName } from '../../lib/targets'
import { TargetSelect } from '../../components/TargetSelect'
import { ExpiryField } from '../../components/ExpiryField'
import { BusyButton } from '../../components/Feedback'
import { ModelPatternInput } from '../../components/ModelPatternInput'

export function KeyEditor({ target, onClose, onCreated }: {
  /** new = 新建；null = 关闭 */
  target: ApiKey | 'new' | null
  onClose: () => void
  onCreated: (k: ApiKey) => void
}) {
  const editing = target && target !== 'new' ? target : null
  const shown = useLast(target)
  const title = shown && shown !== 'new' ? `Edit "${shown.name}"` : 'New client key'
  return (
    <Modal.Backdrop isOpen={target != null} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="lg" scroll="inside" placement="auto">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
          </Modal.Header>
          {/* 每次打开都从头填：关闭时卸载内容 */}
          {target != null && <EditorBody key={editing?.id ?? 'new'} editing={editing} onClose={onClose} onCreated={onCreated} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function EditorBody({ editing, onClose, onCreated }: { editing: ApiKey | null; onClose: () => void; onCreated: (k: ApiKey) => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState<KeyForm>(() => (editing ? keyFormFrom(editing) : emptyKeyForm()))
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<KeyForm>) => setForm((f) => ({ ...f, ...patch }))
  const error = validateKeyForm(form)

  const save = async () => {
    if (error) {
      toast.danger(error)
      return
    }
    setSaving(true)
    try {
      const path = editing ? 'keys/' + encodeURIComponent(editing.id) : 'keys'
      const r = await post<{ ok: boolean; key: ApiKey }>(path, keyInput(form))
      void qc.invalidateQueries({ queryKey: qk.keys })
      void qc.invalidateQueries({ queryKey: qk.groups })
      if (editing) {
        toast.success(`Saved "${r.key.name}"`)
        onClose()
      } else {
        onCreated(r.key)
      }
    } catch (e) {
      toastError(e, 'Save failed:')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Modal.Body className="flex flex-col gap-5">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <TextField value={form.name} onChange={(v) => set({ name: v })} isRequired autoComplete="off" autoFocus>
            <Label>Name</Label>
            <Input placeholder="e.g. the user’s name" />
          </TextField>
          <Switch isSelected={form.enabled} onChange={(v) => set({ enabled: v })} className="pb-2">
            <Switch.Content>
              <Switch.Control><Switch.Thumb /></Switch.Control>
              Enabled
            </Switch.Content>
          </Switch>
        </div>
        <TextField value={form.note} onChange={(v) => set({ note: v })}>
          <Label>Note</Label>
          <TextArea rows={2} placeholder="Optional: who it’s for, when it was given" />
        </TextField>

        <ExpiryField
          value={form.expires}
          onChange={(expires) => set({ expires })}
          description="Leave unset to never expire; after expiry the gateway returns 401 saying it expired."
          pastWarning="This time is already past — the key will stop working as soon as you save."
          presets={[7, 30, 90]}
        />

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium">Usage limits</legend>
          <p className="-mt-1 text-xs text-muted">Leave blank or 0 for unlimited. Request counts only include successful requests. Once a limit is hit the gateway returns 429 telling the client not to retry automatically.</p>
          <LimitRow title="Daily (resets 00:00 Beijing time)" value={form.daily} onChange={(daily) => set({ daily })} />
          <LimitRow title="Total" value={form.total} onChange={(total) => set({ total })} />
        </fieldset>

        <ModelsField allowedTargets={form.allowedTargets} value={form.models} onChange={(models) => set({ models })} />

        <GroupsField value={form.groups} onChange={(groups) => set({ groups })} />
        <Disclosure defaultExpanded={!!editing?.default_target || !!editing?.allowed_targets?.some((t) => !t.startsWith('workbuddy:'))}>
          <Disclosure.Heading><Disclosure.Trigger className="inline-flex items-center gap-2 text-sm font-medium">
            Upstream permissions<Disclosure.Indicator />
          </Disclosure.Trigger></Disclosure.Heading>
          <p className="mt-1 text-xs text-muted">{form.allowedTargets.map(targetName).join(', ') || 'No upstream selected yet'}{form.defaultTarget && ' · Default ' + targetName(form.defaultTarget)}</p>
          <Disclosure.Content><div className="flex flex-col gap-3 pt-3">
            <CheckboxGroup value={form.allowedTargets} onChange={(allowedTargets) => set({ allowedTargets, defaultTarget: allowedTargets.includes(form.defaultTarget) ? form.defaultTarget : '' })}>
              <Label>Allowed upstreams</Label>
              {TARGETS.map((t) => <Checkbox key={t.id} value={t.id}><Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>{t.name}</Checkbox.Content></Checkbox>)}
            </CheckboxGroup>
            <TargetSelect
              label="Default upstream for bare model names"
              value={form.defaultTarget || 'legacy'}
              onChange={(v) => set({ defaultTarget: v === 'legacy' ? '' : v })}
              targets={[
                { id: 'legacy', name: form.allowedTargets.some((t) => WORKBUDDY_TARGETS.includes(t)) ? 'Keep WorkBuddy CN/Global routing' : 'No default (requests must include an upstream prefix)' },
                ...TARGETS.filter((t) => form.allowedTargets.includes(t.id)),
              ]}
            />
            <p className="text-xs text-muted">Request and token limits are totaled across platforms; the credit limit only applies to WorkBuddy. For new platforms, enter full names in the model allowlist, e.g. qoder:global:&lt;model&gt;.</p>
          </div></Disclosure.Content>
        </Disclosure>
      </Modal.Body>
      <Modal.Footer>
        {error && form.name.trim() !== '' && <span className="mr-auto text-sm text-danger">{error}</span>}
        <Button variant="tertiary" onPress={onClose}>Cancel</Button>
        <BusyButton busy={saving} isDisabled={!!error} onPress={() => void save()}>{editing ? 'Save' : 'Create'}</BusyButton>
      </Modal.Footer>
    </>
  )
}

function LimitRow({ title, value, onChange }: { title: string; value: LimitForm; onChange: (v: LimitForm) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm text-muted">{title}</span>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {LIMIT_KINDS.map((k) => (
          <NumberField
            key={k.id}
            value={value[k.id] ?? Number.NaN}
            onChange={(n) => onChange({ ...value, [k.id]: Number.isNaN(n) || n <= 0 ? null : n })}
            minValue={0}
            step={k.id === 'credits' ? 0.5 : 1}
            formatOptions={k.id === 'credits' ? { maximumFractionDigits: 2 } : { maximumFractionDigits: 0 }}
          >
            <Label>{k.label}</Label>
            <NumberField.Group>
              <NumberField.DecrementButton />
              <NumberField.Input placeholder="Unlimited" />
              <NumberField.IncrementButton />
            </NumberField.Group>
          </NumberField>
        ))}
      </div>
    </div>
  )
}

/** 模型白名单：从目录选或手填（支持 * 通配），下面列出放行了目录里的哪些模型 */
function ModelsField({ value, allowedTargets, onChange }: { value: string[]; allowedTargets: string[]; onChange: (v: string[]) => void }) {
  const models = useModels()
  const catalog = useMemo(() => (models.data?.models || []).map((m) => m.id), [models.data])
  const allowed = allowedModels(value, catalog, allowedTargets)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">Model allowlist</span>
      <p className="-mt-1 text-xs text-muted">
        Matches the model name actually sent upstream. WorkBuddy names have no cn: / global: prefix; other platforms keep their full prefix. Only the * wildcard is supported (e.g. glm-*). Empty means unlimited.
        If a client sends a name like claude-sonnet and routing rewrites it to glm-5.2, the allowlist must contain glm-5.2.
      </p>
      {value.length > 0 && (
        <TagGroup aria-label="Added models" onRemove={(keys) => onChange(value.filter((m) => !keys.has(m)))}>
          <TagGroup.List items={value.map((m) => ({ id: m }))}>
            {(m) => <Tag id={m.id} textValue={m.id} className="font-mono">{m.id}</Tag>}
          </TagGroup.List>
        </TagGroup>
      )}
      <ModelPatternInput
        value={value}
        onChange={onChange}
        allowedTargets={allowedTargets}
        providerOnly={!allowedTargets.some((t) => WORKBUDDY_TARGETS.includes(t))}
      />
      {value.length > 0 && catalog.length > 0 && (
        <p className={`text-xs ${allowed.length ? 'text-muted' : 'text-warning'}`}>
          {allowed.length
            ? `Allows ${allowed.length} models from the catalog: ${allowed.slice(0, 12).join(', ')}${allowed.length > 12 ? ', etc.' : ''}`
            : 'No model in the catalog matches this allowlist — chat requests with this key will all be rejected.'}
        </p>
      )}
    </div>
  )
}

/** 账号分组：勾了就只用这些组里的号；还没建分组时不显示 */
function GroupsField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const groups = useGroups().data ?? []
  if (groups.length === 0) return null
  return (
    <CheckboxGroup value={value} onChange={onChange}>
      <Label>Account groups</Label>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {groups.map((g) => (
          <Checkbox key={g.id} value={g.id}>
            <Checkbox.Content>
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              {g.name}<span className="text-xs text-muted"> ({g.accounts} accounts)</span>
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
      <Description>Unchecked means unlimited — all accounts can be used. Checked groups restrict the key to those groups; if none of their accounts can serve a request, it returns 503 instead of borrowing another account.</Description>
    </CheckboxGroup>
  )
}

/** 建好后（或点「接入方法」）显示：密钥原文与各客户端的填法 */
export function KeyUsageGuide({ k: open, onClose }: { k: ApiKey | null; onClose: () => void }) {
  const k = useLast(open)
  const origin = location.origin
  const copy = (text: string, what: string) =>
    void copyText(text).then(() => toast.success('Copied ' + what), (e: unknown) => toastError(e, 'Copy failed:'))
  const allowsWorkBuddy = !k?.allowed_targets?.length || k.allowed_targets.some((t) => WORKBUDDY_TARGETS.includes(t))
  const items = k ? [
    { title: 'Key', text: k.secret, what: 'key' },
    { title: 'Base URL for OpenAI-compatible clients and Codex', text: origin + '/v1', what: 'Base URL' },
    { title: 'Claude Code', text: `export ANTHROPIC_BASE_URL=${origin}\nexport ANTHROPIC_AUTH_TOKEN=${k.secret}`, what: 'Claude Code config' },
    ...(allowsWorkBuddy ? [{ title: 'Codex web search (MCP, add to ~/.codex/config.toml)', text: `[mcp_servers.wb2api]\nurl = "${origin}/mcp"\nbearer_token_env_var = "WB2API_KEY"`, what: 'Codex web search config' }] : []),
  ] : []
  return (
    <Modal.Backdrop isOpen={open != null} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="md" scroll="inside" placement="auto">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>How to connect “{k?.name}”</Modal.Heading>
            <p className="mt-1.5 text-sm text-muted">Send the key to whoever will use it. URLs are generated from the address you opened the panel with; behind a reverse proxy, the public address applies.</p>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-3">
            {items.map((it) => (
              <div key={it.title} className="flex flex-col gap-1">
                <span className="text-sm text-muted">{it.title}</span>
                <div className="flex items-start gap-1">
                  <Surface<'pre'> variant="secondary" render={(props) => <pre {...props} />} className="min-w-0 flex-1 rounded-lg px-3 py-2 font-mono text-sm break-all whitespace-pre-wrap select-all">{it.text}</Surface>
                  <Button isIconOnly size="sm" variant="ghost" aria-label={'Copy ' + it.what} onPress={() => copy(it.text, it.what)}><Copy /></Button>
                </div>
              </div>
            ))}
            <p className="text-xs text-muted">
              {allowsWorkBuddy
                ? 'Claude Code’s Base URL has no /v1; other clients include /v1. In Codex, put the Base URL in config.toml’s base_url and set env_key to the environment variable holding the key; use the same variable for the web search block’s bearer_token_env_var. Claude Code’s built-in WebSearch needs no setup — it just works.'
                : `Claude Code’s Base URL has no /v1; other clients include /v1. In Codex, put the Base URL in config.toml’s base_url and set env_key to the environment variable holding the key. This key does not allow the WorkBuddy upstream, so it has no WorkBuddy-only MCP web search or built-in WebSearch; without a default upstream, model names must include the full prefix (e.g. ${k?.allowed_targets?.[0] || 'qoder:cn'}:<model>).`}
            </p>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="primary" onPress={onClose}>Done</Button>
          </Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}
