// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 单号测活：给这个号发一条「hi」，看它现在能不能用。默认挑这个号能接的最便宜的模型，可以临时换；
// 测完显示结果和上游回了什么。关掉弹窗网关也会测完，结果照样记进卡片上的「上次测活」。
import { useState, type ReactNode } from 'react'
import { Alert, Button, Description, Label, ListBox, Modal, Select, Surface } from '@heroui/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { accountName, livenessModels } from '../../lib/accounts'
import { acct, post } from '../../lib/api'
import { chargeText } from '../../lib/billing'
import { formatLatency } from '../../lib/format'
import { toastError } from '../../lib/hooks'
import { qk, useModels } from '../../lib/queries'
import type { Account, LivenessResp } from '../../lib/types'
import { BusyButton } from '../../components/Feedback'

/** 下拉框里「自动挑」那一项的 id（真实模型名不会是这个） */
const AUTO = '__auto__'

export function LivenessModal({ account, onClose }: { account: Account | null; onClose: () => void }) {
  return (
    <Modal.Backdrop isOpen={!!account} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container scroll="inside">
        <Modal.Dialog className="sm:max-w-lg">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Liveness test <span className="text-sm font-normal text-muted">{account ? accountName(account) : ''}</span></Modal.Heading>
            <p className="mt-1.5 text-sm text-muted">
              Send this account a &ldquo;hi&rdquo; message over the same path as a real request. A passing test clears cooldown, circuit breaking, and gateway-added auto-disable (manual disable and routing pause are untouched);
              failures are handled like real requests. It is logged in the request log (key column reads &ldquo;Liveness test&rdquo;) and may cost a few credits.
            </p>
          </Modal.Header>
          {account && <Body key={account.uid} a={account} onClose={onClose} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function Body({ a, onClose }: { a: Account; onClose: () => void }) {
  const qc = useQueryClient()
  const models = useModels()
  const [model, setModel] = useState(AUTO)
  const test = useMutation({
    mutationFn: () => post<LivenessResp>(acct(a.uid, 'liveness'), model === AUTO ? {} : { model }),
    onError: (e) => toastError(e),
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.overview }),
  })
  const options = livenessModels(models.data?.models || [], a)
  const hint = models.isPending ? 'Loading model catalog…' : models.isError ? 'Model catalog unavailable; auto-pick only' : 'Auto-pick: the cheapest model in this account\u2019s catalog by credit multiplier'

  return (
    <>
      <Modal.Body className="flex flex-col gap-4">
        <Select value={model} onChange={(k) => k != null && setModel(String(k))} isDisabled={test.isPending} className="w-full">
          <Label>Model</Label>
          <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
          <Description>{hint}</Description>
          <Select.Popover>
            <ListBox>
              <ListBox.Item id={AUTO} textValue="Auto (cheapest)">Auto (cheapest)<ListBox.ItemIndicator /></ListBox.Item>
              {options.map((m) => <ListBox.Item key={m} id={m} textValue={m}>{m}<ListBox.ItemIndicator /></ListBox.Item>)}
            </ListBox>
          </Select.Popover>
        </Select>
        {test.data && <LivenessResultView data={test.data} />}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="tertiary" onPress={onClose}>Close</Button>
        <BusyButton variant="primary" busy={test.isPending} onPress={() => test.mutate()}>
          {test.isPending ? 'Testing…' : test.data ? 'Test again' : 'Start test'}
        </BusyButton>
      </Modal.Footer>
    </>
  )
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 text-sm">
      <span className="w-14 shrink-0 text-muted">{label}</span>
      <span className="min-w-0 break-all tabular-nums">{children}</span>
    </div>
  )
}

export function LivenessResultView({ data: { result: r, reply } }: { data: LivenessResp }) {
  return (
    <div className="flex flex-col gap-3">
      <Alert status={r.ok ? 'success' : 'danger'}>
        <Alert.Indicator />
        <Alert.Content className="min-w-0">
          <Alert.Title>{r.ok ? (r.recovered ? 'Working — cooldown / circuit break / auto-disable cleared' : 'Working') : 'Not working'}</Alert.Title>
          {!r.ok && r.error && <Alert.Description className="break-all">{r.error}</Alert.Description>}
        </Alert.Content>
      </Alert>
      <div className="flex flex-col gap-1.5">
        {r.model && <Line label="Model">{r.model}</Line>}
        {!!r.status && <Line label="Status code">{r.status}</Line>}
        <Line label="Latency">First token {formatLatency(r.ttfb_ms)} · Total {formatLatency(r.duration_ms)}</Line>
        {(r.credit_known !== undefined || r.credit != null) && <Line label="Credits charged">{r.credit_known === false ? 'Unknown' : `${chargeText(r.credit ?? 0)} ${r.credit_unit || 'credit'}`}</Line>}
        {r.tokens_known !== undefined && <Line label="Tokens">{r.tokens_known ? `Input ${r.prompt_tokens} · Output ${r.completion_tokens}` : 'Not returned by upstream, unknown'}</Line>}
      </div>
      {reply && (
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted">Upstream reply</span>
          <Surface variant="secondary" className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all rounded-xl px-3 py-2 text-sm">{reply}</Surface>
        </div>
      )}
    </div>
  )
}
