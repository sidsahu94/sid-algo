import React from 'react';

const PATHS = {
  home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20h14V9.5" /></>,
  radar: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /></>,
  chart: <><path d="M3 3v18h18" /><path d="m7 14 4-4 3 3 5-6" /></>,
  layers: <><path d="m12 3 9 4.5-9 4.5-9-4.5Z" /><path d="m3 12 9 4.5 9-4.5" /><path d="m3 16.5 9 4.5 9-4.5" /></>,
  news: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 9h8M8 13h8M8 17h5" /></>,
  layout: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M15 4v16" /></>,
  shield: <><path d="M12 3 4 6.5v5.5c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V6.5Z" /><path d="m9.5 12 1.8 1.8 3.5-3.8" /></>,
  scan: <><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M7 12h10" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  play: <polygon points="7,5 19,12 7,19" />,
  journal: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3Z" /></>,
  bell: <><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9" /><path d="M10 19a2 2 0 0 0 4 0" /></>,
  sliders: <><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2" /><circle cx="15" cy="17" r="2" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 0 1 5 .8c0 1.7-2.5 2.2-2.5 3.7" /><circle cx="12" cy="17" r="0.6" fill="currentColor" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  chevLeft: <path d="m15 6-6 6 6 6" />,
  chevRight: <path d="m9 6 6 6-6 6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  refresh: <><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16" /><path d="M20 20v-4h-4" /></>,
  download: <><path d="M12 4v11" /><path d="m7 11 5 5 5-5" /><path d="M4 20h16" /></>,
  upload: <><path d="M12 16V5" /><path d="m7 10 5-5 5 5" /><path d="M4 20h16" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  star: <polygon points="12,3 14.8,8.7 21,9.6 16.5,14 17.6,20.2 12,17.3 6.4,20.2 7.5,14 3,9.6 9.2,8.7" />,
  crosshair: <><circle cx="12" cy="12" r="8" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></>,
  hline: <><path d="M3 12h18" /><circle cx="12" cy="12" r="2" fill="currentColor" /></>,
  vline: <><path d="M12 3v18" /><circle cx="12" cy="12" r="2" fill="currentColor" /></>,
  trend: <><path d="m4 18 16-12" /><circle cx="6" cy="16.5" r="1.8" /><circle cx="18" cy="7.5" r="1.8" /></>,
  fib: <><path d="M4 6h16M4 11h16M4 16h16M4 20h16" strokeDasharray="2 2" /><path d="M6 20 18 6" /></>,
  rect: <rect x="4" y="6" width="16" height="12" rx="1.5" />,
  type: <><path d="M5 6h14M12 6v13M9 19h6" /></>,
  trash: <><path d="M4 7h16M9 4h6M6 7l1 13h10l1-13" /></>
};

export function Icon({ name, size = 16, strokeWidth = 1.5, style = {}, className = '' }) {
  const shape = PATHS[name] || PATHS.home;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
    >
      {shape}
    </svg>
  );
}

/**
 * Custom Geometric Asset Emblem SVG (no emojis or external image hotlinks).
 */
