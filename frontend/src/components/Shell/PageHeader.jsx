import React from 'react';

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
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
        <div className="breadcrumbs" aria-label="Breadcrumb">
          {canGoBack && (
            <button type="button" onClick={onGoBack} style={{ color: 'var(--accent-cyan)', fontWeight: 700, marginRight: '4px' }}>
              ← Back
            </button>
          )}
          <button type="button" onClick={() => onNavigate('/dashboard')}>Home</button>
          {section && (
            <>
              <span>/</span>
              <span>{section}</span>
            </>
          )}
          <span>/</span>
          <strong style={{ color: 'var(--text-main)' }}>{title}</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: '16px', fontWeight: 800, letterSpacing: '-0.01em' }}>{title}</h1>
          {helpTopicId && (
            <button
              type="button"
              onClick={() => onOpenHelp(helpTopicId)}
              title="Open contextual visual user guide for this workspace"
              aria-label={`Help guide for ${title}`}
              style={{
                width: '20px',
                height: '20px',
                borderRadius: '50%',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-card)',
                color: 'var(--accent-gold)',
                fontSize: '11px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              ?
            </button>
          )}
        </div>
        {description && (
          <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{description}</p>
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
