// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 更新提醒与一键更新：升级后第一次打开弹「本次更新」，有新版本时弹「有新版本」（列出新版本的变更，
// 能一键更新就给「更新到 vX」按钮，否则给手动升级方法）。每条提醒在本浏览器只自动弹一次（记在 localStorage），
// 没升级前侧栏一直有「有新版本」入口可以再打开；点侧栏版本号打开「版本信息」，可立即检查、退回自带版本。
// 条目来自网关解析的 docs/CHANGELOG.md：「本次更新」取二进制内嵌的那份，「有新版本」取网关定时从 GitHub 读到的那份。
// 一键更新由网关下载、校验后原地重启（internal/selfupdate），本页轮询到新版本上线后自动刷新。
import { useEffect, useState, type ReactNode } from 'react'
import { Circle, CircleCheckFill } from '@gravity-ui/icons'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, Button, buttonVariants, Chip, Label, Link, ListBox, Modal, ProgressBar, Select, Spinner, Surface, Tooltip, toast, Typography } from '@heroui/react'
import { post } from '../lib/api'
import { fmtBytes, dateTime } from '../lib/format'
import { toastError, useNow } from '../lib/hooks'
import { qk, useVersion } from '../lib/queries'
import {
  DISMISSED_UPDATE_KEY, SEEN_VERSION_KEY, dockerImageTag, inlineParts, isPrerelease, pickNotice, readStored, restartOutcome, shouldRecordSeen, updateBusy, updateProgress, writeStored,
  type NoticeMode, type PendingRestart, type UpdateStep,
} from '../lib/update'
import { LICENSE_URL, NOTICE_URL, REPO_URL, UPSTREAMS } from '../lib/notice'
import type { Release, SelfUpdatePhase, SelfUpdateStatus, UpdateChannel, VersionResp } from '../lib/types'
import { BusyButton } from './Feedback'
import { useConfirm } from './useConfirm'

const DOCS_URL = 'https://github.com/yreidev/workbuddy2api-panel/blob/main/docs/'
const CHANGELOG_URL = DOCS_URL + 'CHANGELOG.md'
const UPGRADE_DOC_URL = DOCS_URL + 'deployment.md#升级备份与停机'
/** 正文里的链接：带常驻下划线，和普通文字区分开 */
const TEXT_LINK = 'underline decoration-muted/50 underline-offset-2'
/** 重启等了这么久还没恢复，提示去看日志 */
const SLOW_RESTART_SEC = 120

/** 手动打开的窗：侧栏「有新版本」→ update，侧栏版本号 → about */
export type ManualPanel = 'update' | 'about' | null

/** 侧栏的「有新版本」入口：没有新版本或关了更新检查时不显示；侧栏折叠时收缩为提示圆点 */
export function UpdateBadge({ onPress, compact = false }: { onPress: () => void; compact?: boolean }) {
  const { data } = useVersion()
  if (!data?.update_available) return null
  if (compact) {
    return (
      <Tooltip delay={120}>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={`New version v${data.latest}`}
          onPress={onPress}
          className="size-6 min-w-6 rounded-full"
        >
          <span className="size-2 rounded-full bg-accent" />
        </Button>
        <Tooltip.Content placement="right">New version v{data.latest}</Tooltip.Content>
      </Tooltip>
    )
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      onPress={onPress}
      className="h-auto min-w-0 rounded-full bg-accent-soft px-1.5 py-px text-[11px] font-medium text-accent-soft-foreground hover:opacity-80"
    >
      New version v{data.latest}
    </Button>
  )
}

