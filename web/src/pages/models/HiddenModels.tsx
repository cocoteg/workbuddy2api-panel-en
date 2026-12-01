// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 对外隐藏的模型（config.json 的 models.hidden）：/v1/models 不列，点名调用回 400 model_unavailable。
// 加一项、删一项都立即保存并热生效；归一口径与网关一致（lib/models.ts 的 hiddenModelSet）。
import { useMemo, useState } from 'react'
import { Button, Tag, TagGroup, toast } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { post } from '../../lib/api'
import { toastError } from '../../lib/hooks'
import { addHiddenModel, hiddenFromConfig } from '../../lib/models'
import { qk, useConfig, useModels } from '../../lib/queries'
import type { SaveConfigResp } from '../../lib/types'
import { Loaded } from '../../components/Feedback'
import { ModelComboBox } from '../../components/ModelComboBox'
import { InfoTip, Panel } from '../../components/Panel'

export function HiddenModels() {
  const query = useConfig()
  return (
    <Panel
      title="Hidden models"
      desc="Models here don't appear in /v1/models; calling one by name returns 400 model_unavailable."
      actions={
        <InfoTip label="Matching rules">
          {'A full product/region prefix hides only that upstream, e.g. qoder:cn:<model name>. cn: / global: and unprefixed names still apply to WorkBuddy only; a bare name hides both its regions.\nExact match, case-sensitive, no wildcards.\nJudged on the full model name after model routing, combined with client key allowlists.\nAdding or removing an item saves immediately.'}
        </InfoTip>
      }
      contentClassName="flex flex-col gap-3"
    >
      <Loaded query={query} rows={1}>
        {(d) => <HiddenForm saved={hiddenFromConfig(d.config)} />}
      </Loaded>
    </Panel>
  )
}

function HiddenForm({ saved }: { saved: string[] }) {
  const qc = useQueryClient()
  const models = useModels()
  const ids = useMemo(() => (models.data?.models || []).map((m) => m.id), [models.data])
  const [list, setList] = useState(saved)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async (next: string[]) => {
    setSaving(true)
    try {
      await post<SaveConfigResp>('config', { models: { hidden: next } })
      toast.success(next.length ? `Saved, ${next.length} hidden` : 'Hidden list cleared')
      setList(next)
      setText('')
      void qc.invalidateQueries({ queryKey: qk.config })
    } catch (e) {
      toastError(e, 'Save failed: ')
    } finally {
      setSaving(false)
    }
  }
  const add = (raw: string) => {
    const next = addHiddenModel(list, raw)
    if (next !== list) void save(next)
  }

  return (
    <>
      {list.length === 0 ? (
        <p className="text-sm text-muted">No hidden models: every model in the catalog is listed and callable.</p>
      ) : (
        <TagGroup aria-label="Hidden models" disabledKeys={saving ? list : []} onRemove={(keys) => void save(list.filter((m) => !keys.has(m)))}>
          <TagGroup.List items={list.map((m) => ({ id: m }))}>
            {(m) => <Tag id={m.id} textValue={m.id} className="font-mono">{m.id}</Tag>}
          </TagGroup.List>
        </TagGroup>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <ModelComboBox
          aria-label="Add a model to hide"
          ids={ids}
          inputValue={text}
          onInputChange={setText}
          placeholder="Pick a full model name from the catalog, or type a WorkBuddy bare name"
          value={null}
          onChange={(k) => { if (k != null) add(String(k)) }}
          isDisabled={saving}
          className="min-w-56 flex-1 sm:max-w-96"
        />
        <Button size="sm" variant="secondary" isDisabled={!text.trim() || saving} onPress={() => add(text)} className="mb-0.5">Hide</Button>
      </div>
    </>
  )
}
