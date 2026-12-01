// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 侧栏导航分组与全局命令面板共用的页面路由元数据及搜索过滤纯函数。
export type NavIconId =
  | 'accounts'
  | 'proxies'
  | 'usage'
  | 'requests'
  | 'packages'
  | 'credits'
  | 'taskscenter'
  | 'models'
  | 'keys'
  | 'config'
  | 'logs'

export interface NavItem {
  to: string
  label: string
  icon: NavIconId
  group: string
  keywords: readonly string[]
}

export interface NavGroup {
  id: string
  label: string
  items: readonly NavItem[]
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'core',
    label: 'Core Resources',
    items: [
      { to: '/accounts', label: 'Account Pool', icon: 'accounts', group: 'Core Resources', keywords: ['accounts', 'pool', 'account pool', 'workbuddy', 'trae', 'qoder'] },
      { to: '/proxies', label: 'Proxies', icon: 'proxies', group: 'Core Resources', keywords: ['proxy', 'proxies', 'proxy pool', 'ip'] },
      { to: '/models', label: 'Models & Tiers', icon: 'models', group: 'Core Resources', keywords: ['models', 'routes', 'routing', 'hidden'] },
      { to: '/keys', label: 'API Keys', icon: 'keys', group: 'Core Resources', keywords: ['keys', 'api', 'token', 'client key'] },
    ],
  },
  {
    id: 'observe',
    label: 'Monitoring & Stats',
    items: [
      { to: '/usage', label: 'Usage', icon: 'usage', group: 'Monitoring & Stats', keywords: ['usage', 'tokens', 'stats', 'charts'] },
      { to: '/requests', label: 'Request Log', icon: 'requests', group: 'Monitoring & Stats', keywords: ['requests', 'history', 'cache', 'details'] },
      { to: '/packages', label: 'Credit Breakdown', icon: 'packages', group: 'Monitoring & Stats', keywords: ['packages', 'quota', 'expiry', 'allowance'] },
      { to: '/credits', label: 'Credit Earnings', icon: 'credits', group: 'Monitoring & Stats', keywords: ['credits', 'earning', 'check-in', 'activity log'] },
    ],
  },
  {
    id: 'system',
    label: 'Tasks & System',
    items: [
      { to: '/taskscenter', label: 'Task Center', icon: 'taskscenter', group: 'Tasks & System', keywords: ['tasks', 'growth', 'growth tasks', 'compensation'] },
      { to: '/config', label: 'Settings', icon: 'config', group: 'Tasks & System', keywords: ['config', 'settings', 'setting', 'update channel'] },
      { to: '/logs', label: 'Runtime Logs', icon: 'logs', group: 'Tasks & System', keywords: ['logs', 'runtime', 'troubleshoot', 'errors'] },
    ],
  },
]

export const ALL_NAV_ITEMS: readonly NavItem[] = NAV_GROUPS.flatMap((g) => g.items)

/** 按中文名、路由路径或关键词模糊筛选命令项（大小写不敏感） */
export function filterCommandItems<T extends { label: string; keywords?: readonly string[]; desc?: string }>(
  items: readonly T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...items]
  return items.filter((item) => {
    if (item.label.toLowerCase().includes(q)) return true
    if (item.desc?.toLowerCase().includes(q)) return true
    return !!item.keywords?.some((k) => k.toLowerCase().includes(q))
  })
}
