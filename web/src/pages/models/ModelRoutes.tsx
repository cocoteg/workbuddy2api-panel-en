// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 模型路由：客户端发来的模型名不在上游目录里时（Claude Code、Codex 的默认模型名），按规则改用目标模型。
// 规则存 config.json 的 model_routes，保存即热生效；匹配口径与网关一致（lib/routes.ts）。
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, TrashBin } from '@gravity-ui/icons'
import { Button, Input, Label, Surface, TextField, toast } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { useBlocker } from '@tanstack/react-router'
import { post } from '../../lib/api'
import { toastError } from '../../lib/hooks'
import { qk, useConfig, useModels } from '../../lib/queries'
import {
  CLAUDE_TIERS, cleanRoutes, explainRoute, routesFromConfig, shadowedBy, validateRoutes, type ModelRoute, type RouteVerdict,
} from '../../lib/routes'
import type { SaveConfigResp } from '../../lib/types'
import { BusyButton, Confirm, Loaded } from '../../components/Feedback'
import { ModelComboBox } from '../../components/ModelComboBox'
import { InfoTip, Panel } from '../../components/Panel'

export function ModelRoutes() {
  const query = useConfig()
  return (
    <Panel
      title="Model routes"
      desc="When a client sends a model name that isn't in the upstream catalog (e.g. Claude Code or Codex default model names), the first matching rule from the top rewrites it to its target model."
      actions={
        <InfoTip label="Matching rules">
          {'Only * wildcards (any length), case-insensitive.\nWorkBuddy bare names in the catalog pass through; models with a product/region prefix are also left alone.\nTargets can be any platform\'s full model name, e.g. qoder:cn:<model name>. Takes effect immediately on save; all three entries (chat/completions, messages, responses) rewrite using this table, and client key upstream and group limits still apply.'}
        </InfoTip>
      }
      contentClassName="flex flex-col gap-3"
    >
      <Loaded query={query} rows={3}>
        {(d) => <RoutesForm saved={routesFromConfig(d.config)} />}
      </Loaded>
    </Panel>
  )
}

