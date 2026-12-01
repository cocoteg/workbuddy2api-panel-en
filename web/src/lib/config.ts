// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 配置页的字段定义：每个表单字段对应 config.json 里的一个路径（与旧版 CFG_MAP 一致），
// 按标签页分组。保存时只提交表单管理的键，后端深合并，未知键原样保留。
import type { StoreKind } from './storage'

export type FieldKind = 'text' | 'password' | 'number' | 'hours' | 'duration' | 'switch' | 'select'

export interface FieldDef {
  name: string
  path: string[]
  label: string
  kind: FieldKind
  hint?: string
  placeholder?: string
  /** 改动后要重启进程才生效 */
  restart?: boolean
  /**
   * 「覆盖型」文本字段：空串本身有意义（= 回落内置默认），清空也要提交（上游 issue #102）。
   * 其余文本字段保持「空 = 不提交」——没填通常是没改，当成清空会静默抹掉配置。
   * 刻意不给 api_key：清空它等于关掉整个鉴权，误触代价太大。
   */
  clearable?: boolean
  min?: number
  step?: number
  options?: { id: string; label: string }[]
}

export interface Section {
  title?: string
  fields: FieldDef[]
  /** 日志留存的一类：卡片下面显示这类现在的占用，并能清空 */
  store?: StoreKind
}

export interface ConfigTab {
  id: string
  label: string
  sections: Section[]
}

const hours = (name: string, key: string, label: string, placeholder: string, hint?: string): FieldDef =>
  ({ name, path: ['schedule', key], label, kind: 'hours', placeholder, hint })
const toggle = (name: string, path: string[], label: string, hint?: string, restart?: boolean): FieldDef =>
  ({ name, path, label, kind: 'switch', hint, restart })
const duration = (name: string, path: string[], label: string, placeholder: string, hint?: string, restart?: boolean): FieldDef =>
  ({ name, path, label, kind: 'duration', placeholder, hint, restart })
const num = (name: string, path: string[], label: string, placeholder: string, extra: Partial<FieldDef> = {}): FieldDef =>
  ({ name, path, label, kind: 'number', placeholder, ...extra })
/** 一类按天写文件的日志：开关、保留天数（0 = 永久）、容量上限 */
const archive = (prefix: string, label: string, hint: string, days: string, maxMB: string): FieldDef[] => [
  toggle(prefix + '_enabled', ['logging', prefix + '_enabled'], label, hint),
  num(prefix + '_retention_days', ['logging', prefix + '_retention_days'], 'Retention days', days, { min: 0, hint: '0 = keep forever (still capped by size); expired daily files are auto-deleted' }),
  num(prefix + '_max_mb', ['logging', prefix + '_max_mb'], 'Size cap (MiB)', maxMB, { min: 1, hint: 'When over the cap, the oldest files are deleted first' }),
]

