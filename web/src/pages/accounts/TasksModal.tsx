// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 单个账号的积分任务：查询上游任务进度；「接受」为报名（幂等），「领取」在进度达标后可用，
// 可自动完成的任务给「一键完成」。所有操作走网关，无需外部脚本。
import { useState } from 'react'
import { Alert, Button, Chip, CloseButton, Modal, Table, toast, useMediaQuery } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { acct, post } from '../../lib/api'
import { toastError } from '../../lib/hooks'
import { qk, useTasks } from '../../lib/queries'
import { AUTO_TASKS } from '../../lib/tasks'
import type { AcceptAllResp, AutoAllItem, AutoResult, Task } from '../../lib/types'
import { BusyButton, Empty, Loaded } from '../../components/Feedback'
import { Hint } from '../../components/Hint'
import { useConfirm } from '../../components/useConfirm'

export function TasksModal({ uid, name, onClose }: { uid: string | null; name: string; onClose: () => void }) {
  const isDesktop = useMediaQuery('(min-width: 768px)')
  return (
    <Modal.Backdrop isOpen={!!uid} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size={isDesktop ? 'lg' : 'full'} scroll="inside">
        <Modal.Dialog className={isDesktop ? 'sm:max-w-5xl' : undefined}>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>Credit tasks <span className="text-sm font-normal text-muted">{name}</span></Modal.Heading>
            <p className="mt-1.5 text-sm text-muted">“Accept” signs up (idempotent); “Claim” becomes available once progress is met. Everything goes through the gateway — no external scripts needed.</p>
          </Modal.Header>
          {uid && <TasksBody key={uid} uid={uid} wide={isDesktop} onClose={onClose} />}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function badge(t: Task) {
  if (t.claimed) return <Chip size="sm" variant="soft" color="success">Claimed</Chip>
  if (t.claimable) return <Chip size="sm" variant="soft" color="warning">Claimable</Chip>
  if (t.locked) return <Chip size="sm" variant="soft">Locked</Chip>
  if (t.accept_status === 'accepted') return <Chip size="sm" variant="soft">In progress</Chip>
  return <Chip size="sm" variant="soft">Not accepted</Chip>
}

const progress = (t: Task) => {
  const cur = t.current ?? 0, tgt = t.target ?? 0
  return tgt ? cur + ' / ' + tgt : cur > 0 ? String(cur) : '—'
}

const reward = (t: Task) => {
  const parts = []
  if (t.credit) parts.push('+' + t.credit + ' credits')
  if (t.energy) parts.push('+' + t.energy + ' energy')
  if (t.reward_buddy) parts.push('Buddy')
  return parts.join(' ') || '—'
}

function TasksBody({ uid, wide, onClose }: { uid: string; wide: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const query = useTasks(uid)
  const [busy, setBusy] = useState<string | null>(null)
  const [autoAll, setAutoAll] = useState<AutoAllItem[] | null>(null)
  const [confirmEl, ask] = useConfirm()
  const reload = () => void qc.invalidateQueries({ queryKey: qk.tasks(uid) })

  const act = async (kind: 'accept' | 'claim' | 'auto', code: string) => {
    setBusy(kind + ':' + code)
    try {
      if (kind === 'auto') {
        // 一键完成：后端执行动作 → 回读进度 → 汇报（耗时可到分钟级，含真实对话）
        const r = await post<AutoResult>(acct(uid, 'tasks/auto'), { task_code: code })
        if (r.skipped) {
          toast.success(r.message || 'Skipped')
        } else {
          const advanced = r.progress_before !== r.progress_after
          let msg = r.message || 'Done'
          if (r.progress_after) msg += ` (progress ${r.progress_before} → ${r.progress_after})`
          if (r.claimed) msg += ', reward credited automatically'
          else if (r.claimable) msg += r.claim_error ? ', retry via “Claim”' : ''
          else if (r.attempt && !advanced) msg += "; progress didn't move — this task may need the official client"
          if (r.claimed || advanced) toast.success(msg)
          else toast.danger(msg)
        }
        void qc.invalidateQueries({ queryKey: qk.overview })
      } else if (kind === 'claim') {
        await post(acct(uid, 'tasks/claim'), { task_code: code })
        toast.success('Reward claimed')
        void qc.invalidateQueries({ queryKey: qk.overview })
      } else {
        await post(acct(uid, 'tasks/accept'), { task_codes: [code] })
        toast.success('Task accepted')
      }
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(null)
      reload()
    }
  }

  const acceptAll = async () => {
    setBusy('accept_all')
    try {
      const r = await post<AcceptAllResp>(acct(uid, 'tasks/accept_all'))
      const n = r.accepted || 0
      if (r.failed?.length) toast.danger(`Accepted ${n}, ${r.failed.length} rejected by upstream (retryable)`, { description: r.failed.join('、') })
      else toast.success(n ? `Accepted ${n} tasks` : r.message || 'All tasks already accepted')
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(null)
      reload()
    }
  }

  const runAutoAll = async () => {
    setBusy('auto_all')
    setAutoAll(null)
    try {
      const r = await post<{ results: AutoAllItem[] | null }>(acct(uid, 'tasks/auto_all'))
      setAutoAll(r.results || [])
      void qc.invalidateQueries({ queryKey: qk.overview })
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(null)
      reload()
    }
  }

  const actionFor = (t: Task) => {
    if (t.claimed || t.locked) return null
    const b = (kind: 'accept' | 'claim' | 'auto', label: string, variant: 'primary' | 'secondary') => (
      <BusyButton size="sm" variant={variant} busy={busy === kind + ':' + t.task_code} isDisabled={!!busy && busy !== kind + ':' + t.task_code}
        onPress={() => void act(kind, t.task_code)}>{label}</BusyButton>
    )
    if (t.claimable) return b('claim', 'Claim', 'primary')
    if (AUTO_TASKS[t.task_code]) return b('auto', 'Auto complete', 'primary')
    if (t.accept_status === 'accepted') return null
    return b('accept', 'Accept', 'secondary')
  }

  return (
    <>
      <Modal.Body className="flex flex-col gap-4">
        {autoAll && <AutoAllResult items={autoAll} onDismiss={() => setAutoAll(null)} />}
        <Loaded query={query} rows={6}>
          {(d) => {
            // 有进度或可领取的排前面，已领取沉底——一眼看到「现在该做什么」
            const list = [...(d.tasks || [])].sort((a, b) =>
              Number(!!a.claimed) - Number(!!b.claimed) || Number(!!b.claimable) - Number(!!a.claimable) ||
              String(a.task_code).localeCompare(String(b.task_code)))
            if (!list.length) return <Empty title="No tasks for this account" />
            const guide = (t: Task) => [t.task_desc || t.description, AUTO_TASKS[t.task_code] && 'Auto: ' + AUTO_TASKS[t.task_code], t.jump_url && 'Link: ' + t.jump_url].filter(Boolean).join('\n')
            if (!wide) {
              return (
                <ul className="flex flex-col divide-y divide-separator">
                  {list.map((t) => (
                    <li key={t.task_code} className="flex flex-col gap-1.5 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium">{t.title || t.task_code}</span>
                        {badge(t)}
                      </div>
                      <span className="font-mono text-xs text-muted">{t.task_code}{t.tag ? ' · ' + t.tag : ''}</span>
                      {guide(t) && <p className="whitespace-pre-line text-xs text-muted">{guide(t)}</p>}
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="tabular-nums text-muted">Progress {progress(t)} · {reward(t)}</span>
                        {actionFor(t)}
                      </div>
                    </li>
                  ))}
                </ul>
              )
            }
            return (
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content aria-label="Credit tasks">
                    <Table.Header>
                      <Table.Column isRowHeader>Task</Table.Column>
                      <Table.Column>Progress</Table.Column>
                      <Table.Column>Reward</Table.Column>
                      <Table.Column>Status</Table.Column>
                      <Table.Column className="w-0"> </Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {list.map((t) => (
                        <Table.Row key={t.task_code} id={t.task_code}>
                          <Table.Cell>
                            <div className="flex max-w-md flex-col gap-0.5">
                              <span className="font-medium">{t.title || t.task_code}</span>
                              <span className="font-mono text-xs text-muted">{t.task_code}{t.tag ? ' · ' + t.tag : ''}</span>
                              {guide(t) && <Hint tip={guide(t)} className="line-clamp-3 whitespace-pre-line text-xs text-muted">{guide(t)}</Hint>}
                            </div>
                          </Table.Cell>
                          <Table.Cell className="whitespace-nowrap tabular-nums">{progress(t)}</Table.Cell>
                          <Table.Cell className="whitespace-nowrap">{reward(t)}</Table.Cell>
                          <Table.Cell>{badge(t)}</Table.Cell>
                          <Table.Cell>{actionFor(t)}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            )
          }}
        </Loaded>
      </Modal.Body>
      <Modal.Footer className="flex-wrap">
        <Button variant="tertiary" onPress={onClose}>Close</Button>
        <Button variant="secondary" isDisabled={!!busy} onPress={reload}>Refresh</Button>
        <BusyButton variant="secondary" busy={busy === 'accept_all'} isDisabled={!!busy && busy !== 'accept_all'} onPress={() => void acceptAll()}>Accept all</BusyButton>
        <BusyButton
          variant="primary"
          busy={busy === 'auto_all'}
          isDisabled={!!busy && busy !== 'auto_all'}
          onPress={() => ask({
            title: 'Auto-complete the auto-completable tasks?',
            body: 'Runs in order: backfill chat events, claim Buddy, glm-5.2 chat, try reporting. Takes about 1–2 minutes (includes real chats).',
            confirmLabel: 'Start',
            danger: false,
            onConfirm: () => void runAutoAll(),
          })}
        >
          {busy === 'auto_all' ? 'Running…' : 'Auto-complete tasks'}
        </BusyButton>
      </Modal.Footer>
      {confirmEl}
    </>
  )
}

const STATUS: Record<string, { label: string; color: 'success' | 'danger' | 'default' }> = {
  done: { label: 'Done', color: 'success' },
  error: { label: 'Failed', color: 'danger' },
  skipped: { label: 'Skipped', color: 'default' },
}

/** 「一键完成可自动任务」的逐项结果（原先只打印在浏览器控制台） */
function AutoAllResult({ items, onDismiss }: { items: AutoAllItem[]; onDismiss: () => void }) {
  const n = (s: string) => items.filter((x) => x.status === s).length
  const err = n('error')
  return (
    <Alert status={err ? 'warning' : 'success'}>
      <Alert.Indicator />
      <Alert.Content className="min-w-0">
        <Alert.Title>Finished: {n('done')} done, {n('skipped')} skipped{err ? ', ' + err + ' failed' : ''}</Alert.Title>
        <Alert.Description>
          <ul className="mt-2 flex max-h-64 flex-col gap-1.5 overflow-y-auto">
            {items.map((it, i) => {
              const st = STATUS[it.status] ?? { label: it.status, color: 'default' as const }
              return (
                <li key={i} className="flex items-start gap-2 text-xs">
                  <Chip size="sm" variant="soft" color={st.color} className="shrink-0">{st.label}</Chip>
                  <span className="min-w-0">
                    <span className="font-mono">{it.task_code}</span>
                    {it.message && <span className="text-muted"> — {it.message}</span>}
                  </span>
                </li>
              )
            })}
          </ul>
        </Alert.Description>
      </Alert.Content>
      <CloseButton aria-label="Dismiss results" onPress={onDismiss} />
    </Alert>
  )
}