export function UpdateNotice({ manual, onManualChange }: { manual: ManualPanel; onManualChange: (m: ManualPanel) => void }) {
  const qc = useQueryClient()
  const { data } = useVersion()
  const [storedSeen, setStoredSeen] = useState(() => readStored(SEEN_VERSION_KEY))
  const [dismissed, setDismissed] = useState(() => readStored(DISMISSED_UPDATE_KEY))
  // pending 在进度窗关掉后仍保留：等太久关掉了窗，网关之后恢复到目标版本照样自动刷新
  const [pending, setPending] = useState<PendingRestart | null>(null)
  const [progressOpen, setProgressOpen] = useState(false)
  const [confirmEl, ask] = useConfirm()

  // 第一次打开、降级或没有新条目：不弹窗，直接把当前版本记为看过
  const autoSeen = data && shouldRecordSeen(data, storedSeen) ? data.version : null
  useEffect(() => {
    if (autoSeen) writeStored(SEEN_VERSION_KEY, autoSeen)
  }, [autoSeen])
  const seen = autoSeen ?? storedSeen

  // 新版上线：刷新页面拿新前端，刷新后按版本变化弹「本次更新」
  const outcome = pending ? restartOutcome(pending, data) : null
  useEffect(() => {
    if (outcome === 'done') window.location.reload()
  }, [outcome])

  const auto = data ? pickNotice(data, seen, dismissed) : null
  const mode: NoticeMode | 'about' | 'progress' | null = pending && progressOpen ? 'progress'
    : manual === 'about' ? 'about'
    : manual === 'update' && data?.update_available ? 'update'
    : auto

  const closeWhatsNew = () => {
    if (!data) return
    writeStored(SEEN_VERSION_KEY, data.version)
    setStoredSeen(data.version)
  }
  const closeUpdate = () => {
    if (data?.latest) {
      writeStored(DISMISSED_UPDATE_KEY, data.latest)
      setDismissed(data.latest)
    }
    onManualChange(null)
  }

  /** 已经开始：缓存里的阶段先改成和网关一致（免得用发起前的 idle 误判），再盯着进度 */
  const begin = (kind: PendingRestart['kind'], target: string, phase: SelfUpdatePhase) => {
    qc.setQueryData<VersionResp>(qk.version, (old) => old?.self_update
      ? { ...old, self_update: { ...old.self_update, phase, target, error: undefined, done: 0, total: 0 } }
      : old)
    setPending({ kind, target, startedAt: Date.now() })
    setProgressOpen(true)
    onManualChange(null)
    void qc.invalidateQueries({ queryKey: qk.version })
  }

  const askUpdate = (su: SelfUpdateStatus, version: string) => ask({
    title: `Update to v${version}?`,
    danger: false,
    confirmLabel: 'Update and restart',
    body: (
      <>
        {isPrerelease(version) && <>v{version} is a prerelease, still in testing.</>}
        The gateway will download v{version} from GitHub, verify its sha256 and trial-run it before restarting: it stops accepting new requests, in-flight requests wait at most {su.grace_sec} seconds,
        and it usually recovers within a minute — the page refreshes automatically. The new binary goes into the data directory's <Code>bin/</Code>, the image is unchanged; you can roll back to
        v{su.base} later in 'Version info'.
      </>
    ),
    onConfirm: () => {
      post('update', { version }).then(() => begin('update', version, 'downloading'), (e) => toastError(e, 'Could not start the update: '))
    },
  })

  const askRollback = (su: SelfUpdateStatus) => ask({
    title: `Roll back to v${su.base}?`,
    confirmLabel: 'Roll back and restart',
    body: <>Removes the panel-installed v{data?.version}; after restart it runs the built-in v{su.base}. In-flight requests wait at most {su.grace_sec} seconds.</>,
    onConfirm: () => {
      post<{ restarting: boolean }>('update/rollback').then(
        (r) => r.restarting ? begin('rollback', su.base, 'restarting') : void qc.invalidateQueries({ queryKey: qk.version }),
        (e) => toastError(e, 'Rollback failed: '),
      )
    },
  })

  const whatsNew = data?.whats_new || []
  const updates = data?.updates || []
  const su = data?.self_update
  const canSelfUpdate = !!(su?.supported && data?.latest)
  return (
    <>
      <NoticeModal
        open={mode === 'whatsnew'}
        onClose={closeWhatsNew}
        title={'Updated to v' + (data?.version ?? '')}
        desc={
          seen === null ? `v${data?.version} includes the following changes.`
            : whatsNew.length > 1 ? `Upgraded from v${seen} to v${data?.version}, including changes from ${whatsNew.length} versions.`
            : 'This upgrade includes the following changes.'
        }
        footer={
          <>
            <ExternalButton href={CHANGELOG_URL} variant="ghost">Full changelog</ExternalButton>
            <Button variant="primary" slot="close">Got it</Button>
          </>
        }
      >
        <ReleaseList releases={whatsNew} />
      </NoticeModal>
      <NoticeModal
        open={mode === 'update'}
        onClose={closeUpdate}
        title={'New version v' + (data?.latest ?? '')}
        desc={`Currently v${data?.version ?? ''}. Changes in the new version below; ${canSelfUpdate ? 'you can update with one click, or upgrade manually using the method at the end' : 'upgrade instructions are at the end'}.`}
        footer={
          <>
            {data?.release_url && <ExternalButton href={data.release_url} variant="ghost">View release</ExternalButton>}
            <Button variant={canSelfUpdate ? 'secondary' : 'primary'} slot="close">Got it</Button>
            {canSelfUpdate && su && data?.latest && (
              <Button variant="primary" onPress={() => askUpdate(su, data.latest!)}>Update to v{data.latest}</Button>
            )}
          </>
        }
      >
        {su?.phase === 'failed' && su.error && (
          <Alert status="danger" className="mb-4">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>The last one-click update failed</Alert.Title>
              <Alert.Description>{su.error}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        <ReleaseList releases={updates} />
        <UpgradeSteps su={su} latest={data?.latest} />
      </NoticeModal>
      <AboutModal
        open={mode === 'about'}
        onClose={() => onManualChange(null)}
        data={data}
        onShowUpdate={() => onManualChange('update')}
        onRollback={askRollback}
      />
      <ProgressModal
        open={mode === 'progress'}
        pending={pending}
        outcome={outcome}
        data={data}
        onClose={() => setProgressOpen(false)}
      />
      {confirmEl}
    </>
  )
}

/** 新标签页打开的外链，带常驻下划线 */
function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>{children}</Link>
}

function NoticeModal({ open, onClose, title, desc, footer, children }: {
  open: boolean
  onClose: () => void
  title: string
  desc?: string
  footer: ReactNode
  children: ReactNode
}) {
  return (
    <Modal.Backdrop isOpen={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="md" scroll="inside" placement="auto">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
            {desc && <p className="mt-1.5 text-sm text-muted">{desc}</p>}
          </Modal.Header>
          <Modal.Body>{children}</Modal.Body>
          <Modal.Footer className="flex-wrap">{footer}</Modal.Footer>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

/** 版本信息：当前跑的是哪一份、最新版本、立即检查、退回自带版本 */
function AboutModal({ open, onClose, data, onShowUpdate, onRollback }: {
  open: boolean
  onClose: () => void
  data?: VersionResp
  onShowUpdate: () => void
  onRollback: (su: SelfUpdateStatus) => void
}) {
  const qc = useQueryClient()
  const [checking, setChecking] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [savingChannel, setSavingChannel] = useState(false)
  const su = data?.self_update
  const channel: UpdateChannel = data?.update_channel === 'prerelease' ? 'prerelease' : 'stable'

  const switchChannel = async (next: UpdateChannel) => {
    if (next === channel) return
    setSavingChannel(true)
    try {
      const r = await post<VersionResp>('version/channel', { channel: next })
      qc.setQueryData<VersionResp>(qk.version, (old) => ({ ...r, whats_new: old?.whats_new ?? r.whats_new }))
      toast.success(next === 'prerelease' ? 'Switched to the prerelease channel' : 'Switched to the stable channel')
      void qc.invalidateQueries({ queryKey: qk.config })
    } catch (e) {
      toastError(e, 'Failed to switch update channel: ')
    } finally {
      setSavingChannel(false)
    }
  }

  const checkNow = async () => {
    setChecking(true)
    try {
      const r = await post<VersionResp>('version/check')
      if (r.check_error) toast.danger('Failed to check for updates: ' + r.check_error)
      else if (r.update_available) toast.success(`New version v${r.latest} available`)
      else if (r.latest && r.version !== r.latest) toast.success(`Current version (v${r.version}) is newer than the channel's latest v${r.latest}`)
      else toast.success('Already on the latest version')
      await qc.invalidateQueries({ queryKey: qk.version })
    } catch (e) {
      toastError(e, 'Failed to check for updates: ')
    } finally {
      setChecking(false)
    }
  }
  // 自动退回后留下的那份：删掉，提示也随之消失
  const removeFailed = async () => {
    setRemoving(true)
    try {
      await post('update/rollback')
      toast.success('Removed the panel-installed copy')
      await qc.invalidateQueries({ queryKey: qk.version })
    } catch (e) {
      toastError(e, 'Failed to delete: ')
    } finally {
      setRemoving(false)
    }
  }

  const latest = !data?.update_check ? 'Update check is off (Settings → Service → Check for updates)'
    : data.latest ? (
      data.update_available ? `v${data.latest} (new version available)`
        : data.version !== data.latest ? `v${data.latest} (current version is newer)`
        : `v${data.latest} (already latest)`
    )
    : data.check_error ? 'Not read yet' : 'Read about a minute after startup'
  return (
    <NoticeModal
      open={open}
      onClose={onClose}
      title="Version info"
      footer={
        <>
          {su?.override && <Button variant="danger-soft" onPress={() => onRollback(su)}>Roll back to v{su.base}</Button>}
          {data?.update_check && <BusyButton variant="secondary" busy={checking} onPress={() => void checkNow()}>Check now</BusyButton>}
          {data?.update_available
            ? <Button variant="primary" onPress={onShowUpdate}>View new version</Button>
            : <Button variant="primary" slot="close">Close</Button>}
        </>
      }
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-sm text-foreground">
        <dt className="text-muted">Current version</dt>
        <dd className="flex flex-wrap items-center gap-2">
          v{data?.version}
          {su && <Chip size="sm" variant="soft" color={su.override ? 'accent' : 'default'}>{su.override ? 'Panel-installed' : 'Built-in'}</Chip>}
        </dd>
        {su?.override && (
          <>
            <dt className="text-muted">Built-in</dt>
            <dd>v{su.base}</dd>
          </>
        )}
        {data?.update_check && (
          <>
            <dt className="self-center text-muted">Update channel</dt>
            <dd>
              <Select
                aria-label="Update channel"
                variant="secondary"
                value={channel}
                isDisabled={savingChannel || updateBusy(su)}
                onChange={(v) => {
                  if (v === 'stable' || v === 'prerelease') void switchChannel(v)
                }}
                className="w-full max-w-64"
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item id="stable" textValue="Stable (stable releases only)">Stable (stable releases only)<ListBox.ItemIndicator /></ListBox.Item>
                    <ListBox.Item id="prerelease" textValue="Prerelease (includes alpha / beta / rc)">Prerelease (includes alpha / beta / rc)<ListBox.ItemIndicator /></ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>
            </dd>
          </>
        )}
        <dt className="text-muted">Latest version</dt>
        <dd>{latest}</dd>
        {data?.update_check && (
          <>
            <dt className="text-muted">Last check</dt>
            <dd>
              {data.checked_at ? dateTime(Date.parse(data.checked_at)) : '—'}
              {data.check_error && <span className="block text-danger">Last failure: {data.check_error}</span>}
            </dd>
          </>
        )}
        <dt className="text-muted">One-click update</dt>
        <dd>{!su ? 'Not available' : su.supported ? 'Available' : su.reason}</dd>
        <dt className="text-muted">License</dt>
        <dd>
          <ExtLink href={LICENSE_URL}>AGPL-3.0-only</ExtLink>, with <ExtLink href={NOTICE_URL}>attribution terms</ExtLink>
        </dd>
        <dt className="text-muted">Source code</dt>
        <dd><ExtLink href={REPO_URL}>yreidev/workbuddy2api-panel</ExtLink></dd>
      </dl>
      <p className="mt-4 text-xs text-muted">
        © 2026 yreidev and contributors, based on {UPSTREAMS.map((u, i) => (
          <span key={u.name}>{i > 0 && ' and '}<ExtLink href={u.url}>{u.name}</ExtLink></span>
        ))}.
        This program is provided as-is, without any warranty. You may copy, modify and distribute it under AGPL-3.0; when copying or modifying, keep the copyright notices and credit the source in docs and UI, with a link.
      </p>
      {su?.rolled_back && (
        <Alert status="warning" className="mt-4">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>The panel-installed version failed to run</Alert.Title>
            <Alert.Description>{su.rolled_back}. You can remove that copy and update again with the next version.</Alert.Description>
            <BusyButton className="mt-2" size="sm" variant="secondary" busy={removing} onPress={() => void removeFailed()}>Remove it</BusyButton>
          </Alert.Content>
        </Alert>
      )}
      {su?.phase === 'failed' && su.error && (
        <Alert status="danger" className="mt-4">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>The last one-click update failed</Alert.Title>
            <Alert.Description>{su.error}</Alert.Description>
          </Alert.Content>
        </Alert>
      )}
    </NoticeModal>
  )
}

/** 一键更新 / 退回的进度：进行中不能关；失败或等太久才给关闭按钮 */
function ProgressModal({ open, pending, outcome, data, onClose }: {
  open: boolean
  pending: PendingRestart | null
  outcome: ReturnType<typeof restartOutcome> | null
  data?: VersionResp
  onClose: () => void
}) {
  const title = pending?.kind === 'rollback' ? `Rolling back to v${pending.target}` : `Updating to v${pending?.target ?? ''}`
  const ended = outcome === 'failed' || outcome === 'elsewhere'
  return (
    <Modal.Backdrop isOpen={open} isDismissable={false} isKeyboardDismissDisabled onOpenChange={(v) => { if (!v) onClose() }}>
      <Modal.Container size="sm" placement="auto">
        <Modal.Dialog>
          <Modal.Header>
            <Modal.Heading>{title}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>{pending && <ProgressBody pending={pending} outcome={outcome} data={data} onClose={onClose} />}</Modal.Body>
          {ended && (
            <Modal.Footer>
              <Button variant="primary" slot="close">Close</Button>
            </Modal.Footer>
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function ProgressBody({ pending, outcome, data, onClose }: {
  pending: PendingRestart
  outcome: ReturnType<typeof restartOutcome> | null
  data?: VersionResp
  onClose: () => void
}) {
  const now = useNow(1000)
  const su = data?.self_update
  if (outcome === 'failed') {
    return (
      <Alert status="danger">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Update failed</Alert.Title>
          <Alert.Description>{su?.error}. The running gateway was not affected; you can try again later.</Alert.Description>
        </Alert.Content>
      </Alert>
    )
  }
  if (outcome === 'elsewhere') {
    return (
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Gateway restarted, but is running v{data?.version}</Alert.Title>
          <Alert.Description>{su?.rolled_back || `Could not switch to v${pending.target}; see the run log for details.`}</Alert.Description>
        </Alert.Content>
      </Alert>
    )
  }

  const waited = Math.max(0, Math.round((now - pending.startedAt) / 1000))
  const { steps, percent } = updateProgress(pending.kind, su)
  const active = steps.find((x) => x.state === 'active') ?? steps[steps.length - 1]
  const restarting = active.key === 'restart'
  const hint = restarting
    ? `The gateway is shutting down gracefully (in-flight requests wait at most ${su?.grace_sec ?? 5} seconds) and switching versions; the page will refresh automatically once it recovers.`
    : 'It only restarts after the sha256 check and trial run pass; a failure midway does not affect the running gateway.'
  return (
    <div className="flex flex-col gap-4">
      <ProgressBar
        aria-label={active.label}
        className="w-full"
        isIndeterminate={percent === null}
        value={percent ?? undefined}
      >
        <Label>{active.label}</Label>
        {percent !== null && <ProgressBar.Output />}
        <ProgressBar.Track>
          <ProgressBar.Fill />
        </ProgressBar.Track>
      </ProgressBar>
      <ol className="flex flex-col gap-2 text-sm">
        {steps.map((x) => <StepRow key={x.key} step={x} detail={stepDetail(x, su, waited)} />)}
      </ol>
      <p className="text-sm text-muted">{hint}</p>
      {restarting && waited >= SLOW_RESTART_SEC && (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Waited {waited} seconds and it has not recovered yet</Alert.Title>
            <Alert.Description>
              Check the gateway log (Docker: <Code>docker logs</Code>). If the new version fails to run stably 3 times in a row it automatically rolls back to the built-in version; the page will still refresh automatically after recovery.
            </Alert.Description>
            <Button className="mt-2" size="sm" variant="secondary" onPress={onClose}>Close for now</Button>
          </Alert.Content>
        </Alert>
      )}
    </div>
  )
}

/** 步骤右侧的小字：下载显示字节数（下完了也留着，下得太快没看到进度时能看到下了多少），重启显示已等多久 */
function stepDetail(step: UpdateStep, su: SelfUpdateStatus | undefined, waited: number): string {
  if (step.key === 'download' && step.state !== 'todo') {
    const done = su?.done || 0
    const total = su?.total || 0
    if (step.state === 'done') return fmtBytes(total || done)
    return total > 0 ? `${fmtBytes(done)} / ${fmtBytes(total)}` : done > 0 ? fmtBytes(done) : ''
  }
  if (step.key === 'restart' && step.state === 'active') return `Waited ${waited} seconds`
  return ''
}

function StepRow({ step, detail }: { step: UpdateStep; detail: string }) {
  return (
    <li className="flex items-center gap-2">
      {step.state === 'done' ? <CircleCheckFill className="size-4 shrink-0 text-success" />
        : step.state === 'active' ? <Spinner size="sm" color="current" className="size-4 shrink-0 text-accent" />
        : <Circle className="size-4 shrink-0 text-muted" />}
      <span className={step.state === 'todo' ? 'text-muted' : 'text-foreground'}>{step.label}</span>
      {detail && <span className="ml-auto text-xs text-muted tabular-nums">{detail}</span>}
    </li>
  )
}

function ReleaseList({ releases }: { releases: Release[] }) {
  return (
    <div className="flex flex-col gap-5">
      {releases.map((r) => (
        <section key={r.version} className="flex flex-col gap-2">
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
            <span>v{r.version}</span>
            {isPrerelease(r.version) && <Chip size="sm" variant="soft" color="warning">Prerelease</Chip>}
            {r.date && <span className="text-xs font-normal text-muted">{r.date}</span>}
          </h3>
          {r.summary && <p className="text-sm text-muted"><Inline text={r.summary} /></p>}
          {(r.groups || []).map((g, i) => (
            <div key={i}>
              {g.title && <p className="text-xs font-medium text-muted">{g.title}</p>}
              <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-sm text-foreground">
                {(g.items || []).map((it, j) => <li key={j}><Inline text={it} /></li>)}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

function UpgradeSteps({ su, latest }: { su?: SelfUpdateStatus; latest?: string }) {
  const pre = isPrerelease(latest)
  const imageTag = dockerImageTag(latest)
  return (
    <Surface<'section'> variant="secondary" render={(props) => <section {...props} />} className="mt-5 flex flex-col gap-2 rounded-xl p-3 text-sm text-foreground">
      <p className="font-medium">{su?.supported ? 'Manual upgrade' : 'How to upgrade'}</p>
      {su && !su.supported && <p className="text-muted">One-click update unavailable: {su.reason}</p>}
      <p>
        <span className="text-muted">docker run: </span>
        First <Code>docker pull ghcr.io/yreidev/workbuddy2api-panel:{imageTag}</Code>,
        {pre ? <>remove the old container, change the image tag to <Code>:{imageTag}</Code>, then <Code>docker run</Code> again</>
          : <>remove the old container, then <Code>docker run</Code> again with the original parameters</>}
      </p>
      <p>
        <span className="text-muted">Docker Compose: </span>
        In the repo directory, run <Code>git pull && docker compose up -d --build</Code>
      </p>
      <p>
        <span className="text-muted">Binary: </span>
        Download the package for your platform from the Releases page, replace <Code>wb2api</Code>, then restart
      </p>
      <p className="text-xs text-muted">
        Config, account credentials and <Code>data/</Code> are kept as-is. See the
        <Link href={UPGRADE_DOC_URL} target="_blank" rel="noopener noreferrer" className={'text-xs ' + TEXT_LINK}>deployment docs</Link>.
      </p>
    </Surface>
  )
}

function ExternalButton({ href, variant, children }: { href: string; variant: 'secondary' | 'ghost'; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant })}>
      {children}
    </a>
  )
}

function Code({ children }: { children: ReactNode }) {
  return <Typography.Code className="wrap-break-word rounded px-1 text-[0.85em]">{children}</Typography.Code>
}

function Inline({ text }: { text: string }) {
  return inlineParts(text, DOCS_URL).map((p, i) =>
    p.kind === 'code' ? <Code key={i}>{p.text}</Code>
      : p.kind === 'link' ? <Link key={i} href={p.href} target="_blank" rel="noopener noreferrer" className={'text-sm ' + TEXT_LINK}>{p.text}</Link>
      : <span key={i}>{p.text}</span>,
  )
}
