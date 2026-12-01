// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 全局命令面板（⌘K / Ctrl+K）：纯 HeroUI v3 组合实现，支持中英文模糊检索页面与快捷操作，
// 键盘方向键切换高亮项并自动滚动入视口、回车直达（兼容中文输入法组字）、Esc 关闭。
import { useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent, type SVGProps } from 'react'
import { ArrowsRotateRight, CircleInfo, LayoutSideContentLeft, Moon, Plus, Sun } from '@gravity-ui/icons'
import {
  Chip, Description, EmptyState, Header, Kbd, Label, ListBox, Modal, ScrollShadow, SearchField,
} from '@heroui/react'
import { hasOpenDialog, matchesModShortcut } from '../lib/motion'
import { ALL_NAV_ITEMS, filterCommandItems } from '../lib/nav'
import { ModKbd } from './ModKbd'
import { NAV_ICONS } from './navIcons'

type IconComp = ComponentType<SVGProps<SVGSVGElement>>

interface CommandEntry {
  id: string
  label: string
  desc?: string
  groupLabel?: string
  icon: IconComp
  keywords: readonly string[]
  isCurrent?: boolean
  shortcutKey?: string
  run: () => void
}

export interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentPath: string
  onNavigate: (to: string) => void
  onAddAccount: () => void
  onRefreshBalance?: () => void
  onToggleTheme: () => void
  onOpenAbout: () => void
  onToggleSidebar: () => void
  isDark: boolean
  sidebarCollapsed: boolean
  canToggleSidebar: boolean
}

export function CommandPalette(props: CommandPaletteProps) {
  const { open, onOpenChange } = props

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!matchesModShortcut(e, 'k')) return
      // 未鉴权锁屏（KeyGate）或其他模态框打开时禁止穿透弹出；命令面板自身打开时允许再次按 ⌘K/Ctrl+K 关闭
      if (!open && hasOpenDialog()) return
      e.preventDefault()
      onOpenChange(!open)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  return (
    <Modal.Backdrop variant="blur" isOpen={open} onOpenChange={onOpenChange}>
      <Modal.Container size="md" placement="top" className="pt-[8vh] sm:pt-[12vh]">
        <Modal.Dialog aria-label="Command palette" className="gap-0 overflow-hidden p-0">
          {/* ModalOverlay 在退场动画结束后自动卸载子树，直接渲染可保住完整退场动画且下次打开状态自动重置 */}
          <CommandPaletteBody {...props} />
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}

