'use client';

import React, { useState, useRef, useCallback, ReactNode, CSSProperties } from 'react';

interface ThreeDCardProps {
  children: ReactNode;
  className?: string;
  maxRotation?: number;
  glowOpacity?: number;
  shadowBlur?: number;
  transitionDuration?: string;
  enableGlow?: boolean;
  enableShadow?: boolean;
  style?: CSSProperties;
}

export function ThreeDCard({
  children,
  className = '',
  maxRotation = 5,
  glowOpacity = 0.18,
  shadowBlur = 34,
  transitionDuration = '0.45s',
  enableGlow = true,
  enableShadow = true,
  style,
}: ThreeDCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  const [transform, setTransform] = useState({
    rotateX: 0,
    rotateY: 0,
    glowX: 50,
    glowY: 50,
    shadowX: 0,
    shadowY: 18,
    isHovered: false,
  });

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!cardRef.current) return;

      const rect = cardRef.current.getBoundingClientRect();
      const { width, height, left, top } = rect;
      if (width === 0 || height === 0) return;

      const mouseX = e.clientX - left;
      const mouseY = e.clientY - top;

      const xPct = mouseX / width - 0.5;
      const yPct = mouseY / height - 0.5;

      const newRotateX = yPct * -1 * maxRotation;
      const newRotateY = xPct * maxRotation;

      setTransform((prev) => ({
        ...prev,
        rotateX: newRotateX,
        rotateY: newRotateY,
        glowX: (mouseX / width) * 100,
        glowY: (mouseY / height) * 100,
        shadowX: enableShadow ? newRotateY * 1.1 : 0,
        shadowY: enableShadow ? 20 - newRotateX * 0.9 : 20,
      }));
    },
    [maxRotation, enableShadow]
  );

  const handleMouseEnter = useCallback(() => {
    setTransform((prev) => ({ ...prev, isHovered: true }));
  }, []);

  const handleMouseLeave = useCallback(() => {
    setTransform({
      rotateX: 0,
      rotateY: 0,
      glowX: 50,
      glowY: 50,
      shadowX: 0,
      shadowY: 18,
      isHovered: false,
    });
  }, []);

  // Keep backdropFilter on a dedicated layer without nested preserve-3d to avoid Chromium button repaint glitches
  const cardStyle: CSSProperties = {
    position: 'relative',
    borderRadius: 26,
    transform: `perspective(1100px) rotateX(${transform.rotateX}deg) rotateY(${transform.rotateY}deg)`,
    boxShadow: enableShadow
      ? `${transform.shadowX}px ${transform.shadowY}px ${shadowBlur}px rgba(15, 23, 42, 0.18)`
      : 'none',
    transition: `transform ${transitionDuration} cubic-bezier(0.22, 1, 0.36, 1), box-shadow ${transitionDuration} cubic-bezier(0.22, 1, 0.36, 1)`,
    willChange: 'transform',
    ...style,
  };

  return (
    <div style={{ perspective: '1200px' }} className={className}>
      <div
        ref={cardRef}
        onMouseMove={handleMouseMove}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={cardStyle}
      >
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 26,
            background: 'var(--glass-bg-elevated)',
            backdropFilter: 'blur(24px) saturate(165%)',
            WebkitBackdropFilter: 'blur(24px) saturate(165%)',
            border: '1px solid var(--glass-border-strong)',
            boxShadow: 'var(--glass-specular)',
            pointerEvents: 'none',
            zIndex: 0,
          }}
        />

        {enableGlow && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 1,
              borderRadius: 26,
              background: `radial-gradient(circle at ${transform.glowX}% ${transform.glowY}%, rgba(255, 255, 255, ${glowOpacity}), transparent 62%)`,
              opacity: transform.isHovered ? 1 : 0,
              transition: 'opacity 0.35s ease',
              pointerEvents: 'none',
            }}
          />
        )}

        <div style={{ position: 'relative', zIndex: 2 }}>{children}</div>
      </div>
    </div>
  );
}

export default ThreeDCard;
