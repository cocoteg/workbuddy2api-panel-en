// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 代理提醒（账号池页、代理页共用）：代理连不上、已到期、快到期，号在等代理。没有要提醒的就不显示。
import { Alert, Button } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { warningLines } from '../../lib/proxies'
import type { ProxyWarnings } from '../../lib/types'

export function ProxyReminder({ warnings, link = true }: { warnings?: ProxyWarnings | null; link?: boolean }) {
  const navigate = useNavigate()
  const lines = warningLines(warnings)
  if (!lines.length) return null
  return (
    <Alert status="warning">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>Proxies need attention: {lines.join(', ')}</Alert.Title>
        <Alert.Description>
          Accounts bound to unreachable or expired proxies are paused from outbound traffic (no penalty). They resume once the proxy recovers or its expiry date is updated after renewal; if a proxy stays unusable longer than the configured time (default 30 minutes),
          the account is rebound to a usable proxy in the same pool. Accounts waiting for a proxy are added back automatically once the pool gains a proxy or its limit is raised.
        </Alert.Description>
      </Alert.Content>
      {link && <Button size="sm" variant="secondary" onPress={() => void navigate({ to: '/proxies' })}>Go to Proxies</Button>}
    </Alert>
  )
}