export const CONFIG_TABS: ConfigTab[] = [
  {
    id: 'service',
    label: 'Service',
    sections: [{
      fields: [
        { name: 'listen', path: ['listen'], label: 'Listen address', kind: 'text', placeholder: ':7863', restart: true },
        { name: 'api_key', path: ['api_key'], label: 'API key', kind: 'password', placeholder: 'Empty = no auth', hint: 'Takes effect immediately (including the panel itself)' },
        num('package_detail_limit', ['panel', 'package_detail_limit'], 'Default per-account detail rows', '5', { min: 1, hint: 'The credit breakdown page shows by earliest expiry; remaining unused packages are aggregated' }),
        toggle('update_check', ['panel', 'update_check'], 'Check for updates', 'Reads the changelog from GitHub every 6 hours and notifies in the panel when a new version is available; when off, no more online checks'),
        {
          name: 'update_channel', path: ['panel', 'update_channel'], label: 'Update channel', kind: 'select',
          hint: 'Stable tracks stable releases only; prerelease also tracks alpha / beta / rc candidates — try new features early and switch back to stable anytime',
          options: [
            { id: 'stable', label: 'stable — Stable (default)' },
            { id: 'prerelease', label: 'prerelease — Prerelease (includes alpha / beta / rc)' },
          ],
        },
      ],
    }],
  },
  {
    id: 'schedule',
    label: 'Scheduled tasks',
    sections: [
      { title: 'Auto check-in', fields: [toggle('checkin_enabled', ['schedule', 'checkin_enabled'], 'Auto check-in'), hours('checkin_hours', 'checkin_hours', 'Check-in hours', '9, 21')] },
      { title: 'Token keep-alive', fields: [toggle('keepalive_enabled', ['schedule', 'keepalive_enabled'], 'Token keep-alive'), hours('keepalive_hours', 'keepalive_hours', 'Keep-alive hours', '22')] },
      { title: 'Cat Travel', fields: [toggle('travel_enabled', ['schedule', 'travel_enabled'], 'Cat Travel'), hours('travel_hours', 'travel_hours', 'Travel hours', '9, 21', 'One dispatch + one reward-claim loop')] },
      { title: 'Activity reporting', fields: [toggle('activity_enabled', ['schedule', 'activity_enabled'], 'Activity reporting'), hours('activity_hours', 'activity_hours', 'Report hours', '10', 'Lights up consecutive login + unlocks adoption prerequisites')] },
      {
        title: 'Background balance refresh',
        fields: [
          toggle('balance_refresh_enabled', ['schedule', 'balance_refresh_enabled'], 'Background balance refresh'),
          num('balance_refresh_minutes', ['schedule', 'balance_refresh_minutes'], 'Refresh interval (minutes)', '5', { min: 1 }),
        ],
      },
      {
        title: 'Scheduled liveness checks',
        fields: [
          toggle('liveness_enabled', ['schedule', 'liveness_enabled'], 'Scheduled liveness checks',
            'Sends the shortest chat to WorkBuddy accounts in cooldown or tripped state; Trae/Qoder only tests accounts with a saved liveness model and a temporary cooldown record. Manually disabled, paused, refresh-protected, and healthy accounts are not tested; may consume platform credits'),
          num('liveness_minutes', ['schedule', 'liveness_minutes'], 'Liveness interval (minutes)', '30', { min: 1 }),
        ],
      },
      {
        title: 'Auto-run growth tasks',
        fields: [
          toggle('growth_enabled', ['schedule', 'growth_enabled'], 'Auto-run growth tasks'),
          hours('growth_hours', 'growth_hours', 'Run hours', '1', 'Automatically "scan + run all pending tasks" at the scheduled time each day (Sequential task chains auto-advance after the midnight unlock; after midnight is recommended)'),
        ],
      },
      {
        title: 'Disabled accounts',
        fields: [
          toggle('include_disabled_in_tasks', ['schedule', 'include_disabled_in_tasks'], 'Account-keeping tasks cover disabled accounts',
            'Disabling only stops routing: once on, disabled accounts still check in / report activity / keep alive / refresh balance (still not routed). Useful for rotating accounts by "opening one account at a time and using disable as a traffic switch". Cat Travel, Night Owl, the consecutive-login manager, and growth tasks still skip disabled accounts. To temporarily take a single account out of routing while keeping it alive, use the account row\'s "Pause routing" button instead (account-level, no need to turn this on)'),
        ],
      },
    ],
  },
  {
    id: 'pool',
    label: 'Account pool & traffic control',
    sections: [
      {
        title: 'In-flight & circuit breaker',
        fields: [
          num('max_in_flight', ['pool', 'max_in_flight'], 'Max in-flight per account', '3', { min: 0, hint: '0 = unlimited' }),
          num('max_in_flight_global', ['pool', 'max_in_flight_global'], 'Global in-flight limit', '2', { min: 1, hint: 'The global realm has tighter risk control; default 2' }),
          num('max_rpm', ['pool', 'max_rpm'], 'China requests per account per minute', '0',
            { min: 0, hint: 'Max requests one account takes in the last 60 seconds; when reached, switch to another account or queue, same as in-flight full; 0 = unlimited' }),
          num('max_rpm_global', ['pool', 'max_rpm_global'], 'Global requests per account per minute', '0', { min: 0, hint: 'Same as above, for Global accounts only; 0 = unlimited' }),
          num('max_tpm', ['pool', 'max_tpm'], 'China tokens per account per minute', '0',
            { min: 0, hint: 'When a WorkBuddy account has consumed this many tokens in the last 60 seconds, switch accounts or queue (billed later against the real upstream usage); 0 = unlimited' }),
          num('max_tpm_global', ['pool', 'max_tpm_global'], 'Global tokens per account per minute', '0',
            { min: 0, hint: 'Same as above, for Global WorkBuddy accounts only, no fallback to China accounts; 0 = unlimited' }),
          duration('in_flight_wait', ['pool', 'in_flight_wait'], 'Queue limit when all accounts are busy', '30s', 'When all available accounts are in-flight full or at their per-minute request/token limits, how long a request waits for a slot; 0 = no waiting, return 503 immediately'),
          num('breaker_threshold', ['pool', 'breaker_threshold'], 'Consecutive-failure breaker threshold', '3', { min: 1 }),
          duration('breaker_cooldown', ['pool', 'breaker_cooldown'], 'Breaker base duration', '30m'),
          duration('breaker_cooldown_max', ['pool', 'breaker_cooldown_max'], 'Breaker backoff cap', '6h'),
        ],
      },
      {
        title: 'Cooldown & demotion',
        fields: [
          duration('soft_rate', ['cooldown', 'soft_rate'], 'Soft rate-limit cooldown base', '600s'),
          duration('soft_rate_max', ['cooldown', 'soft_rate_max'], 'Soft cooldown backoff cap', '2h'),
          num('degrade_threshold', ['pool', 'degrade_threshold'], 'Consecutive-loss demotion threshold', '5', { min: 1, hint: 'Temporarily leaves the pool after N consecutive unknown-error losses' }),
          duration('degrade_cooldown', ['pool', 'degrade_cooldown'], 'Consecutive-loss demotion duration', '10m'),
          duration('degrade_cooldown_max', ['pool', 'degrade_cooldown_max'], 'Consecutive-loss demotion cap', '2h'),
          num('restriction_wave_threshold', ['pool', 'restriction_wave_threshold'], 'Risk-wave threshold', '2',
            { min: 0, hint: 'When this many accounts in one realm are hit by upstream 11140 risk-control within the window, pause the realm\'s other accounts; 0 disables it' }),
          duration('restriction_wave_window', ['pool', 'restriction_wave_window'], 'Risk-wave window', '15m'),
          duration('restriction_wave_pause', ['pool', 'restriction_wave_pause'], 'Risk-wave pause duration', '30m', 'Recovers automatically at expiry; "Unfreeze" in the account pool restores a single account early'),
        ],
      },
      {
        title: 'Routing weights',
        fields: [
          {
            name: 'cross_realm', path: ['pool', 'cross_realm'], label: 'Cross-realm load balancing', kind: 'select',
            hint: 'When on, /v1/models also lists model names without the cn: / global: prefix; requests using such a name are routed automatically across China and Global accounts. Prefixed names still stick to their realm. Requires Global to be enabled',
            options: [
              { id: 'off', label: 'off — Off: prefix-less model names only use China accounts' },
              { id: 'merge', label: 'merge — Merged pool: China and Global accounts are picked together' },
              { id: 'cn_first', label: 'cn_first — China first: Global accounts are used only when no China account is available' },
            ],
          },
          num('idle_weight_per_hour', ['pool', 'idle_weight_per_hour'], 'Idle compensation / hour', '0.5', { step: 0.1 }),
          num('idle_weight_max', ['pool', 'idle_weight_max'], 'Idle compensation cap', '5', { step: 0.1 }),
          duration('cost_explore_interval', ['pool', 'cost_explore_interval'], 'Cost exploration window', '30m', 'Monopoly breaking: when the free tier is monopolized, periodically piggybacks to explore unknown accounts; 0 disables it'),
          num('credit_floor', ['pool', 'credit_floor'], 'Credit floor', '100', { min: 0, hint: 'Below this balance, no longer routes to measured paid models (keeps free models available); 0 disables it' }),
          toggle('prefer_expiring', ['pool', 'prefer_expiring'], 'Prefer soon-expiring credits', 'Soft preference: weaker than session stickiness and model cost tiers'),
          duration('expiring_soon', ['pool', 'expiring_soon'], 'Soon-expiring routing window', '168h', 'Accounts with a soon-expiring batch inside the window get routing weight ×3 (no reordering, unrelated to amount); 0 disables it'),
          duration('ttl', ['session_sticky', 'ttl'], 'Session stickiness TTL', '30m', undefined, true),
        ],
      },
    ],
  },
  {
    id: 'upstream',
    label: 'Upstream & advanced',
    sections: [
      {
        title: 'Timeouts',
        fields: [
          duration('read_timeout', ['server', 'read_timeout'], 'Inbound request read limit', '300s',
            'Includes request body upload; large contexts forwarded via reverse proxy that time out report 400 read body: i/o timeout — increase it; 0 = unlimited', true),
          num('timeout_seconds', ['upstream', 'timeout_seconds'], 'Short request timeout (seconds)', '120', { min: 1, restart: true }),
          num('header_timeout_seconds', ['upstream', 'header_timeout_seconds'], 'Chat first-byte timeout (seconds)', '120', { min: 1, restart: true }),
          num('idle_timeout_seconds', ['upstream', 'idle_timeout_seconds'], 'Stream idle timeout (seconds)', '300', { min: 1, restart: true }),
        ],
      },
      {
        title: 'Outbound requests',
        fields: [
          { name: 'user_agent', path: ['upstream', 'user_agent'], label: 'Outbound User-Agent', kind: 'text', placeholder: 'Empty = use the built-in official desktop version for the account realm', hint: 'Affects the "client" shown in the official site\'s credit records', restart: true, clearable: true },
          {
            name: 'prompt_mode', path: ['prompt', 'mode'], label: 'System prompt mode', kind: 'select', restart: true,
            options: [
              { id: 'custom', label: 'custom — Gateway\'s own prompt (avoids fingerprint false positives)' },
              { id: 'append', label: 'append — Gateway prompt appended after the client system prompt (both apply)' },
              { id: 'passthrough', label: 'passthrough — Pass through the client\'s original system prompt' },
            ],
          },
          { name: 'prompt_file', path: ['prompt', 'file'], label: 'Prompt file path', kind: 'text', placeholder: 'Empty = built-in default prompt', restart: true, clearable: true },
          toggle('sanitize_blacklist_fingerprints', ['features', 'sanitize_blacklist_fingerprints'], 'Outbound request fingerprint sanitization'),
          toggle('model_optimization', ['upstream', 'model_optimization'], 'Allow upstream to use chats for model optimization',
            'When off, every chat declares not allowed (X-Private-Data: true), same as the official desktop default; when on, it equals turning on "Model optimization" in the desktop app: allowed for personal accounts, still not allowed for enterprise accounts'),
          toggle('session_sticky_enabled', ['session_sticky', 'enabled'], 'Session stickiness routing'),
        ],
      },
    ],
  },
  {
    id: 'logs',
    label: 'Log retention',
    sections: [
      {
        title: 'Request logs',
        store: 'requests',
        fields: [
          toggle('request_archive_enabled', ['logging', 'request_archive_enabled'], 'Keep request logs (JSONL archive)',
            'Only records time, status, model, account, duration, tokens, credits, and failure reason — never prompts, response bodies, or keys; when off, the request log page only keeps the latest 100 entries in memory'),
          num('request_retention_days', ['logging', 'request_retention_days'], 'Retention days', '7', { min: 0, hint: '0 = keep forever (still capped by size); expired daily files are auto-deleted' }),
          num('request_archive_max_mb', ['logging', 'request_archive_max_mb'], 'Size cap (MiB)', '100', { min: 1, hint: 'When over the cap, the oldest files are deleted first' }),
          toggle('request_client_info', ['logging', 'request_client_info'], 'Record call source (client IP / User-Agent)',
            'When on, the request log page shows which IP and client each call came from; when off, source info appears neither in archives nor in the panel'),
        ],
      },
      {
        title: 'Task logs',
        store: 'task',
        fields: archive('task_log', 'Keep task logs', 'The run log "Tasks" channel (check-in, keep-alive, travel, growth tasks, etc.) is written to daily files; the run log page can look back by time range', '30', '20'),
      },
      {
        title: 'System logs',
        store: 'system',
        fields: archive('system_log', 'Keep system logs', 'The run log "System" channel (routing, cooldowns, breakers, config changes, etc.) is written to daily files; the run log page can look back by time range', '30', '50'),
      },
      {
        title: 'Usage stats',
        store: 'usage',
        fields: [
          num('usage_retention_days', ['logging', 'usage_retention_days'], 'Retention days', '0',
            { min: 0, hint: '0 = keep forever; expired hourly and daily usage details are auto-deleted, and the earliest time the usage page can show moves forward' }),
        ],
      },
      {
        title: 'Credit earnings',
        store: 'credit',
        fields: archive('credit_log', 'Keep credit earnings',
          'Credits earned from check-ins, rewards, credit compensation, Cat Travel, newcomer gift packs, and consecutive-login redemptions are written entry by entry; the credit earnings page can look back by time range', '0', '20'),
      },
    ],
  },
]

