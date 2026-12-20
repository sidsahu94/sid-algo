import React from 'react';
import { Icon } from './Icons.jsx';

export const SIDEBAR_SECTIONS = [
  {
    group: 'Home',
    items: [
      { path: '/dashboard', label: 'Home', icon: 'home' },
      { path: '/ema-observer', label: '10/200 EMA Observer', icon: 'radar' },
      { path: '/charts', label: 'Charts', icon: 'chart' },
      { path: '/strategies', label: 'Strategies', icon: 'layers' },
      { path: '/news', label: 'News', icon: 'news' }
    ]
  },
  {
    group: 'Trading & risk',
    items: [
      { path: '/workspace', label: 'Pro Workspace', icon: 'layout' },
      { path: '/paper', label: 'Strategy Risk Desk', icon: 'shield' },
      { path: '/scanner', label: 'Market Scanner', icon: 'scan' }
    ]
  },
  {
    group: 'Research & journal',
    items: [
      { path: '/ai', label: 'AI & Kronos', icon: 'radar' },
      { path: '/backtesting', label: 'AI Backtesting', icon: 'clock' },
      { path: '/replay', label: 'Market Replay', icon: 'play' },
      { path: '/journal', label: 'Trade Journal', icon: 'journal' }
    ]
  },
  {
    group: 'System & more',
    items: [
      { path: '/alerts', label: 'Health & Alerts', icon: 'bell' },
      { path: '/settings', label: 'Settings', icon: 'sliders' },
      { path: '/help', label: 'Help Guide', icon: 'help' }
    ]
  }
];

export function Sidebar({ currentPath, collapsed, onToggleCollapse, onNavigate, unreadAlerts = 0, experienceLevel = 'INTERMEDIATE' }) {
  const [showAllSections, setShowAllSections] = React.useState(false);
  const isBeginner = experienceLevel === 'BEGINNER' && !showAllSections;
  const visibleSections = isBeginner
    ? SIDEBAR_SECTIONS.filter((s) => s.group === 'Home' || s.group === 'System & more')
    : SIDEBAR_SECTIONS;

  return (
    <aside className={`sid-sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Primary Sidebar Navigation">
      <div style={{ display: 'flex', justifyContent: collapsed ? 'center' : 'space-between', alignItems: 'center', padding: '0 4px 8px', borderBottom: '1px solid var(--border-color)' }}>
        {!collapsed && (
          <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--accent-silver)' }}>
            {isBeginner ? 'Essential Views' : 'Workspaces'}
          </span>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="btn"
          style={{ minHeight: '28px', padding: '4px 6px' }}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <Icon name={collapsed ? 'chevRight' : 'chevLeft'} size={14} />
        </button>
      </div>

      {visibleSections.map((sec) => (
        <div key={sec.group} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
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
                aria-current={active ? 'page' : undefined}
                className={`sid-nav-item ${active ? 'active' : ''}`}
              >
                <span style={{ width: '20px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Icon name={item.icon} size={16} />
                </span>
                <span className="sid-nav-label" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.label}
                </span>
                {!collapsed && badgeText !== null && (
                  <span className="mono" style={{ background: 'var(--accent-red)', color: 'var(--on-accent)', fontSize: '10px', fontWeight: 600, padding: '1px 6px', borderRadius: '4px' }}>
                    {badgeText}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}

      {experienceLevel === 'BEGINNER' && !collapsed && (
        <button
          type="button"
          className="btn"
          onClick={() => setShowAllSections((v) => !v)}
          style={{ marginTop: 'auto', fontSize: '11px', width: '100%' }}
        >
          {showAllSections ? 'Show Simple Menu' : 'Show Pro Workspaces'}
        </button>
      )}
      {!collapsed && (
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 6px 2px', fontSize: '11px', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)' }}>
          <button type="button" onClick={() => onNavigate('/terms')} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '11px' }}>Terms</button>
          <button type="button" onClick={() => onNavigate('/privacy')} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '11px' }}>Privacy</button>
        </div>
      )}
    </aside>
  );
}
