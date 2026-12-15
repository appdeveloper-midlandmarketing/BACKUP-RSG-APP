import React, { useEffect, useState } from 'react';

const DEFAULT_LOGO_SRC = '/RSG%20logo.png';
const OVERRIDE_CANDIDATES = ['/logo.svg', '/logo.png'] as const;

let resolvedLogoCache: string | null = null;
let probePromise: Promise<string> | null = null;

function resolveLogoSrc(): Promise<string> {
  if (resolvedLogoCache) return Promise.resolve(resolvedLogoCache);
  if (probePromise) return probePromise;

  probePromise = new Promise<string>((resolve) => {
    if (typeof window === 'undefined') {
      resolvedLogoCache = DEFAULT_LOGO_SRC;
      resolve(DEFAULT_LOGO_SRC);
      return;
    }

    const tryNext = (idx: number) => {
      if (idx >= OVERRIDE_CANDIDATES.length) {
        resolvedLogoCache = DEFAULT_LOGO_SRC;
        resolve(DEFAULT_LOGO_SRC);
        return;
      }
      const url = OVERRIDE_CANDIDATES[idx];
      const img = new Image();
      img.onload = () => {
        resolvedLogoCache = url;
        resolve(url);
      };
      img.onerror = () => tryNext(idx + 1);
      img.src = url;
    };

    tryNext(0);
  });

  return probePromise;
}

export interface LogoProps {
  size?: number;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Shared RSG brand diamond logo component.
 * Automatically uses /logo.svg or /logo.png in /client-portal/public if present,
 * falling back to /RSG logo.png in /client-portal/public.
 */
export const Logo: React.FC<LogoProps> = React.memo(
  ({ size = 36, alt = 'RSG Logo', className, style }) => {
    const [src, setSrc] = useState<string>(() => resolvedLogoCache || DEFAULT_LOGO_SRC);

    useEffect(() => {
      let active = true;
      resolveLogoSrc().then((resolved) => {
        if (active && resolved !== src) {
          setSrc(resolved);
        }
      });
      return () => {
        active = false;
      };
    }, [src]);

    return (
      <img
        src={src}
        alt={alt}
        width={size}
        height={size}
        className={className}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          objectFit: 'contain',
          borderRadius: 'var(--radius-md)',
          flexShrink: 0,
          display: 'block',
          ...style,
        }}
        onError={() => {
          if (src !== DEFAULT_LOGO_SRC) {
            setSrc(DEFAULT_LOGO_SRC);
          }
        }}
      />
    );
  }
);

Logo.displayName = 'Logo';