function CommandPaletteBody({
  onOpenChange, currentPath, onNavigate, onAddAccount, onRefreshBalance,
  onToggleTheme, onOpenAbout, onToggleSidebar, isDark, sidebarCollapsed, canToggleSidebar,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const navSourceRef = useRef<'keyboard' | 'mouse'>('keyboard')

  const close = () => onOpenChange(false)

  const pageEntries = useMemo<CommandEntry[]>(() => {
    const all: CommandEntry[] = ALL_NAV_ITEMS.map((item) => ({
      id: 'nav:' + item.to,
      label: item.label,
      groupLabel: item.group,
      icon: NAV_ICONS[item.icon],
      keywords: [item.to, item.group, ...item.keywords],
      isCurrent: item.to === currentPath,
      run: () => onNavigate(item.to),
    }))
    return filterCommandItems(all, query)
  }, [currentPath, onNavigate, query])

  const actionEntries = useMemo<CommandEntry[]>(() => {
    const all: CommandEntry[] = [
      {
        id: 'act:add',
        label: 'Add account',
        desc: 'Sign in via browser or import a JSON credential',
        icon: Plus,
        keywords: ['add', 'account', 'login', 'import'],
        run: onAddAccount,
      },
      ...(onRefreshBalance
        ? [{
            id: 'act:refresh',
            label: 'Refresh all balances',
            desc: 'Sync WorkBuddy account balances and nicknames from upstream',
            icon: ArrowsRotateRight,
            keywords: ['refresh', 'balance', 'sync', 'credits'],
            run: onRefreshBalance,
          }]
        : []),
      {
        id: 'act:theme',
        label: isDark ? 'Switch to light mode' : 'Switch to dark mode',
        desc: 'Switch the console between light and dark',
        icon: isDark ? Sun : Moon,
        keywords: ['theme', 'dark', 'light', 'mode'],
        run: onToggleTheme,
      },
      ...(canToggleSidebar
        ? [{
            id: 'act:sidebar',
            label: sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar',
            desc: 'Switch between full navigation and the compact icon bar',
            icon: LayoutSideContentLeft,
            keywords: ['sidebar', 'collapse', 'expand', 'menu'],
            shortcutKey: 'B',
            run: onToggleSidebar,
          }]
        : []),
      {
        id: 'act:about',
        label: 'Version info & updates',
        desc: 'View the current version, update channel, and open-source license',
        icon: CircleInfo,
        keywords: ['version', 'about', 'update', 'channel'],
        run: onOpenAbout,
      },
    ]
    return filterCommandItems(all, query)
  }, [canToggleSidebar, isDark, onAddAccount, onOpenAbout, onRefreshBalance, onToggleSidebar, onToggleTheme, query, sidebarCollapsed])

  const flatEntries = useMemo(() => [...pageEntries, ...actionEntries], [pageEntries, actionEntries])
  const safeIndex = flatEntries.length > 0 ? Math.min(activeIndex, flatEntries.length - 1) : -1
  const activeId = safeIndex >= 0 ? flatEntries[safeIndex].id : null

  useEffect(() => {
    if (navSourceRef.current !== 'keyboard' || !activeId) return
    listRef.current?.querySelector<HTMLElement>('[data-command-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  const execute = (entry: CommandEntry) => {
    close()
    entry.run()
  }

  const onInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    // 中文/日文等输入法组字期间的回车用于上屏，不触发命令执行
    if (e.nativeEvent.isComposing || e.key === 'Process') return
    if (flatEntries.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      navSourceRef.current = 'keyboard'
      setActiveIndex((i) => (i + 1) % flatEntries.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      navSourceRef.current = 'keyboard'
      setActiveIndex((i) => (i - 1 + flatEntries.length) % flatEntries.length)
    } else if (e.key === 'Enter' && safeIndex >= 0) {
      e.preventDefault()
      execute(flatEntries[safeIndex])
    }
  }

  const renderEntry = (entry: CommandEntry) => {
    const idx = flatEntries.findIndex((x) => x.id === entry.id)
    const isActive = entry.id === activeId
    const Icon = entry.icon
    return (
      <ListBox.Item
        key={entry.id}
        id={entry.id}
        textValue={entry.label}
        onHoverStart={() => {
          if (idx >= 0) {
            navSourceRef.current = 'mouse'
            setActiveIndex(idx)
          }
        }}
        className={`rounded-xl px-2.5 py-2 transition-colors ${
          isActive ? 'bg-default text-foreground' : ''
        }`}
      >
        <div
          data-command-active={isActive ? 'true' : undefined}
          className="flex w-full min-w-0 items-center gap-2.5"
        >
          <Icon className={`size-4 shrink-0 ${isActive ? 'text-foreground' : 'text-muted'}`} />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-2">
              <Label className="truncate font-normal">{entry.label}</Label>
              {entry.groupLabel && <span className="truncate text-xs text-muted">{entry.groupLabel}</span>}
            </div>
            {entry.desc && <Description className="truncate text-xs">{entry.desc}</Description>}
          </div>
          {entry.isCurrent && <Chip size="sm" variant="soft" color="accent">Current</Chip>}
          {entry.shortcutKey && <ModKbd keyChar={entry.shortcutKey} variant="light" className="shrink-0" />}
        </div>
      </ListBox.Item>
    )
  }

  return (
    <>
      <div className="border-b border-separator p-2.5">
        <SearchField
          aria-label="Search pages or quick actions"
          variant="secondary"
          fullWidth
          autoFocus
          value={query}
          onChange={(v) => {
            navSourceRef.current = 'keyboard'
            setQuery(v)
            setActiveIndex(0)
          }}
        >
          <SearchField.Group className="rounded-xl border-0 bg-transparent shadow-none">
            <SearchField.SearchIcon />
            <SearchField.Input
              placeholder="Search page names, keywords, or quick actions…"
              onKeyDown={onInputKeyDown}
            />
            <SearchField.ClearButton />
          </SearchField.Group>
        </SearchField>
      </div>

      <ScrollShadow ref={listRef} hideScrollBar className="max-h-80 px-2 py-2">
        {flatEntries.length === 0 ? (
          <EmptyState className="py-10 text-center text-sm text-muted">
            No pages or actions matching “{query.trim()}”
          </EmptyState>
        ) : (
          <ListBox
            aria-label="Command results"
            selectionMode="none"
            onAction={(key) => {
              const found = flatEntries.find((x) => x.id === String(key))
              if (found) execute(found)
            }}
          >
            {pageEntries.length > 0 ? (
              <ListBox.Section>
                <Header className="px-2.5 pb-1 pt-1 text-[11px] font-medium text-muted">Pages</Header>
                {pageEntries.map(renderEntry)}
              </ListBox.Section>
            ) : null}
            {actionEntries.length > 0 ? (
              <ListBox.Section className={pageEntries.length > 0 ? 'mt-2 border-t border-separator pt-2' : undefined}>
                <Header className="px-2.5 pb-1 pt-1 text-[11px] font-medium text-muted">Quick actions</Header>
                {actionEntries.map(renderEntry)}
              </ListBox.Section>
            ) : null}
          </ListBox>
        )}
      </ScrollShadow>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator bg-surface-secondary/50 px-3.5 py-2 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <Kbd variant="light"><Kbd.Abbr keyValue="up" /><Kbd.Abbr keyValue="down" /></Kbd>
          <span>Select</span>
          <Kbd variant="light"><Kbd.Abbr keyValue="enter" /></Kbd>
          <span>Run</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd variant="light"><Kbd.Abbr keyValue="escape" /></Kbd>
          <span>Close</span>
        </span>
      </div>
    </>
  )
}
