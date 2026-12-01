// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

import type { ReactNode } from 'react'
import { Button, Tooltip } from '@heroui/react'
import { isFrozen, type Health } from '../../lib/accounts'
import type { Account } from '../../lib/types'
import type { AccountAction } from './useAccountActions'

/**
 * 一排操作按钮（口径同上游旧面板）：禁用或冷却中给「解冻」，否则在「暂停选号 / 恢复选号」间切换；
 * 没禁用的号都给「禁用」。企业版没有个人成长体系（签到上游 400、成长任务 403），
 * 不给「签到」「任务」，「余额」改叫「额度」（刷新分配给这个号的企业额度）。
 * 国际版没有签到活动（上游 400「签到活动未开启或已过期」），也不给「签到」。
 */
export function AccountButtons({ a, health, busy, run, nowrap, compact, extra }: {
  a: Account
  health: Health
  /** 表格里一行放下，不折行（卡片和抽屉里允许折行） */
  nowrap?: boolean
  /** 按钮收紧间距（卡片用，按钮之间不留空隙，靠按钮自身的内边距隔开），放不下照样折行 */
  compact?: boolean
  /** 额外按钮（如抽屉里的「导出凭证」），放在「移除」之前，让危险操作留在最后 */
  extra?: ReactNode
  busy: string | null
  run: (a: Account, action: AccountAction) => void
}) {
  const btn = (action: AccountAction, label: string, opts: { variant?: 'ghost' | 'primary'; className?: string; ariaLabel?: string } = {}) => (
    <Button
      size="sm"
      variant={opts.variant ?? 'ghost'}
      aria-label={opts.ariaLabel}
      className={`${nowrap || compact ? 'px-2' : ''} ${opts.className ?? ''}`}
      isPending={busy === a.uid + ':' + action}
      onPress={() => run(a, action)}
    >
      {label}
    </Button>
  )
  return (
    <div className={`flex items-center ${nowrap ? 'flex-nowrap gap-0.5' : compact ? 'flex-wrap' : 'flex-wrap gap-1'}`}>
      {/* 今日已签仍可点：重新签到会顺带刷新余额 */}
      {!a.enterprise && a.realm !== 'global' && (a.checkin_done ? btn('checkin', 'Checked in', { className: 'text-muted', ariaLabel: 'Checked in today; click to check in again and refresh balance' }) : btn('checkin', 'Check in'))}
      {a.enterprise ? btn('balance', 'Quota', { ariaLabel: 'Refresh enterprise allocated quota' }) : btn('balance', 'Balance')}
      {!a.enterprise && btn('tasks', 'Tasks')}
      {btn('liveness', 'Liveness test', { ariaLabel: 'Liveness test: send this account the shortest chat to see if it works now' })}
      {isFrozen(health) ? btn('revive', 'Unfreeze', { variant: 'primary' })
        : a.paused ? btn('resume', 'Resume routing', { variant: 'primary' })
        : (
          <Tooltip delay={300}>
            {btn('pause', 'Pause routing')}
            <Tooltip.Content>{a.enterprise ? 'Stop routing, but keep alive / refresh quota as usual' : 'Stop routing, but keep check-in / activity reporting / keep-alive / balance refresh as usual'}</Tooltip.Content>
          </Tooltip>
        )}
      {!a.disabled && btn('disable', 'Disable')}
      {extra}
      {btn('remove', 'Remove', { className: 'text-danger' })}
    </div>
  )
}
