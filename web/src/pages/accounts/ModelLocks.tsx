// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 模型锁池：被上游按模型限流的模型（哪些模型不能用、锁了几个号、还要锁多久）。
// 账号表回答「哪个账号不能用」，这里回答「哪个模型不能用」。窄屏换成卡片。
import { Chip, Surface, Table, useMediaQuery } from '@heroui/react'
import { earliestUnlock, lockLeft, lockState, lockSummary } from '../../lib/modellocks'
import type { ModelLockRow } from '../../lib/types'
import { Hint } from '../../components/Hint'
import { Panel } from '../../components/Panel'

const realmLabel = (r: string) => (r === 'global' ? 'Global' : 'Domestic')

export function ModelLocks({ rows, now }: { rows: ModelLockRow[]; now: number }) {
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  if (!rows.length) return <Panel title="Model lock pool" desc="No model-level rate limiting right now; all models are servable" />
  const summary = lockSummary(rows)
  return (
    <Panel
      title="Model lock pool"
      desc="Which models are unavailable and for how long (excluding disabled and routing-paused accounts)"
      actions={<span className={`text-sm ${summary.bad ? 'text-danger' : 'text-warning'}`}>{summary.text}</span>}
    >
      {isDesktop ? (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label="Model lock pool" className="min-w-[900px]">
              <Table.Header>
                <Table.Column isRowHeader className="whitespace-nowrap">Model</Table.Column>
                <Table.Column className="whitespace-nowrap">Realm</Table.Column>
                <Table.Column className="whitespace-nowrap">Status</Table.Column>
                <Table.Column className="whitespace-nowrap text-right">Servable / Total</Table.Column>
                <Table.Column className="whitespace-nowrap text-right">Locked accounts</Table.Column>
                <Table.Column className="whitespace-nowrap text-right">Earliest unlock</Table.Column>
                <Table.Column className="whitespace-nowrap text-right">Full pool unlock</Table.Column>
                <Table.Column>Reason</Table.Column>
              </Table.Header>
              <Table.Body>
                {rows.map((r) => {
                  const st = lockState(r.state)
                  return (
                    <Table.Row key={r.realm + ':' + r.model} id={r.realm + ':' + r.model}>
                      <Table.Cell><span className="break-all font-mono">{r.model}</span></Table.Cell>
                      <Table.Cell className="whitespace-nowrap">{realmLabel(r.realm)}</Table.Cell>
                      <Table.Cell><Chip size="sm" variant="soft" color={st.color}>{st.label}</Chip></Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-right font-mono tabular-nums">{r.servable || 0} / {r.total || 0}</Table.Cell>
                      <Table.Cell className="text-right font-mono tabular-nums">{r.locked || 0}</Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-right font-mono tabular-nums">{lockLeft(earliestUnlock(r), now)}</Table.Cell>
                      <Table.Cell className="whitespace-nowrap text-right font-mono tabular-nums">{lockLeft(r.fully_unlock_at, now)}</Table.Cell>
                      <Table.Cell>
                        {r.reason ? <Hint tip={r.reason} className="line-clamp-2 max-w-72 break-all text-xs text-muted">{r.reason}</Hint> : <span className="text-muted">—</span>}
                      </Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => {
            const st = lockState(r.state)
            return (
              <Surface<'li'> key={r.realm + ':' + r.model} variant="secondary" render={(props) => <li {...props} />} className="flex flex-col gap-1 rounded-xl px-3 py-2 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="break-all font-mono">{r.model}</span>
                  <Chip size="sm" variant="soft" color={st.color} className="shrink-0">{st.label}</Chip>
                </div>
                <div className="text-xs text-muted tabular-nums">
                  {realmLabel(r.realm)} · Servable {r.servable || 0} / {r.total || 0} · Locked {r.locked || 0} accounts
                </div>
                <div className="text-xs tabular-nums">
                  Earliest unlock in {lockLeft(earliestUnlock(r), now)} · Full pool unlock in {lockLeft(r.fully_unlock_at, now)}
                </div>
                {r.reason && <div className="break-all text-xs text-muted">{r.reason}</div>}
              </Surface>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
