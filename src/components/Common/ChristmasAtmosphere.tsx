// src/components/Common/ChristmasAtmosphere.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { Snowflake } from 'lucide-react';

interface Flake {
  id: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
  sway: number;
}

const BULBS = [
  { cx: 48, cy: 13, color: '#f3c65f', glow: 'rgba(243, 198, 95, 0.7)', delay: '0s' },
  { cx: 128, cy: 17, color: '#c82333', glow: 'rgba(200, 35, 51, 0.65)', delay: '0.7s' },
  { cx: 212, cy: 11, color: '#2eb872', glow: 'rgba(46, 184, 114, 0.6)', delay: '1.4s' },
  { cx: 296, cy: 16, color: '#f3c65f', glow: 'rgba(243, 198, 95, 0.7)', delay: '2.1s' },
  { cx: 384, cy: 18, color: '#c82333', glow: 'rgba(200, 35, 51, 0.65)', delay: '0.4s' },
  { cx: 472, cy: 12, color: '#f8e6b0', glow: 'rgba(248, 230, 176, 0.7)', delay: '1.1s' },
  { cx: 560, cy: 17, color: '#2eb872', glow: 'rgba(46, 184, 114, 0.6)', delay: '1.8s' },
  { cx: 648, cy: 19, color: '#f3c65f', glow: 'rgba(243, 198, 95, 0.7)', delay: '0.2s' },
  { cx: 736, cy: 13, color: '#c82333', glow: 'rgba(200, 35, 51, 0.65)', delay: '1.5s' },
  { cx: 824, cy: 17, color: '#f3c65f', glow: 'rgba(243, 198, 95, 0.7)', delay: '2.4s' },
  { cx: 912, cy: 12, color: '#2eb872', glow: 'rgba(46, 184, 114, 0.6)', delay: '0.9s' },
  { cx: 1000, cy: 18, color: '#c82333', glow: 'rgba(200, 35, 51, 0.65)', delay: '1.7s' },
  { cx: 1088, cy: 14, color: '#f3c65f', glow: 'rgba(243, 198, 95, 0.7)', delay: '0.5s' },
  { cx: 1176, cy: 17, color: '#f8e6b0', glow: 'rgba(248, 230, 176, 0.7)', delay: '2.0s' },
  { cx: 1264, cy: 11, color: '#2eb872', glow: 'rgba(46, 184, 114, 0.6)', delay: '1.2s' },
  { cx: 1352, cy: 16, color: '#c82333', glow: 'rgba(200, 35, 51, 0.65)', delay: '0.3s' },
  { cx: 1404, cy: 12, color: '#f3c65f', glow: 'rgba(243, 198, 95, 0.7)', delay: '1.6s' },
];

export const ChristmasAtmosphere: React.FC = () => {
  const [snowEnabled, setSnowEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('kaha_xmas_snow');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const toggleSnow = () => {
    setSnowEnabled(prev => {
      const next = !prev;
      try {
        localStorage.setItem('kaha_xmas_snow', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Deterministic snowflake distribution so layout never flickers on re-render
  const flakes = useMemo<Flake[]>(() => {
    const count = 20;
    return Array.from({ length: count }, (_, i) => {
      const seed = (i * 37 + 13) % 100;
      return {
        id: i,
        left: ((i * 5.1 + (seed % 7)) % 98) + 1,
        size: 3 + (i % 4) * 1.4,
        duration: 12 + (i % 6) * 2.6,
        delay: -((i * 1.9) % 16),
        opacity: 0.35 + (i % 4) * 0.14,
        sway: i % 2 === 0 ? 18 : -18
      };
    });
  }, []);

  return (
    <>
      {/* Guirnalda superior sutil de luces cálidas navideñas */}
      <div
        className="fixed top-0 inset-x-0 z-50 pointer-events-none overflow-hidden h-7 select-none"
        aria-hidden="true"
        id="kaha-xmas-garland"
      >
        <svg
          viewBox="0 0 1440 28"
          preserveAspectRatio="none"
          className="w-full h-full"
        >
          {/* Cable fino verde pino */}
          <path
            d="M0,4 Q120,21 240,7 T480,10 T720,14 T960,9 T1200,14 T1440,6"
            fill="none"
            stroke="#165239"
            strokeOpacity="0.45"
            strokeWidth="1.4"
          />
          {/* Luces colgantes */}
          {BULBS.map((b, idx) => (
            <g key={idx}>
              <rect
                x={b.cx - 1.6}
                y={b.cy - 4.2}
                width="3.2"
                height="3"
                rx="0.8"
                fill="#165239"
              />
              <circle
                cx={b.cx}
                cy={b.cy + 1.5}
                r="6.5"
                fill={b.glow}
                className={reducedMotion ? '' : 'xmas-bulb-halo'}
                style={{ animationDelay: b.delay }}
              />
              <circle
                cx={b.cx}
                cy={b.cy + 1.5}
                r="2.8"
                fill={b.color}
                className={reducedMotion ? '' : 'xmas-bulb-core'}
                style={{ animationDelay: b.delay }}
              />
            </g>
          ))}
        </svg>
      </div>

      {/* Nieve suave y discreta (respetando prefers-reduced-motion y el toggle del usuario) */}
      {snowEnabled && !reducedMotion && (
        <div
          className="fixed inset-0 z-40 pointer-events-none overflow-hidden select-none"
          aria-hidden="true"
          id="kaha-xmas-snowfall"
        >
          {flakes.map(f => (
            <span
              key={f.id}
              className="xmas-snowflake"
              style={{
                left: `${f.left}%`,
                width: `${f.size}px`,
                height: `${f.size}px`,
                opacity: f.opacity,
                animationDuration: `${f.duration}s`,
                animationDelay: `${f.delay}s`,
                ['--xmas-sway' as string]: `${f.sway}px`
              }}
            />
          ))}
        </div>
      )}

      {/* Botón discreto en esquina inferior derecha (desktop) para pausar/activar nieve */}
      {!reducedMotion && (
        <button
          type="button"
          onClick={toggleSnow}
          title={snowEnabled ? 'Pausar nieve navideña' : 'Activar nieve navideña'}
          aria-label={snowEnabled ? 'Pausar nieve navideña' : 'Activar nieve navideña'}
          className="hidden sm:inline-flex fixed bottom-4 right-4 z-40 items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold bg-[#0d3324]/90 hover:bg-[#165239] text-[#f8e6b0] border border-[#d4a23e]/40 shadow-md backdrop-blur-xs transition-all cursor-pointer"
          id="kaha-xmas-snow-toggle"
        >
          <Snowflake className={`w-3.5 h-3.5 ${snowEnabled ? 'text-[#f3c65f]' : 'text-white/50'}`} />
          <span>{snowEnabled ? 'Nieve' : 'Sin nieve'}</span>
        </button>
      )}
    </>
  );
};
