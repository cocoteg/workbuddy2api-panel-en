// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 模型列表的筛选、排序与实测上限关联（纯函数，见 models.test.ts）。
// 模型目录一次拉全（几十条），筛选排序都在前端做：改条件零延迟，也不会每调一次筛选就打一次上游。
import type { Model, ModelLockRow, Probe, RequestEvent } from './types'
import { parseModelTarget, targetName } from './targets'

export type RealmFilter = 'all' | 'cn' | 'global'
export type Capability = 'tools' | 'vision' | 'reasoning' | 'default'
/** any = 有可调档位（任意一档）；off = 可以关闭思考 */
export type EffortFilter = '' | 'any' | 'off' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
/** promo = 有折扣或限时免费；free = 限时免费；discount = 打折但不免费 */
export type PromoFilter = '' | 'promo' | 'free' | 'discount'
export type ModelSort = 'default' | 'rate' | 'context' | 'output' | 'name'

export interface ModelFilter {
  /** 搜 ID / 名称 / 厂商 / 描述 / 标签，空格分词后逐个 AND（如「cn 视觉」） */
  q: string
  realm: RealmFilter
  product?: string
  /** 多选，全部满足才算 */
  caps: Capability[]
  effort: EffortFilter
  promo: PromoFilter
}

export const EMPTY_MODEL_FILTER: ModelFilter = { q: '', realm: 'all', caps: [], effort: '', promo: '' }

/** 模型 id 带域前缀（cn:glm-5.2 / global:gpt-5），就是调用时要填的完整 model 值 */
export const modelRealm = (id: string) => parseModelTarget(id).region

export function hasCapability(m: Model, c: Capability): boolean {
  if (c === 'tools') return !!m.supports_tool_call
  if (c === 'vision') return !!m.supports_images
  if (c === 'reasoning') return !!m.supports_reasoning
  return !!m.is_default
}

function searchText(m: Model): string {
  return [m.id, targetName(parseModelTarget(m.id).target), m.name, m.vendor, m.description, (m.tags || []).join(' '), m.enterprise_only ? 'Enterprise only' : ''].filter(Boolean).join(' ').toLowerCase()
}

export function matchModel(m: Model, f: ModelFilter): boolean {
  if (f.realm !== 'all' && modelRealm(m.id) !== f.realm) return false
  if (f.product && parseModelTarget(m.id).product !== f.product) return false
  if (f.caps.some((c) => !hasCapability(m, c))) return false
  const efforts = m.supported_efforts || []
  if (f.effort === 'any' && !efforts.length) return false
  if (f.effort === 'off' && !m.can_disable_thinking) return false
  if (f.effort && f.effort !== 'any' && f.effort !== 'off' && !efforts.includes(f.effort)) return false
  const factor = m.promo_factor == null ? null : Number(m.promo_factor)
  if (f.promo === 'promo' && factor == null && !m.promo_label) return false
  if (f.promo === 'free' && factor !== 0) return false
  if (f.promo === 'discount' && !(factor != null && factor > 0)) return false
  const text = searchText(m)
  return f.q.toLowerCase().split(/\s+/).filter(Boolean).every((kw) => text.includes(kw))
}

/** 当前生效的积分倍率：优先促销价（限时免费 = 0）；没有倍率记为 Infinity 排到最后，不冒充最便宜 */
export function rateValue(m: Model): number {
  const raw = m.promo_credits != null && m.promo_credits !== '' ? m.promo_credits : m.credits
  const n = parseFloat(String(raw ?? '').replace(/[^\d.]/g, ''))
  return Number.isFinite(n) ? n : Infinity
}

const num = (v?: number) => (Number.isFinite(Number(v)) ? Number(v || 0) : 0)

/** 排序返回新数组；default 保持上游原始顺序 */
export function sortModels(list: Model[], sort: ModelSort): Model[] {
  const out = [...list]
  if (sort === 'rate') out.sort((a, b) => rateValue(a) - rateValue(b))
  else if (sort === 'context') out.sort((a, b) => num(b.context_length) - num(a.context_length))
  else if (sort === 'output') out.sort((a, b) => num(b.max_output_tokens) - num(a.max_output_tokens))
  else if (sort === 'name') out.sort((a, b) => a.id.localeCompare(b.id))
  return out
}

export const filterModels = (list: Model[], f: ModelFilter, sort: ModelSort = 'default') =>
  sortModels(list.filter((m) => matchModel(m, f)), sort)

/** 探测键带域前缀（cn:glm-5.2），按「精确命中或 :后缀」关联到模型（与旧版口径一致） */
export function probeFor(probes: Record<string, Probe>, id: string): Probe | undefined {
  if (probes[id]) return probes[id]
  const key = Object.keys(probes).find((k) => k.endsWith(':' + id))
  return key ? probes[key] : undefined
}