export function AssetEmblem({ symbol = 'BTCUSDT', size = 26 }) {
  const s = String(symbol || '').toUpperCase();
  if (s.startsWith('BTC')) {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="16" cy="16" r="14" fill="#20190E" stroke="#C9A45C" strokeWidth="1.5" />
        <path d="M12 9h5.5a3 3 0 0 1 0 6H12V9Zm0 6h6a3.2 3.2 0 0 1 0 6.4H12V15Z" fill="none" stroke="#E8B45A" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M14.5 7v2M17.5 7v2M14.5 21.4V25M17.5 21.4V25" stroke="#E8B45A" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (s.startsWith('ETH')) {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="16" cy="16" r="14" fill="#101B28" stroke="#38BDF8" strokeWidth="1.5" />
        <polygon points="16,6 22.5,16 16,19.8 9.5,16" fill="rgba(56,189,248,0.28)" stroke="#38BDF8" strokeWidth="1.4" strokeLinejoin="round" />
        <polygon points="16,26 22.5,17.8 16,21.4 9.5,17.8" fill="none" stroke="#38BDF8" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    );
  }
  if (s.startsWith('XAU') || s.startsWith('GOLD')) {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="16" cy="16" r="14" fill="#1E180B" stroke="#C9A45C" strokeWidth="1.5" />
        <polygon points="10,21 14,21 15.5,16.5 11.5,16.5" fill="rgba(201,164,92,0.35)" stroke="#C9A45C" strokeWidth="1.3" strokeLinejoin="round" />
        <polygon points="16.5,21 22,21 23,16.5 17.5,16.5" fill="rgba(201,164,92,0.35)" stroke="#C9A45C" strokeWidth="1.3" strokeLinejoin="round" />
        <polygon points="13,15 19,15 20,10.5 14,10.5" fill="rgba(232,180,90,0.45)" stroke="#E8B45A" strokeWidth="1.3" strokeLinejoin="round" />
      </svg>
    );
  }
  if (s.startsWith('XAG') || s.startsWith('USOIL')) {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="16" cy="16" r="14" fill="#161D26" stroke="#A7B2BC" strokeWidth="1.5" />
        <polygon points="16,7 22,16.5 16,25 10,16.5" fill="rgba(167,178,188,0.22)" stroke="#A7B2BC" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    );
  }
  if (s.startsWith('SOL')) {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="16" cy="16" r="14" fill="#0E201D" stroke="#21C6A5" strokeWidth="1.5" />
        <path d="M9.5 11.5h11l2 2.2h-11Zm2 4.5h11l-2 2.2h-11Zm-2 4.5h11l2 2.2h-11Z" fill="#21C6A5" />
      </svg>
    );
  }
  if (s.includes('EUR') || s.includes('GBP') || s.includes('JPY') || s.includes('AUD')) {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flexShrink: 0 }}>
        <circle cx="16" cy="16" r="14" fill="#111C28" stroke="#38BDF8" strokeWidth="1.5" />
        <circle cx="16" cy="16" r="8.5" fill="none" stroke="#C9A45C" strokeWidth="1.2" strokeDasharray="2 3.2" />
        <path d="M12.5 16h7M16 11.5v9" stroke="#EDF2F5" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" style={{ flexShrink: 0 }}>
      <rect x="2" y="2" width="28" height="28" rx="4" fill="#141C24" stroke="#21C6A5" strokeWidth="1.4" />
      <path d="M8 21V13M13 21V9M18 21v-6M23 21V11" stroke="#21C6A5" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Lightweight GPU-friendly Ambient Horizon Canvas for primary Command Desk hero (auto-pauses on reduced-motion/hidden tabs).
 */
export function AmbientHorizonCanvas({ accentColor = '#00C987' }) {
  const ref = React.useRef(null);
  React.useEffect(() => {
    const canvas = ref.current;
    if (!canvas || typeof window === 'undefined') return undefined;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    const nodes = Array.from({ length: 24 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 37 + 13) % 100) / 100,
      vx: ((i % 2 === 0 ? 1 : -1) * (0.00018 + (i % 5) * 0.00004)),
      r: 1.1 + (i % 3) * 0.65,
      gold: i % 4 === 0
    }));

    const draw = () => {
      const w = canvas.clientWidth || 600;
      const h = canvas.clientHeight || 120;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);

      // Perspective horizon floor lines
      ctx.strokeStyle = 'rgba(66, 200, 232, 0.07)';
      ctx.lineWidth = 1;
      for (let row = 1; row <= 3; row++) {
        const y = (h / 4) * row;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      for (const n of nodes) {
        if (!reduced) {
          n.x += n.vx;
          if (n.x > 1.02) n.x = -0.02;
          if (n.x < -0.02) n.x = 1.02;
        }
        const px = n.x * w;
        const py = n.y * h;
        ctx.fillStyle = n.gold ? 'rgba(214, 179, 106, 0.36)' : accentColor;
        ctx.globalAlpha = n.gold ? 0.55 : 0.32;
        ctx.beginPath();
        ctx.arc(px, py, n.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!reduced && !document.hidden) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => { if (rafId) cancelAnimationFrame(rafId); };
  }, [accentColor]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', opacity: 0.72 }}
    />
  );
}