export const ALL_FIELDS: FieldDef[] = CONFIG_TABS.flatMap((t) => t.sections.flatMap((s) => s.fields))
export const tabOfField = (name: string) => CONFIG_TABS.find((t) => t.sections.some((s) => s.fields.some((f) => f.name === name)))?.id

/** 表单值：开关是 boolean，其余一律是输入框里的原文（数字、时点、时长都在提交时再解析） */
export type FormValues = Record<string, string | boolean>

function dig(obj: unknown, path: string[]): unknown {
  let o = obj
  for (const k of path) {
    if (o == null || typeof o !== 'object') return undefined
    o = (o as Record<string, unknown>)[k]
  }
  return o
}

function put(obj: Record<string, unknown>, path: string[], val: unknown) {
  let o = obj
  for (const k of path.slice(0, -1)) {
    if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}
    o = o[k] as Record<string, unknown>
  }
  o[path[path.length - 1]] = val
}

export function toForm(cfg: Record<string, unknown>): FormValues {
  const out: FormValues = {}
  for (const f of ALL_FIELDS) {
    const v = dig(cfg, f.path)
    if (f.kind === 'switch') out[f.name] = !!v
    else if (Array.isArray(v)) out[f.name] = v.join(', ')
    else out[f.name] = typeof v === 'string' || typeof v === 'number' ? String(v) : ''
  }
  return out
}

