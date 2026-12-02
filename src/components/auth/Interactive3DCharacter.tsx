'use client';

import React, { useMemo, useState } from 'react';

export type CharacterMood =
  | 'idle'
  | 'typing_email'
  | 'typing_password'
  | 'loading'
  | 'success'
  | 'error';

interface Interactive3DCharacterProps {
  mood: CharacterMood;
  lookProgress?: number;
  showPassword?: boolean;
}

export function Interactive3DCharacter({
  mood,
  lookProgress = 0,
  showPassword = false,
}: Interactive3DCharacterProps) {
  const [pointerTilt, setPointerTilt] = useState({ x: 0, y: 0 });

  const clampedProgress = Math.max(0, Math.min(1, lookProgress));

  const headTransform = useMemo(() => {
    const px = pointerTilt.x * 6;
    const py = pointerTilt.y * 6;

    switch (mood) {
      case 'typing_email':
        return `perspective(900px) rotateX(${-3 + py}deg) rotateY(${10 + clampedProgress * 12 + px}deg) translateZ(18px)`;
      case 'typing_password':
        return showPassword
          ? `perspective(900px) rotateX(${4 + py}deg) rotateY(${8 + px}deg) translateZ(14px)`
          : `perspective(900px) rotateX(${8 + py}deg) rotateY(${-6 + px}deg) translateZ(12px)`;
      case 'loading':
        return `perspective(900px) rotateX(${-6 + py}deg) rotateY(${6 + px}deg) rotateZ(-7deg) translateZ(16px)`;
      case 'success':
        return `perspective(900px) rotateX(-6deg) rotateY(${px}deg) translateY(-10px) translateZ(26px)`;
      case 'error':
        return `perspective(900px) rotateX(6deg) rotateY(${px}deg) translateZ(12px)`;
      case 'idle':
      default:
        return `perspective(900px) rotateX(${py}deg) rotateY(${px}deg) translateZ(14px)`;
    }
  }, [mood, clampedProgress, showPassword, pointerTilt]);

  const pupilOffset = useMemo(() => {
    switch (mood) {
      case 'typing_email':
        return { x: 4 + clampedProgress * 6, y: 2 };
      case 'typing_password':
        return showPassword ? { x: 5, y: 2 } : { x: 0, y: 2 };
      case 'loading':
        return { x: 3, y: -5 };
      case 'success':
        return { x: 0, y: -1 };
      case 'error':
        return { x: 0, y: 2 };
      case 'idle':
      default:
        return { x: pointerTilt.x * 4, y: pointerTilt.y * 3 };
    }
  }, [mood, clampedProgress, showPassword, pointerTilt]);

  const coveringEyes = mood === 'typing_password' && !showPassword;
  const peeking = mood === 'typing_password' && showPassword;

  const auraColor =
    mood === 'success'
      ? 'rgba(16, 185, 129, 0.38)'
      : mood === 'error'
      ? 'rgba(239, 68, 68, 0.38)'
      : mood === 'loading'
      ? 'rgba(56, 189, 248, 0.36)'
      : 'rgba(109, 93, 252, 0.3)';

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const y = ((e.clientY - rect.top) / rect.height - 0.5) * -2;
    setPointerTilt({ x, y });
  };

  return (
    <div
      className={`char3d-stage char3d-mood-${mood}`}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setPointerTilt({ x: 0, y: 0 })}
      aria-hidden="true"
    >
      <div
        className="char3d-aura"
        style={{
          background: `radial-gradient(circle, ${auraColor} 0%, transparent 70%)`,
        }}
      />

      <div
        className={`char3d-rig ${mood === 'loading' ? 'is-thinking' : ''} ${
          mood === 'success' ? 'is-happy' : ''
        } ${mood === 'error' ? 'is-error' : ''}`}
      >
        <div className="char3d-head-wrap" style={{ transform: headTransform }}>
          <div className="char3d-antenna">
            <div className="char3d-antenna-stem" />
            <div
              className={`char3d-antenna-orb ${mood === 'loading' ? 'pulse' : ''}`}
              style={{
                background:
                  mood === 'success'
                    ? 'radial-gradient(circle at 30% 30%, #6ee7b7, #059669)'
                    : mood === 'error'
                    ? 'radial-gradient(circle at 30% 30%, #fca5a5, #dc2626)'
                    : 'radial-gradient(circle at 30% 30%, #a5f3fc, #4f46e5)',
              }}
            />
          </div>

          <div className="char3d-ear char3d-ear-left" />
          <div className="char3d-ear char3d-ear-right" />

          <div className="char3d-head">
            <div className="char3d-head-gloss" />

            <div className="char3d-visor">
              <div className="char3d-brows">
                <div
                  className="char3d-brow"
                  style={{
                    transform:
                      mood === 'error'
                        ? 'translateY(3px) rotate(18deg)'
                        : mood === 'typing_email' || mood === 'loading'
                        ? 'translateY(-4px) rotate(-6deg)'
                        : mood === 'success'
                        ? 'translateY(-3px) rotate(-8deg)'
                        : 'translateY(0px) rotate(0deg)',
                  }}
                />
                <div
                  className="char3d-brow"
                  style={{
                    transform:
                      mood === 'error'
                        ? 'translateY(3px) rotate(-18deg)'
                        : mood === 'typing_email' || mood === 'loading'
                        ? 'translateY(-4px) rotate(6deg)'
                        : mood === 'success'
                        ? 'translateY(-3px) rotate(8deg)'
                        : 'translateY(0px) rotate(0deg)',
                  }}
                />
              </div>

              <div className="char3d-eyes">
                {[0, 1].map((eyeIdx) => {
                  const eyeSquint = mood === 'error';
                  return (
                    <div
                      key={eyeIdx}
                      className={`char3d-eye ${mood === 'idle' ? 'blink' : ''} ${
                        mood === 'success' ? 'happy' : ''
                      }`}
                      style={{
                        height: eyeSquint ? 22 : mood === 'success' ? 28 : 30,
                        transform: eyeSquint
                          ? eyeIdx === 0
                            ? 'rotate(10deg)'
                            : 'rotate(-10deg)'
                          : 'none',
                      }}
                    >
                      <div
                        className="char3d-pupil"
                        style={{
                          transform: `translate(${pupilOffset.x}px, ${pupilOffset.y}px) scale(${
                            mood === 'success' ? 1.12 : 1
                          })`,
                          background:
                            mood === 'error'
                              ? 'radial-gradient(circle at 35% 35%, #fecaca, #b91c1c)'
                              : mood === 'success'
                              ? 'radial-gradient(circle at 35% 35%, #a7f3d0, #047857)'
                              : 'radial-gradient(circle at 35% 35%, #bae6fd, #1d4ed8)',
                        }}
                      >
                        <div className="char3d-eye-sparkle" />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className="char3d-cheeks"
                style={{
                  opacity: mood === 'success' || mood === 'typing_password' ? 0.85 : 0.35,
                }}
              >
                <span className="char3d-cheek" />
                <span className="char3d-cheek" />
              </div>

              <div className="char3d-mouth-wrap">
                {mood === 'success' ? (
                  <div className="char3d-mouth-happy" />
                ) : mood === 'error' ? (
                  <div className="char3d-mouth-sad" />
                ) : mood === 'loading' ? (
                  <div className="char3d-mouth-thinking" />
                ) : mood === 'typing_email' ? (
                  <div className="char3d-mouth-curious" />
                ) : (
                  <div className="char3d-mouth-smile" />
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="char3d-torso-wrap">
          <div className="char3d-neck" />
          <div className="char3d-torso">
            <div className="char3d-chest-core">
              <span
                className="char3d-core-dot"
                style={{
                  background:
                    mood === 'success'
                      ? '#10b981'
                      : mood === 'error'
                      ? '#ef4444'
                      : mood === 'loading'
                      ? '#38bdf8'
                      : '#7c3aed',
                  boxShadow:
                    mood === 'success'
                      ? '0 0 14px #10b981'
                      : mood === 'error'
                      ? '0 0 14px #ef4444'
                      : '0 0 12px rgba(124, 58, 237, 0.7)',
                }}
              />
            </div>
          </div>
        </div>

        <div
          className="char3d-hand char3d-hand-left"
          style={{
            transform: coveringEyes
              ? 'translate3d(26px, -118px, 46px) rotate(-18deg) scale(1.06)'
              : peeking
              ? 'translate3d(24px, -116px, 46px) rotate(-14deg) scale(1.05)'
              : mood === 'success'
              ? 'translate3d(-18px, -74px, 32px) rotate(-32deg)'
              : mood === 'typing_email'
              ? 'translate3d(10px, -18px, 24px) rotate(12deg)'
              : mood === 'error'
              ? 'translate3d(-8px, -8px, 16px) rotate(-18deg)'
              : 'translate3d(0px, 0px, 20px) rotate(0deg)',
          }}
        />
        <div
          className="char3d-hand char3d-hand-right"
          style={{
            transform: coveringEyes
              ? 'translate3d(-26px, -118px, 46px) rotate(18deg) scale(1.06)'
              : peeking
              ? 'translate3d(12px, -46px, 30px) rotate(24deg)'
              : mood === 'loading'
              ? 'translate3d(-24px, -62px, 40px) rotate(22deg)'
              : mood === 'success'
              ? 'translate3d(18px, -74px, 32px) rotate(32deg)'
              : mood === 'typing_email'
              ? 'translate3d(14px, -22px, 28px) rotate(-18deg)'
              : mood === 'error'
              ? 'translate3d(8px, -8px, 16px) rotate(18deg)'
              : 'translate3d(0px, 0px, 20px) rotate(0deg)',
          }}
        />
      </div>

      <div className="char3d-floor-shadow" />
    </div>
  );
}