/**
 * Custom Bespoke News Topic Thumbnail Art (matches asset class cleanly without stock hotlinks).
 */
export function NewsTopicThumb({ ticker = '', title = '', size = 44 }) {
  const s = `${ticker} ${title}`.toUpperCase();
  if (s.includes('XAU') || s.includes('GOLD') || s.includes('SILVER') || s.includes('XAG')) {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, borderRadius: '4px', border: '1px solid rgba(214,179,106,0.4)' }}>
        <defs>
          <linearGradient id="ntGoldBar" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F5DDA2" />
            <stop offset="55%" stopColor="#C9A45C" />
            <stop offset="100%" stopColor="#7C5E22" />
          </linearGradient>
        </defs>
        <rect width="48" height="48" fill="#14110A" />
        <polygon points="10,33 22,33 25,25 13,25" fill="url(#ntGoldBar)" />
        <polygon points="24,33 38,33 40,25 27,25" fill="url(#ntGoldBar)" />
        <polygon points="16,23 31,23 33,15 19,15" fill="url(#ntGoldBar)" stroke="#FFF2CC" strokeWidth="0.6" />
      </svg>
    );
  }
  if (s.includes('BTC') || s.includes('ETH') || s.includes('SOL') || s.includes('CRYPTO')) {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, borderRadius: '4px', border: '1px solid rgba(66,200,232,0.38)' }}>
        <defs>
          <radialGradient id="ntCryptoGlow" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="rgba(66,200,232,0.42)" />
            <stop offset="100%" stopColor="#09101A" />
          </radialGradient>
        </defs>
        <rect width="48" height="48" fill="url(#ntCryptoGlow)" />
        <circle cx="24" cy="24" r="14" fill="#161D28" stroke="#D6B36A" strokeWidth="1.5" />
        <path d="M19 16h6.5a3.2 3.2 0 0 1 0 6.4H19V16Zm0 6.4h7a3.4 3.4 0 0 1 0 6.8H19v-6.8Z" fill="none" stroke="#E8B45A" strokeWidth="1.7" />
        <path d="M22 14v2M25 14v2M22 29.2v2.4M25 29.2v2.4" stroke="#E8B45A" strokeWidth="1.4" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, borderRadius: '4px', border: '1px solid rgba(0,201,135,0.35)' }}>
      <rect width="48" height="48" fill="#0B141D" />
      <path d="M6 34h36M6 24h36M6 14h36" stroke="#1E2D3D" strokeWidth="1" />
      <line x1="14" y1="22" x2="14" y2="36" stroke="#00C987" strokeWidth="1.6" />
      <rect x="11" y="25" width="6" height="8" fill="#00C987" />
      <line x1="24" y1="15" x2="24" y2="31" stroke="#00C987" strokeWidth="1.6" />
      <rect x="21" y="19" width="6" height="9" fill="#00C987" />
      <line x1="34" y1="10" x2="34" y2="27" stroke="#D6B36A" strokeWidth="1.6" />
      <rect x="31" y="14" width="6" height="10" fill="#D6B36A" />
    </svg>
  );
}

/**
 * Architectural PBR-Styled Vector CGI Graphics for Home, Strategies, and News headers (lightweight, GPU-friendly).
 */
