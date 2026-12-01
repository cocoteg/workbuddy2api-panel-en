// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

import { Disclosure } from '@heroui/react'
import { errorMessage } from '../lib/api'
import { fmtLocalDateTime, timeMs } from '../lib/format'
import { quotaAmount } from '../lib/providerQuota'
import { useProviderQuota } from '../lib/queries'
import type { ProviderAccount } from '../lib/types'
import { BusyButton } from './Feedback'

function fmtTime(iso?: string | null): string | null {
  const ms = timeMs(iso)
  return ms == null ? null : fmtLocalDateTime(ms)
}

export function ProviderQuota({ account }: { account: ProviderAccount }) {
  const quota = useProviderQuota(account)
  return <ProviderQuotaDetails account={account} quota={quota} />
}

export function ProviderQuotaDetails({ account, quota }: { account: ProviderAccount; quota: ReturnType<typeof useProviderQuota> }) {
  const { query, refresh } = quota
  const status = query.data
  const snapshot = status?.snapshot
  const error = refresh.error ? errorMessage(refresh.error) : query.error ? errorMessage(query.error) : status?.error
  const busy = query.isFetching || refresh.isPending
  const trae = account.targets.some((t) => t.startsWith('trae'))
  const expiresAt = fmtTime(snapshot?.expires_at)
  const refreshAt = fmtTime(snapshot?.refresh_at)
  const fetchedAt = fmtTime(snapshot?.fetched_at)
  const checkedAt = fmtTime(status?.checked_at)
  return <div className="flex flex-col gap-2 border-t border-separator pt-2 text-sm">
    <div className="flex items-center justify-between gap-2">
      <span className="font-medium">{trae ? 'Trae account quota' : 'Qoder account quota'}</span>
      <BusyButton size="sm" variant="ghost" busy={busy} onPress={() => refresh.mutate()}>Refresh quota</BusyButton>
    </div>
    {snapshot ? <>
      <p className="font-mono text-xl font-semibold tabular-nums">Remaining {quotaAmount(snapshot.balance, snapshot.unit)}</p>
      <p className="text-muted">Used {quotaAmount(snapshot.used, snapshot.unit)} · Total {quotaAmount(snapshot.total, snapshot.unit)}</p>
      {snapshot.exceeded && <p className="text-warning">Upstream reports quota exceeded</p>}
      {expiresAt && <p className="text-xs text-muted">Expires: {expiresAt}</p>}
      {refreshAt && <p className="text-xs text-muted">Resets: {refreshAt}</p>}
      {fetchedAt && <p className="text-xs text-muted">{error ? 'Last success: ' : 'Updated: '}{fetchedAt}</p>}
      {!!snapshot.packages?.length && <Disclosure>
        <Disclosure.Heading><Disclosure.Trigger className="inline-flex items-center gap-1 text-sm">Official quota packages ({snapshot.packages.length})<Disclosure.Indicator /></Disclosure.Trigger></Disclosure.Heading>
        <Disclosure.Content>
          <ul className="mt-2 space-y-3">{snapshot.packages.map((p, i) => {
            const startsAt = fmtTime(p.starts_at)
            const endsAt = fmtTime(p.ends_at)
            const pkgExpiresAt = fmtTime(p.expires_at)
            const pkgRefreshAt = fmtTime(p.refresh_at)
            return <li key={i} className="border-t border-separator pt-2 text-xs">
              <p className="font-medium">{p.name || `Quota package ${i + 1}`}{p.hidden ? ' (upstream hidden package)' : ''}</p>
              <p>Total {p.unlimited ? 'Unlimited' : quotaAmount(p.total, p.unit)} · Used {quotaAmount(p.used, p.unit)}</p>
              {startsAt && <p>Starts: {startsAt}</p>}
              {endsAt && <p>Benefits end: {endsAt}</p>}
              {pkgExpiresAt && <p>Package expires: {pkgExpiresAt}</p>}
              {pkgRefreshAt && <p>Next billing: {pkgRefreshAt}</p>}
            </li>
          })}</ul>
          <p className="mt-2 text-xs text-muted">Package usage and the summary are not fully reconciled yet; showing official values as-is.</p>
        </Disclosure.Content>
      </Disclosure>}
    </> : <p className="text-muted">{busy ? 'Fetching official quota…' : 'Quota not fetched'}</p>}
    {error && <p role="alert" className="break-words text-xs text-danger">{error}{snapshot ? '; showing last successful result.' : ''}{checkedAt ? ` (checked at ${checkedAt})` : ''}</p>}
    {trae && <p className="text-xs text-muted">Account summary; ownership of the Work/Code dedicated quota pools is unconfirmed.</p>}
  </div>
}