/** 读配置里的 models.hidden：缺失或形状不对 → 空表，非字符串的项丢掉 */
export function hiddenFromConfig(cfg: Record<string, unknown>): string[] {
  const models = cfg.models
  if (!models || typeof models !== 'object') return []
  const raw = (models as Record<string, unknown>).hidden
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []
}

/** models.hidden 归一成带域前缀的全名集合，口径同网关 livecfg.NormalizeHiddenModels：
 *  带 cn: / global: 前缀的只藏那个域，裸名两个域都藏；精确匹配、区分大小写 */
export function hiddenModelSet(hidden: string[]): Set<string> {
  const out = new Set<string>()
  for (const raw of hidden) {
    const m = raw.trim()
    if (!m) continue
    const parsed = parseModelTarget(m)
    if (parsed.target) {
      out.add(parsed.product === 'workbuddy' ? parsed.region + ':' + parsed.native : parsed.target + ':' + parsed.native)
    } else {
      out.add('cn:' + m)
      out.add('global:' + m)
    }
  }
  return out
}

/** 往隐藏名单里加一项：去两端空白，空的不加，已有的（原样相同）不重复加 */
export function addHiddenModel(list: string[], raw: string): string[] {
  const m = raw.trim()
  if (!m || list.includes(m)) return list
  return [...list, m]
}

/** 模型当前可用性（模型页的「状态」列） */
export interface ModelAvailability {
  label: string
  color: 'success' | 'warning' | 'danger' | 'default'
  /** 悬停说明：依据和时间 */
  tip: string
}

/** 按模型锁和最近一次到过上游的真实请求判模型能不能用，两个域都判；不另发推理请求（照上游 74f8583）。
 *  模型锁优先；没有锁就看最近的请求（recent 最新的在前；没发到上游的，比如密钥白名单、隐藏名单拦下的，
 *  不算数）；都没有是「待验证」：目录里有不代表号能用。id 不带域前缀时返回 null。 */
export function modelAvailability(
  id: string, locks: ModelLockRow[], recent: RequestEvent[], fmtTime: (iso: string) => string,
): ModelAvailability | null {
  const parsed = parseModelTarget(id)
  if (!parsed.target) return null
  const lock = parsed.product === 'workbuddy' ? locks.find((r) => r.realm === parsed.region && r.model === parsed.native) : undefined
  if (lock) {
    const reason = (lock.reason || '').trim()
    const why = reason ? '; upstream: ' + reason : ''
    if (lock.state === 'partial') {
      return { label: 'Partially available', color: 'warning', tip: `${lock.servable} accounts can still use it, ${lock.locked} accounts are blocked by this model's rate limit${why}` }
    }
    if (lock.state === 'starved') {
      return { label: 'No accounts available', color: 'default', tip: 'No account can use this model, but the model itself is not rate-limited: check account cooldowns and in-flight usage' }
    }
    const lower = reason.toLowerCase()
    if (lower.startsWith('11158') || lower.includes('not allowed for user type')) {
      return { label: 'No permission', color: 'danger', tip: 'This class of account cannot use this model' + why }
    }
    if (lower.startsWith('11102') || lower.includes('service info not found')) {
      return { label: 'Model not found upstream', color: 'danger', tip: 'Still listed in the catalog, but requests return model-not-found' + why }
    }
    return { label: 'Rate-limited', color: 'warning', tip: 'All accounts are blocked by this model\'s rate limit' + why }
  }
  const ev = recent.find((e) => e.model === id && (e.attempts ?? 0) > 0)
  if (!ev) return { label: 'Pending verification', color: 'default', tip: 'No model lock, and it has not been used in recent requests; being in the catalog does not mean an account can use it' }
  const when = ev.time ? ' · ' + fmtTime(ev.time) : ''
  const err = ev.error ? ': ' + ev.error : ''
  if (ev.outcome === 'success' || (!ev.outcome && ev.status >= 200 && ev.status < 300)) {
    return { label: 'Available', color: 'success', tip: 'Last real request succeeded' + when }
  }
  if (ev.status === 429) return { label: 'Rate-limited', color: 'warning', tip: 'Last request was rate-limited' + when + err }
  if (ev.status >= 500) return { label: 'Upstream error', color: 'danger', tip: `Last request failed upstream with HTTP ${ev.status}${when}${err}` }
  return { label: 'Recently failed', color: 'danger', tip: `Last request failed with HTTP ${ev.status || '—'}${when}${err}` }
}
