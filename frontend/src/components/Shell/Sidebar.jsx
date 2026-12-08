import React from 'react';

export const SIDEBAR_SECTIONS = [
  {
    group: 'HOME',
    items: [
      { path: '/dashboard', label: 'Home', icon: '◈' },
      { path: '/ema-observer', label: '10/200 EMA Observer', icon: '◎' },
      { path: '/charts', label: 'Charts', icon: '∿' },
      { path: '/strategies', label: 'Strategies', icon: '★' },
      { path: '/news', label: 'News', icon: '▤' }
    ]
  },
  {
    group: 'TRADING & RISK',
    items: [
      { path: '/workspace', label: 'Pro Workspace', icon: '▦' },
      { path: '/paper', label: 'Strategy Risk Desk', icon: '⚖' },
      { path: '/scanner', label: 'Market Scanner', icon: '⌖' }
    ]
  },
  {
    group: 'RESEARCH & JOURNAL',
    items: [
      { path: '/backtesting', label: 'AI Backtesting', icon: '⏱' },
      { path: '/replay', label: 'Market Replay', icon: '▶' },
      { path: '/journal', label: 'Trade Journal', icon: '✎' }
    ]
  },
  {
    group: 'SYSTEM & MORE',
    items: [
      { path: '/alerts', label: 'Health & Alerts', icon: '⛨' },
      { path: '/settings', label: 'Settings', icon: '⚙' },
      { path: '/help', label: 'Help Guide', icon: '?' }
    ]
  }
];

export function Sidebar({ currentPath, collapsed, onToggleCollapse, onNavigate, unreadAlerts = 0 }) {
  return (
    <aside className={`sid-sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Primary Sidebar Navigation">
      <div style={{ display: 'flex', justifyContent: collapsed ? 'center' : 'space-between', alignItems: 'center', padding: '2px 4px 6px', borderBottom: '1px solid var(--border-color)' }}>
        {!collapsed && (
          <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-gold)', letterSpacing: '1px' }}>
            WORKSPACES
          </span>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="btn"
          style={{ padding: '2px 7px', fontSize: '11px' }}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? '»' : '«'}
        </button>
      </div>

      {SIDEBAR_SECTIONS.map((sec) => (
        <div key={sec.group} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <div className="sid-nav-group-label">{sec.group}</div>
          {sec.items.map((item) => {
            const active = currentPath === item.path;
            const badgeText = item.path === '/alerts' && unreadAlerts > 0 ? unreadAlerts : null;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigate(item.path)}
                title={item.label}
                className={`sid-nav-item ${active ? 'active' : ''}`}
              >
                <span style={{ width: '18px', textAlign: 'center', flexShrink: 0, fontSize: '13px' }}>{item.icon}</span>
                <span className="sid-nav-label" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.label}
                </span>
                {!collapsed && badgeText !== null && (
                  <span style={{ background: 'var(--accent-red)', color: '#101316', fontSize: '9px', fontWeight: 800, padding: '1px 5px', borderRadius: '10px' }}>
                    {badgeText}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