function RoutesForm({ saved }: { saved: ModelRoute[] }) {
  const qc = useQueryClient()
  const models = useModels()
  const ids = useMemo(() => (models.data?.models || []).map((m) => m.id), [models.data])
  const [rows, setRows] = useState<ModelRoute[]>(saved)
  const [probe, setProbe] = useState('')
  const [saving, setSaving] = useState(false)
  const dirty = JSON.stringify(cleanRoutes(rows)) !== JSON.stringify(cleanRoutes(saved))
  const error = validateRoutes(rows)
  const shadow = shadowedBy(rows)

  const blocker = useBlocker({ shouldBlockFn: () => dirty, withResolver: true, enableBeforeUnload: () => dirty })

  const setRow = (i: number, patch: Partial<ModelRoute>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const move = (i: number, d: -1 | 1) => setRows((rs) => {
    const next = [...rs]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    return next
  })
  const remove = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i))
  // 三档插到最前面（放在后面会被 claude-* 这类宽规则挡住），已经有的匹配不重复加
  const addTiers = () => setRows((rs) => [...CLAUDE_TIERS.filter((t) => !rs.some((r) => r.match.trim() === t.match)), ...rs])

  const save = async () => {
    if (error) {
      toast.danger(error)
      return
    }
    setSaving(true)
    try {
      const routes = cleanRoutes(rows)
      await post<SaveConfigResp>('config', { model_routes: routes })
      toast.success(routes.length ? 'Model routes saved and in effect' : 'Model routes cleared')
      setRows(routes)
      void qc.invalidateQueries({ queryKey: qk.config })
    } catch (e) {
      toastError(e, 'Save failed: ')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">
          No rules yet: model names missing from the catalog will report "Model not found". Add the three Claude Code tiers first, then pick an upstream model for each tier.
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {rows.map((r, i) => (
            <Surface<'li'> key={i} variant="secondary" render={(props) => <li {...props} />} className="flex flex-col gap-1 rounded-xl p-2">
              <div className="flex flex-wrap items-end gap-2 sm:flex-nowrap">
                <span className="w-6 shrink-0 pb-2 text-center text-sm text-muted tabular-nums">{i + 1}</span>
                <TextField value={r.match} onChange={(v) => setRow(i, { match: v })} autoComplete="off" className="min-w-40 flex-1">
                  <Label>Match</Label>
                  <Input placeholder="claude-*haiku*" />
                </TextField>
                <span className="hidden pb-2 text-muted sm:inline" aria-hidden="true">→</span>
                <ModelComboBox
                  label="Target model"
                  ids={ids}
                  inputValue={r.target}
                  onInputChange={(v) => setRow(i, { target: v })}
                  placeholder="Pick from the catalog, or type"
                  className="min-w-48 flex-1"
                />
                <div className="ml-auto flex shrink-0 gap-1 pb-0.5">
                  <Button isIconOnly size="sm" variant="ghost" aria-label="Move up" isDisabled={i === 0} onPress={() => move(i, -1)}><ArrowUp /></Button>
                  <Button isIconOnly size="sm" variant="ghost" aria-label="Move down" isDisabled={i === rows.length - 1} onPress={() => move(i, 1)}><ArrowDown /></Button>
                  <Button isIconOnly size="sm" variant="ghost" aria-label="Delete" onPress={() => remove(i)}><TrashBin /></Button>
                </div>
              </div>
              <ShadowNote by={shadow[i]} />
            </Surface>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onPress={() => setRows((rs) => [...rs, { match: '', target: '' }])}><Plus />Add rule</Button>
        <Button size="sm" variant="ghost" onPress={addTiers}>Add Claude Code tiers</Button>
        {dirty && error && <span className="text-sm text-danger">{error}</span>}
        <div className="ml-auto flex gap-2">
          {dirty && <Button size="sm" variant="ghost" onPress={() => setRows(saved)}>Discard changes</Button>}
          <BusyButton size="sm" busy={saving} isDisabled={!dirty} onPress={save}>Save rules</BusyButton>
        </div>
      </div>

      <TextField value={probe} onChange={setProbe} autoComplete="off" className="w-full sm:w-96">
        <Label>Try it</Label>
        <Input placeholder="Enter a model name a client would send, e.g. claude-sonnet-4-5" />
      </TextField>
      <Verdict v={explainRoute(rows, probe, ids)} catalogReady={ids.length > 0} />

      <Confirm
        open={blocker.status === 'blocked'}
        onClose={() => blocker.reset?.()}
        title="Model routes not saved yet"
        body="Your changes will be lost if you leave."
        confirmLabel="Leave without saving"
        onConfirm={() => blocker.proceed?.()}
      />
    </>
  )
}

/** 规则被前面更宽的规则挡住时的提示（by 是挡住它的那条的下标） */
function ShadowNote({ by }: { by: number | null }) {
  if (by === null) return null
  return <p className="pl-8 text-xs text-danger">Shadowed by rule {by + 1} — it will never match: move it above rule {by + 1}</p>
}

/** 「试一下」的结论：按当前编辑中的规则算，不必先保存 */
function Verdict({ v, catalogReady }: { v: RouteVerdict; catalogReady: boolean }) {
  if (v.kind === 'empty') return null
  const text = (() => {
    switch (v.kind) {
      case 'prefixed': return 'Has a product/region prefix: sent to that upstream as-is, no routing.'
      case 'catalog': return 'This model is in the upstream catalog: passes through, no routing.'
      case 'route': return `Matches rule ${v.index + 1}, rewritten to ${v.target || '(target not set yet)'}.`
      case 'none': return catalogReady ? 'Not in the catalog and no rule matches: it will report "Model not found".' : 'Model catalog not loaded yet, so catalog membership can\'t be checked; no rule matches.'
    }
  })()
  const tone = v.kind === 'none' ? 'text-warning' : v.kind === 'route' ? 'text-success' : 'text-muted'
  return <p className={`-mt-1 text-sm ${tone}`}>{text}</p>
}
