// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 代理池设置：只许走号的代理、健康检查和查出口 IP 的间隔、连续不可用多久后改绑、到期前几天提醒、查出口 IP 的地址。
// 存在 proxies.json 里（不在 config.json），保存后马上生效，命令行工具也读。打开「只许走号的代理」前确认一次。
import { useState } from 'react'
import { Button, Description, FieldError, Label, NumberField, Switch, TextArea, TextField, toast } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { post } from '../../lib/api'
import { toastError } from '../../lib/hooks'
import { badExitURL, settingsForm, settingsInput, type SettingsForm } from '../../lib/proxies'
import { qk, useOverview, useProviders } from '../../lib/queries'
import type { ProxyAccount, ProxySettings } from '../../lib/types'
import { BusyButton } from '../../components/Feedback'
import { Panel } from '../../components/Panel'
import { useConfirm } from '../../components/useConfirm'

type MinuteKey = 'health_minutes' | 'exit_minutes' | 'rebind_minutes' | 'expiry_warn_days'

const NUMBERS: { id: MinuteKey; label: string; desc: string }[] = [
  { id: 'health_minutes', label: 'Health check interval (minutes)', desc: 'Connects to the official entry through the proxy; only checks reachability and latency.' },
  { id: 'exit_minutes', label: 'Exit IP check interval (minutes)', desc: 'Manual tests and imports also trigger an immediate check.' },
  { id: 'rebind_minutes', label: 'Rebind after unavailable for (minutes)', desc: 'When another proxy in the pool works, the account rebinds to the least-bound one.' },
  { id: 'expiry_warn_days', label: 'Days before expiry to warn', desc: 'Warns on the proxy and account pool pages.' },
]

export function ProxySettingsPanel({ settings, accounts }: { settings: ProxySettings; accounts: Record<string, ProxyAccount> }) {
  // 别处改了设置（另一个标签页、命令行）时表单跟着换成新的
  return <SettingsBody key={JSON.stringify(settings)} settings={settings} accounts={accounts} />
}

function SettingsBody({ settings, accounts }: { settings: ProxySettings; accounts: Record<string, ProxyAccount> }) {
  const qc = useQueryClient()
  const overview = useOverview()
  const providers = useProviders()
  const [confirmEl, ask] = useConfirm()
  const [form, setForm] = useState<SettingsForm>(() => settingsForm(settings))
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<SettingsForm>) => setForm((f) => ({ ...f, ...patch }))
  const dirty = JSON.stringify(settingsInput(form)) !== JSON.stringify(settingsInput(settingsForm(settings)))
  const bad = badExitURL(form.exit_ip_urls)
  const unboundWorkBuddy = (overview.data?.accounts || []).filter((a) => !accounts[a.uid]?.pool).length
  const unboundProviders = (providers.data?.accounts || []).filter((a) => !a.proxy_id).length
  const unbound = unboundWorkBuddy + unboundProviders
  const unboundText = unboundProviders > 0 && unboundWorkBuddy > 0
    ? `${unbound} accounts (WorkBuddy ${unboundWorkBuddy}, Trae / Qoder ${unboundProviders})`
    : unboundProviders > 0
      ? `${unbound} platform accounts (Trae / Qoder)`
      : `${unbound} accounts`

  const save = async () => {
    setSaving(true)
    try {
      await post('proxies/settings', settingsInput(form))
      toast.success('Proxy pool settings saved')
      void qc.invalidateQueries({ queryKey: qk.proxies })
      void qc.invalidateQueries({ queryKey: qk.overview })
      void qc.invalidateQueries({ queryKey: qk.providers })
    } catch (e) {
      toastError(e, 'Save failed: ')
    } finally {
      setSaving(false)
    }
  }
  const onSave = () => {
    if (form.require_bound && !settings.require_bound && unbound > 0) {
      ask({
        title: 'Turn on "Bound proxy only"?',
        body: `There are currently ${unboundText} without a proxy. After saving, they will stop taking requests and scheduled tasks (check-in, keep-alive, etc.), and CLI tools will skip them until a proxy is bound.`,
        confirmLabel: 'Turn on and save',
        onConfirm: () => void save(),
      })
      return
    }
    void save()
  }

  return (
    <Panel
      title="Proxy pool settings"
      desc="Stored in proxies.json in the data directory; takes effect immediately on save, and CLI tools (check-in, credit check, login, trial claim) follow it too."
      actions={dirty && <Button size="sm" variant="tertiary" onPress={() => setForm(settingsForm(settings))}>Discard changes</Button>}
      contentClassName="flex flex-col gap-5"
    >
      <Switch isSelected={form.require_bound} onChange={(v) => set({ require_bound: v })}>
        <Switch.Content>
          <Switch.Control><Switch.Thumb /></Switch.Control>
          Bound proxy only
        </Switch.Content>
        <Description>
          When on, accounts without a proxy take no requests and run no scheduled tasks, CLI tools skip them, and cards are marked "No proxy bound". When off, unbound accounts use the server's own network (or the global proxy from environment variables).
          {unbound > 0 && ` Currently ${unboundText} have no proxy bound.`}
        </Description>
      </Switch>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {NUMBERS.map((n) => (
          <NumberField
            key={n.id}
            value={form[n.id]}
            onChange={(v) => set({ [n.id]: Number.isNaN(v) || v < 1 ? 1 : v })}
            minValue={1}
            formatOptions={{ maximumFractionDigits: 0 }}
          >
            <Label>{n.label}</Label>
            <NumberField.Group>
              <NumberField.DecrementButton />
              <NumberField.Input />
              <NumberField.IncrementButton />
            </NumberField.Group>
            <Description>{n.desc}</Description>
          </NumberField>
        ))}
      </div>

      <TextField value={form.exit_ip_urls} onChange={(v) => set({ exit_ip_urls: v })} isInvalid={!!bad}>
        <Label>Exit IP lookup URLs</Label>
        <TextArea rows={3} placeholder={'http://ip-api.com/json/?lang=zh-CN\nhttp://api64.ipify.org?format=json'} className="font-mono text-xs" spellCheck={false} />
        {bad ? (
          <FieldError>"{bad}" is invalid: enter a full URL starting with http:// or https://</FieldError>
        ) : (
          <Description>One per line, tried in order; the first result wins. Leave empty to use the built-ins (ip-api.com first, with region and ISP; then ipify, IP only). Lookups go through the proxy, so the other side sees the proxy's exit.</Description>
        )}
      </TextField>

      <div className="flex justify-end">
        <BusyButton busy={saving} isDisabled={!dirty || !!bad} onPress={onSave}>Save settings</BusyButton>
      </div>
      {confirmEl}
    </Panel>
  )
}
