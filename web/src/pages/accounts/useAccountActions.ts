// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 单个账号的运维动作（签到 / 刷新余额 / 查看任务 / 测活 / 解冻 / 暂停与恢复选号 / 禁用 / 移除），账号表、手机卡片、详情抽屉共用。
import { useState } from 'react'
import { toast } from '@heroui/react'
import { useQueryClient } from '@tanstack/react-query'
import { accountName, creditsText } from '../../lib/accounts'
import { acct, post } from '../../lib/api'
import { toastError } from '../../lib/hooks'
import { qk } from '../../lib/queries'
import type { Account } from '../../lib/types'
import { useConfirm } from '../../components/useConfirm'

export type AccountAction = 'checkin' | 'balance' | 'tasks' | 'liveness' | 'revive' | 'pause' | 'resume' | 'disable' | 'remove'

interface CheckinResp { credits?: number; credits_total?: number; checkin_message?: string; balance_error?: string }

/** openTasks、openLiveness 打开任务弹窗、测活弹窗（两个弹窗由账号页管） */
export function useAccountActions(openTasks: (uid: string) => void, openLiveness: (uid: string) => void) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmEl, ask] = useConfirm()

  const exec = async (uid: string, action: Exclude<AccountAction, 'tasks' | 'liveness'>, enterprise = false) => {
    setBusy(uid + ':' + action)
    try {
      if (action === 'checkin') {
        const r = await post<CheckinResp>(acct(uid, 'checkin'))
        const credits = r.credits != null ? ', credits ' + creditsText(r.credits, r.credits_total) : ''
        toast.success('Check-in done' + credits + (r.checkin_message ? ' (' + r.checkin_message + ')' : ''))
      } else if (action === 'balance') {
        const r = await post<CheckinResp>(acct(uid, 'balance'))
        toast.success((enterprise ? 'Quota updated: ' : 'Balance updated: ') + creditsText(r.credits, r.credits_total))
      } else if (action === 'revive') {
        await post(acct(uid, 'revive'))
        toast.success('Unfrozen')
      } else if (action === 'pause') {
        await post(acct(uid, 'pause'))
        toast.success(enterprise ? 'Routing paused (keep-alive continues)' : 'Routing paused (check-in / keep-alive continue)')
      } else if (action === 'resume') {
        await post(acct(uid, 'resume'))
        toast.success('Routing resumed')
      } else if (action === 'disable') {
        await post(acct(uid, 'disable'))
        toast.success('Disabled')
      } else {
        const r = await post<{ file_error?: string }>(acct(uid, 'remove'))
        toast.success(r.file_error ? 'Removed (credential file deletion failed: ' + r.file_error + ')' : 'Removed')
      }
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(null)
      void qc.invalidateQueries({ queryKey: qk.overview })
    }
  }

  const run = (a: Account, action: AccountAction) => {
    if (action === 'tasks') return openTasks(a.uid)
    if (action === 'liveness') return openLiveness(a.uid)
    if (action === 'remove') {
      return ask({
        title: 'Remove account "' + accountName(a) + '"?',
        body: 'Removing an account deletes its pool state and the credential file under auths/, and cannot be undone.',
        confirmLabel: 'Remove',
        onConfirm: () => void exec(a.uid, 'remove'),
      })
    }
    if (action === 'disable') {
      return ask({
        title: 'Disable account "' + accountName(a) + '"?',
        body: 'A disabled account stops participating in routing (keep-alive tasks are skipped by default) and needs manual unfreezing to recover. To temporarily step aside while keeping the account alive, use "Pause routing" instead.',
        confirmLabel: 'Disable',
        onConfirm: () => void exec(a.uid, 'disable'),
      })
    }
    void exec(a.uid, action, !!a.enterprise)
  }

  return { busy, run, confirmEl }
}
