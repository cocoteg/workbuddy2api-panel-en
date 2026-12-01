// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 积分到期提醒：每个账号最近一批要过期的积分、到期前日均至少要耗多少。数据与积分构成页共用一份缓存。
// 逐账号实时查上游，账号一多打开页面就卡，所以打开账号池不自动查，只在点「检查」时查（同上游 8391a05）；
// 没查之前先用总览里各账号最早一批到期的快照顶上，不查上游（同上游 0ab6690）。
// 积分构成页查过的话直接显示那份，并标出数据是几分钟前的，免得把旧数据当实时。
import { useMemo } from 'react'
import { fmtTok } from '../../lib/format'
import { useNow } from '../../lib/hooks'
import { expiryTone, snapshotPackageAccounts, sortExpiryRows } from '../../lib/packages'
import { useAccountNames, usePackages } from '../../lib/queries'
import type { Account, PackageAccount } from '../../lib/types'
import { BusyButton, Empty, Loaded } from '../../components/Feedback'
import { InfoTip, Panel } from '../../components/Panel'

export function ExpiryReminder({ accounts }: { accounts: Account[] | null | undefined }) {
  const query = usePackages(false)
  const now = useNow(60_000)
  const snapshot = useMemo(() => snapshotPackageAccounts(accounts), [accounts])
  const n = query.data?.accounts?.length ?? 0
  const age = query.dataUpdatedAt ? Math.floor((now - query.dataUpdatedAt) / 60_000) : 0
  return (
    <Panel
      title={
        <span className="flex items-center gap-1">
          Credit expiry reminder
          <InfoTip label="About the expiry reminder">
            Credit packages from check-ins and tasks expire in about a month; any unused remainder is voided at expiry. Subscription and trial packages refresh periodically, counted from the refresh moment (whether unused amounts roll over is unconfirmed). This estimates per account using the batch expiring soonest:
            Daily burn needed = that batch&apos;s remainder ÷ days until expiry. Upstream deducts by expiry order (FEFO), so the soonest-expiring batches are consumed first.
          </InfoTip>
        </span>
      }
      desc={
        !query.data
          ? snapshot.length + ' accounts · Local snapshot, earliest batch only; click "Check" to query upstream per account for all batches (takes a while with many accounts)'
          : n + ' accounts · ' + (age > 0 ? age + ' min ago, click "Check" to refresh' : 'Live upstream query')
      }
      actions={<BusyButton size="sm" variant="secondary" busy={query.isFetching} onPress={() => void query.refetch()}>Check</BusyButton>}
    >
      {query.data === undefined && !query.error ? (
        <Rows list={snapshot} now={now} />
      ) : (
        <Loaded query={query} rows={2}>{(d) => <Rows list={d.accounts || []} now={now} />}</Loaded>
      )}
    </Panel>
  )
}

const DOT = { danger: 'bg-danger', warning: 'bg-warning', success: 'bg-success' } as const

const dayWord = (days: number) => (days === 0 ? 'Expires today' : days === 1 ? 'Expires tomorrow' : 'Expires in ' + days + ' days')

function Rows({ list, now }: { list: PackageAccount[]; now: number }) {
  const names = useAccountNames()
  const rows = useMemo(() => sortExpiryRows(list, now), [list, now])
  if (!rows.length) return <Empty title="No accounts" />
  return (
    <div className="max-h-80 divide-y divide-separator overflow-y-auto overscroll-contain">
      {rows.map(({ a, r }) => (
        <div key={a.uid} className="flex items-start gap-3 py-2 text-sm">
          <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.error ? 'bg-muted' : DOT[r ? expiryTone(r.first.days) : 'success']}`} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:gap-3">
            <span className="shrink-0 truncate font-medium sm:w-36">{names.name(a.uid, a.nickname)}</span>
            {a.error ? (
              <span className="text-danger">Query failed: {a.error}</span>
            ) : !r ? (
              <span className="text-muted">No expiring credits</span>
            ) : (
              <div className="min-w-0">
                <span>
                  Next expiry <b className="font-mono tabular-nums">{r.first.date}</b> ({dayWord(r.first.days)}) · This batch{' '}
                  <b className="font-mono tabular-nums">{fmtTok(r.first.remain)}</b> credits · Daily burn needed before expiry ≥
                  <b className="font-mono tabular-nums">{fmtTok(r.daily)}</b>
                  {r.week > r.first.remain && <> · Total in next 7 days {fmtTok(r.week)}</>}
                </span>
                {r.next.length > 0 && (
                  <div className="text-xs text-muted">
                    {r.next.map((b) => 'Then ' + b.date.slice(5) + ' · ' + fmtTok(b.remain)).join('　')}
                    {r.count > 4 && '　and ' + r.count + ' more batches'}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
