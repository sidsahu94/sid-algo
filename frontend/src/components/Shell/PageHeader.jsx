import React from 'react';
import { Icon } from './Icons.jsx';

export function PageHeader({
  title,
  section,
  description,
  canGoBack,
  onGoBack,
  onNavigate,
  helpTopicId,
  onOpenHelp,
  rightSlot = null
}) {
  return (
    <div className="page-header">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
        <div className="breadcrumbs" aria-label="Breadcrumb">
          {canGoBack && (
            <button type="button" onClick={onGoBack} style={{ color: 'var(--accent-cyan)', fontWeight: 600, marginRight: '6px' }}>
              ← Back
            </button>
          )}
          <button type="button" onClick={() => onNavigate('/dashboard')}>Home</button>
          {section && (
            <>
              <span aria-hidden="true">/</span>
              <span>{section}</span>
            </>
          )}
          <span aria-hidden="true">/</span>
          <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>{title}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: 'clamp(17px, 1.8vw, 22px)', fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.2 }}>{title}</h1>
          {helpTopicId && (
            <button
              type="button"
              onClick={() => onOpenHelp(helpTopicId)}
              title="Open contextual visual user guide for this workspace"
              aria-label={`Help guide for ${title}`}
              style={{
                width: '24px',
                height: '24px',
                borderRadius: '3px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-secondary)',
                color: 'var(--accent-gold)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                touchAction: 'manipulation'
              }}
            >
              <Icon name="help" size={13} />
            </button>
          )}
        </div>
        {description && (
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.4 }}>{description}</p>
        )}
      </div>
      {rightSlot && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {rightSlot}
        </div>
      )}
    </div>
  );
}
