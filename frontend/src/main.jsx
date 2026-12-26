import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';

if ('serviceWorker' in navigator) {
  let refreshing = false;
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      if (reg.waiting) {
        window.dispatchEvent(new CustomEvent('sid:sw-update', { detail: { registration: reg } }));
      }
      reg.addEventListener('updatefound', () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
            window.dispatchEvent(new CustomEvent('sid:sw-update', { detail: { registration: reg } }));
          }
        });
      });
    }).catch(() => {});
  });
}

class TerminalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected workstation UI error' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', background: 'var(--bg-canvas, #090D12)', color: 'var(--text-main, #EDF2F5)', textAlign: 'center', gap: '12px' }}>
          <h1 style={{ fontSize: '18px', fontWeight: 700 }}>Workstation View Recovery</h1>
          <p style={{ fontSize: '13px', color: 'var(--text-muted, #7C8B98)', maxWidth: '460px' }}>{this.state.message}</p>
          <button type="button" onClick={() => window.location.reload()} style={{ padding: '8px 16px', background: '#21C6A5', color: '#090D12', border: 'none', borderRadius: '4px', fontWeight: 600, cursor: 'pointer' }}>
            Reload Workstation
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <TerminalErrorBoundary>
      <App />
    </TerminalErrorBoundary>
  </React.StrictMode>
);

const bootSplash = document.getElementById('sid-boot-splash');
if (bootSplash) bootSplash.remove();