/** 表单 → 提交体：空输入框 = 沿用现值（不提交该键）；覆盖型字段（clearable）空串照发 */
export function fromForm(values: FormValues): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of ALL_FIELDS) {
    const v = values[f.name]
    if (f.kind === 'switch') {
      put(out, f.path, !!v)
      continue
    }
    const raw = String(v ?? '').trim()
    if (raw === '') {
      if (f.clearable) put(out, f.path, '')
      continue
    }
    if (f.kind === 'number') put(out, f.path, Number(raw))
    else if (f.kind === 'hours') put(out, f.path, parseHours(raw))
    else put(out, f.path, raw)
  }
  return out
}

export const parseHours = (raw: string) => raw.split(/[,，\s]+/).filter(Boolean).map(Number)

/** Go 时长语法（30m / 2h / 600s / 1h30m，可组合可带小数；单写 0 也合法），与后端 time.ParseDuration 同口径 */
export const DURATION_RE = /^(0|(\d+(\.\d+)?(ns|us|µs|ms|s|m|h))+)$/

/** 字段校验：返回错误文案，合法返回 null。空值合法（= 沿用现值） */
export function validateField(f: FieldDef, value: string | boolean): string | null {
  if (typeof value === 'boolean') return null
  const v = value.trim()
  if (!v) return null
  if (f.kind === 'duration' && !DURATION_RE.test(v)) return 'Must be a Go duration: 30m / 2h / 600s / 1h30m'
  if (f.kind === 'hours' && parseHours(v).some((h) => !Number.isInteger(h) || h < 0 || h > 23)) return 'Enter whole hours 0–23, comma-separated, e.g. 9, 21'
  if (f.kind === 'number') {
    const n = Number(v)
    if (!Number.isFinite(n)) return 'Please enter a number'
    if (f.min != null && n < f.min) return 'Must not be less than ' + f.min
  }
  return null
}

/** 与初始值不同的字段名 */
export function changedFields(initial: FormValues, current: FormValues): string[] {
  return ALL_FIELDS.filter((f) => String(initial[f.name] ?? '').trim() !== String(current[f.name] ?? '').trim()).map((f) => f.name)
}