export function SidCgiGraphic({ variant = 'matrix', width = 160, height = 84 }) {
  if (variant === 'vault') {
    return (
      <svg width={width} height={height} viewBox="0 0 180 96" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
        <defs>
          <linearGradient id="cgiGoldA" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F5DDA2" /><stop offset="55%" stopColor="#C9A45C" /><stop offset="100%" stopColor="#6E521C" />
          </linearGradient>
        </defs>
        <rect x="1" y="1" width="178" height="94" rx="3" fill="var(--bg-canvas)" stroke="var(--border-strong)" />
        <polygon points="90,12 136,33 136,68 90,86 44,68 44,33" fill="var(--bg-petrol)" stroke="url(#cgiGoldA)" strokeWidth="1.5" />
        <polygon points="90,12 136,33 90,52 44,33" fill="rgba(214,179,106,0.22)" stroke="url(#cgiGoldA)" strokeWidth="1.1" />
        <line x1="90" y1="52" x2="90" y2="86" stroke="#00C987" strokeWidth="1.5" />
        <circle cx="90" cy="48" r="8" fill="var(--bg-canvas)" stroke="#42C8E8" strokeWidth="1.7" />
        <circle cx="90" cy="48" r="3" fill="#00C987" />
      </svg>
    );
  }
  if (variant === 'regime') {
    return (
      <svg width={width} height={height} viewBox="0 0 180 96" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
        <rect x="1" y="1" width="178" height="94" rx="3" fill="var(--bg-canvas)" stroke="var(--border-strong)" />
        <circle cx="90" cy="48" r="36" fill="none" stroke="var(--border-color)" strokeDasharray="3 3" />
        <circle cx="90" cy="48" r="23" fill="none" stroke="#42C8E8" strokeWidth="1.4" opacity="0.85" />
        <path d="M90 10v76M52 48h76" stroke="var(--border-color)" strokeWidth="1" opacity="0.6" />
        <polygon points="90,18 118,44 102,74 66,62" fill="rgba(0,201,135,0.2)" stroke="#00C987" strokeWidth="1.6" />
        <circle cx="90" cy="18" r="3" fill="#F5DDA2" />
        <circle cx="118" cy="44" r="3" fill="#42C8E8" />
      </svg>
    );
  }
  if (variant === 'globe') {
    return (
      <svg width={width} height={height} viewBox="0 0 180 96" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
        <defs>
          <radialGradient id="cgiGlobeAura" cx="50%" cy="48%" r="48%">
            <stop offset="0%" stopColor="rgba(66, 200, 232, 0.28)" />
            <stop offset="100%" stopColor="rgba(9, 12, 18, 0)" />
          </radialGradient>
        </defs>
        <rect x="1" y="1" width="178" height="94" rx="3" fill="var(--bg-canvas)" stroke="var(--border-strong)" />
        <circle cx="90" cy="48" r="42" fill="url(#cgiGlobeAura)" />
        <circle cx="90" cy="48" r="33" fill="none" stroke="#42C8E8" strokeWidth="1.3" opacity="0.85" />
        <ellipse cx="90" cy="48" rx="17" ry="33" fill="none" stroke="#00C987" strokeWidth="1.1" opacity="0.7" />
        <ellipse cx="90" cy="48" rx="46" ry="11" fill="none" stroke="#D6B36A" strokeWidth="1.15" transform="rotate(-14 90 48)" opacity="0.75" />
        <line x1="20" y1="48" x2="160" y2="48" stroke="var(--border-color)" strokeDasharray="3 3" />
        <circle cx="72" cy="36" r="3" fill="#00C987" />
        <circle cx="110" cy="54" r="3" fill="#F5DDA2" />
        <circle cx="92" cy="20" r="2.6" fill="#42C8E8" />
        <polyline points="18,80 44,68 72,72 100,42 130,48 162,24" fill="none" stroke="#00C987" strokeWidth="1.7" />
      </svg>
    );
  }
  if (variant === 'strategy') {
    return (
      <svg width={width} height={height} viewBox="0 0 180 96" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
        <defs>
          <linearGradient id="cgiKnightGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F8E2A6" />
            <stop offset="50%" stopColor="#C9A45C" />
            <stop offset="100%" stopColor="#6A4E1A" />
          </linearGradient>
          <radialGradient id="cgiStratAura" cx="72%" cy="46%" r="48%">
            <stop offset="0%" stopColor="rgba(214, 179, 106, 0.34)" />
            <stop offset="100%" stopColor="rgba(9, 12, 18, 0)" />
          </radialGradient>
        </defs>
        <rect x="1" y="1" width="178" height="94" rx="3" fill="var(--bg-canvas)" stroke="var(--border-strong)" />
        <rect x="1" y="1" width="178" height="94" rx="3" fill="url(#cgiStratAura)" />
        <path d="M16 78h148M16 58h148M16 38h148" stroke="var(--border-color)" strokeWidth="1" opacity="0.5" />
        <ellipse cx="136" cy="80" rx="28" ry="5" fill="none" stroke="#D6B36A" strokeWidth="1.1" opacity="0.7" />
        <g>
          <rect x="30" y="54" width="6" height="22" rx="1" fill="#00C987" opacity="0.75" />
          <rect x="44" y="44" width="6" height="32" rx="1" fill="#00C987" opacity="0.85" />
          <rect x="58" y="58" width="6" height="18" rx="1" fill="#FF5D68" opacity="0.72" />
          <rect x="72" y="34" width="6" height="42" rx="1" fill="#00C987" opacity="0.9" />
          <rect x="86" y="24" width="6" height="52" rx="1" fill="#42C8E8" opacity="0.9" />
          <rect x="100" y="40" width="6" height="36" rx="1" fill="#00C987" opacity="0.85" />
        </g>
        {/* Sculpted Metallic Gold Chess Knight Silhouette */}
        <path d="M122 78h30l-3-7h-24l-3 7Zm4-9c1-12 7-20 12-26l-10 3-4-5 11-11 2-8 6 5c8 2 14 11 13 24-1 7-4 12-6 18h-24Z" fill="url(#cgiKnightGold)" stroke="#FFF0C2" strokeWidth="0.9" />
        <circle cx="135" cy="27" r="1.5" fill="#090C12" />
      </svg>
    );
  }
  return (
    <svg width={width} height={height} viewBox="0 0 220 96" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <defs>
        <radialGradient id="cgiMatrixAura" cx="76%" cy="32%" r="55%">
          <stop offset="0%" stopColor="rgba(0, 201, 135, 0.28)" />
          <stop offset="100%" stopColor="rgba(9, 12, 18, 0)" />
        </radialGradient>
        <linearGradient id="cgiGoldCandle" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F5DDA2" /><stop offset="100%" stopColor="#C9A45C" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="218" height="94" rx="3" fill="var(--bg-canvas)" stroke="var(--border-strong)" />
      <rect x="1" y="1" width="218" height="94" rx="3" fill="url(#cgiMatrixAura)" />
      <path d="M14 78h192M14 58h192M14 38h192M14 18h192" stroke="var(--border-color)" strokeWidth="1" opacity="0.45" />
      <path d="M50 10v76M100 10v76M150 10v76M200 10v76" stroke="var(--border-color)" strokeWidth="1" opacity="0.45" />
      <g strokeWidth="1.5">
        <line x1="34" y1="54" x2="34" y2="76" stroke="#20C997" /><rect x="30" y="60" width="8" height="10" fill="#20C997" />
        <line x1="56" y1="44" x2="56" y2="68" stroke="#20C997" /><rect x="52" y="50" width="8" height="12" fill="#20C997" />
        <line x1="78" y1="48" x2="78" y2="66" stroke="#E56B72" /><rect x="74" y="52" width="8" height="9" fill="#E56B72" />
        <line x1="100" y1="34" x2="100" y2="60" stroke="#20C997" /><rect x="96" y="40" width="8" height="14" fill="#20C997" />
        <line x1="122" y1="26" x2="122" y2="50" stroke="#20C997" /><rect x="118" y="30" width="8" height="13" fill="#20C997" />
        <line x1="144" y1="32" x2="144" y2="54" stroke="#E56B72" /><rect x="140" y="36" width="8" height="10" fill="#E56B72" />
        <line x1="166" y1="20" x2="166" y2="46" stroke="#20C997" /><rect x="162" y="25" width="8" height="14" fill="#20C997" />
        <line x1="188" y1="12" x2="188" y2="38" stroke="#F5DDA2" /><rect x="184" y="16" width="8" height="14" fill="url(#cgiGoldCandle)" />
      </g>
      <path d="M22 68 C 70 62, 110 42, 198 18" fill="none" stroke="#42C8E8" strokeWidth="1.7" />
      <path d="M22 76 C 85 72, 130 58, 198 44" fill="none" stroke="#E56B72" strokeWidth="1.3" strokeDasharray="3 3" />
    </svg>
  );
}
