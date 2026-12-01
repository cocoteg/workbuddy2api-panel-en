// SPDX-FileCopyrightText: 2026 yreidev 与贡献者（见 NOTICE）
// SPDX-License-Identifier: AGPL-3.0-only
// 复制或改写本文件须保留以上声明，并按 NOTICE 的署名条款注明出处：https://github.com/yreidev/workbuddy2api-panel

// 可一键完成的任务（与后端 internal/panel/autotask.go 的 autoActions 表一致）：判据为行为事件、可经网关复现。
// 其余任务需在官方客户端内交互，面板只展示指引。键含点号（Model_chat_GLM5.2），必须写成字符串键。
export const AUTO_TASKS: Record<string, string> = {
  'chat_5': 'Report 5 chat-activity events (auto-fills the shortfall)',
  'first_buddy': 'Report unlock → accept agreement → claim the first Buddy',
  'Model_chat_GLM5.2': 'Accept task → one real glm-5.2 chat → report with model alignment',
  'RichMeow_Chat': 'Report the desktop fingerprint event chain (verified to light up)',
  'Buddy_App': 'Report the "进入 Buddy 应用" event chain (verified to light up)',
  'Buddy_App_QQ': 'Report the "进入企鹅教师助手" event chain (verified to light up)',
  'automation_1': 'Report the "定时任务创建" event (verified to light up)',
  'Library_read': 'Report the "读资料库介绍" event (verified to light up)',
  'template_5': 'Report the "使用模板创建任务" event group ×5 (verified to light up on three accounts)',
  'playbook_prompt': 'Report the "灵感案例做同款发送 Prompt" event group (verified to light up on three accounts)',
  'create_canvas': 'Report the "设计创意画布创建" event group (verified to light up on three accounts, +300 pts)',
  'expert_5': 'Real expert summon + usage chain ×5 (expert market + real chat, verified to light up on three accounts)',
  'Expert_team_use_3': 'Real expert-team summon + usage chain ×3 (verified to light up on three accounts)',
  'Hp_Appearance': 'Theme-setting API + skin-activation event (verified to light up on two accounts)',
  'black_cat': 'Night Owl: top up glm-5.2 chats within the 23:00–08:00 window (outside the window it prompts to wait for the 23:00 schedule)',
  'Expert_lighthouse': 'Real lightweight cloud expert summon + usage chain (real chat requestId, verified to light up on two accounts)',
  'WorkBuddy_Valorant': 'Search for "无畏契约拼豆专家" on the expert page → summon + one real chat (inferred from expert_5; the search path itself is untested)',
  'expert_use_maidehao': 'Summon "中国电商运营专家" + one real chat (verified to light up in production)',
  'expert_use_douyinyin': 'Summon "抖音策略师" + one real chat (verified to light up in production)',
  'expert_use_shangjia_xuanchuan': 'Summon "商家宣传页与海报设计师" + one real chat (verified to light up in production)',
  'expert_use_bowangwang': 'Summon "直播电商教练" + one real chat (verified to light up in production)',
  'skill_1': 'Real chat + skill_info skill-load event (verified to light up)',
  'school_season': 'Campus Day (mini-program flow): accept → mini chat + activityId report → claim reward (+100c+5e)',
  'Sequential_Tasks_1': 'First mini-program chat (mini-program flow): accept → mini chat report → claim reward (+100c+5e)',
  'Sequential_Tasks_2': 'Mini-program expert chat (mini-program flow): market expert id → accept → expert_actual_use report → claim reward (+200c+5e)',
  'Sequential_Tasks_3': 'Five mini-program chats (mini-program flow): accept → mini chat reports ×5 (auto-fills shortfall) → claim reward (+300c+5e)',
  'Sequential_Tasks_4': 'Mini-program scheduled task (reserved, one step unlocks daily at midnight): accept → scheduled-task creation event → claim reward (criteria pending unlock verification)',
  'Sequential_Tasks_5': 'Mini-program GLM5.2 use (reserved): accept → mini chat report with model field → claim reward (criteria pending unlock verification)',
  'Sequential_Tasks_6': 'Ten mini-program chats (reserved): accept → mini chat reports ×target (auto-fills shortfall) → claim reward',
  'Sequential_Tasks_7': 'Try the inspiration feature (reserved, suspected PC flow): accept → inspiration event group (PC + mini-program forms) → claim reward (criteria pending unlock verification)',
}

/** 任务队列里的成长任务码 → 展示名（扫描时从任务列表带出，本页会话内一直保留） */
export const growthTitles = new Map<string, string>()
