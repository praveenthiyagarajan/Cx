import React, { useEffect, useState } from 'react';

export type KuruviState =
  | 'idle'
  | 'greeting'
  | 'curious'
  | 'thinking'
  | 'idea'
  | 'typing'
  | 'planning'
  | 'building'
  | 'pitching'
  | 'encouraging'
  | 'celebrating'
  | 'guiding';

export type KuruviSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';

export interface KuruviMascotProps {
  state?: KuruviState;
  size?: KuruviSize;
  className?: string;
  speechText?: string;
  showSpeechBubble?: boolean;
  onActionComplete?: () => void;
  interactive?: boolean;
  onClick?: () => void;
  title?: string;
  autoReturnToIdle?: boolean;
  idleTimeoutMs?: number;
}

const ASSET_PATHS = {
  greeting: '/assets/kuruvi/kuruvi_greeting.png',
  thinking: '/assets/kuruvi/kuruvi_thinking.png',
  idea: '/assets/kuruvi/kuruvi_idea.png',
  building: '/assets/kuruvi/kuruvi_building.png',
  celebrating: '/assets/kuruvi/kuruvi_celebrating.png',
  rawGreeting: '/assets/kuruvi/kuruvi_greeting_raw.jpg',
};

const SIZE_CLASSES: Record<KuruviSize, { container: string; img: string; bubbleText: string }> = {
  xs: {
    container: 'w-7 h-7 sm:w-8 sm:h-8',
    img: 'w-7 h-7 sm:w-8 sm:h-8',
    bubbleText: 'text-[10px]',
  },
  sm: {
    container: 'w-10 h-10 sm:w-11 sm:h-11',
    img: 'w-10 h-10 sm:w-11 sm:h-11',
    bubbleText: 'text-[11px]',
  },
  md: {
    container: 'w-16 h-16 sm:w-20 sm:h-20',
    img: 'w-16 h-16 sm:w-20 sm:h-20',
    bubbleText: 'text-xs',
  },
  lg: {
    container: 'w-24 h-24 sm:w-28 sm:h-28',
    img: 'w-24 h-24 sm:w-28 sm:h-28',
    bubbleText: 'text-xs sm:text-sm',
  },
  xl: {
    container: 'w-36 h-36 sm:w-40 sm:h-40',
    img: 'w-36 h-36 sm:w-40 sm:h-40',
    bubbleText: 'text-sm',
  },
  hero: {
    container: 'w-48 h-48 sm:w-56 sm:h-56',
    img: 'w-48 h-48 sm:w-56 sm:h-56',
    bubbleText: 'text-sm sm:text-base',
  },
};

const STATE_DEFAULT_DURATIONS: Record<KuruviState, number> = {
  idle: 0,
  greeting: 1800,
  curious: 1600,
  thinking: 2400,
  idea: 1800,
  typing: 0, // continuous while working
  planning: 2000,
  building: 0, // continuous or custom
  pitching: 2000,
  encouraging: 1600,
  celebrating: 2200,
  guiding: 1800,
};

export const KuruviMascot: React.FC<KuruviMascotProps> = ({
  state = 'idle',
  size = 'md',
  className = '',
  speechText,
  showSpeechBubble = false,
  onActionComplete,
  interactive = false,
  onClick,
  title = 'Kuruvi X – CampusX Founder Sparrow',
  autoReturnToIdle = true,
  idleTimeoutMs,
}) => {
  const [activeState, setActiveState] = useState<KuruviState>(state);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setActiveState(state);
    setImgError(false);
  }, [state]);

  // Handle automatic smooth return to idle
  useEffect(() => {
    if (!autoReturnToIdle || activeState === 'idle' || activeState === 'typing' || activeState === 'building') {
      return;
    }

    const duration = idleTimeoutMs ?? STATE_DEFAULT_DURATIONS[activeState] ?? 2000;
    if (duration <= 0) return;

    const timer = setTimeout(() => {
      setActiveState('idle');
      if (onActionComplete) {
        onActionComplete();
      }
    }, duration);

    return () => clearTimeout(timer);
  }, [activeState, autoReturnToIdle, idleTimeoutMs, onActionComplete]);

  // Determine image source based on active state
  const getImageSource = () => {
    if (imgError) return ASSET_PATHS.rawGreeting;
    switch (activeState) {
      case 'idle':
      case 'greeting':
      case 'encouraging':
      case 'guiding':
        return ASSET_PATHS.greeting;
      case 'thinking':
      case 'curious':
      case 'planning':
        return ASSET_PATHS.thinking;
      case 'idea':
      case 'pitching':
        return ASSET_PATHS.idea;
      case 'typing':
      case 'building':
        return ASSET_PATHS.building;
      case 'celebrating':
        return ASSET_PATHS.celebrating;
      default:
        return ASSET_PATHS.greeting;
    }
  };

  // Determine animation CSS class
  const getAnimationClass = () => {
    switch (activeState) {
      case 'idle':
        return 'animate-kuruvi-breathe';
      case 'greeting':
        return 'animate-kuruvi-wave';
      case 'curious':
        return 'animate-kuruvi-tilt';
      case 'thinking':
      case 'planning':
        return 'animate-kuruvi-think';
      case 'idea':
        return 'animate-kuruvi-idea';
      case 'typing':
      case 'building':
        return 'animate-kuruvi-typing';
      case 'celebrating':
        return 'animate-kuruvi-jump';
      case 'encouraging':
        return 'animate-kuruvi-nod';
      case 'guiding':
      case 'pitching':
        return 'animate-kuruvi-guide';
      default:
        return 'animate-kuruvi-breathe';
    }
  };

  const handleClick = () => {
    if (onClick) {
      onClick();
    } else if (interactive) {
      // Toggle a joyful greeting bounce when clicked
      setActiveState('greeting');
    }
  };

  const sizeMeta = SIZE_CLASSES[size];

  return (
    <div
      className={`relative inline-flex flex-col items-center select-none ${className}`}
      title={title}
    >
      {/* Optional Speech Bubble above Kuruvi */}
      {showSpeechBubble && speechText && (
        <div
          role="status"
          aria-live="polite"
          className="relative mb-2 max-w-[260px] sm:max-w-[320px] rounded-2xl border border-[#DDD6FE] bg-white px-3.5 py-2 shadow-sm text-left animate-in fade-in zoom-in-95 duration-200"
        >
          <p className={`${sizeMeta.bubbleText} font-medium leading-relaxed text-[#16132B]`}>
            {speechText}
          </p>
          {/* Triangular Tail pointing down towards Kuruvi */}
          <div
            aria-hidden="true"
            className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-3 w-3 rotate-45 border-b border-r border-[#DDD6FE] bg-white"
          />
        </div>
      )}

      {/* Mascot Frame */}
      <div
        onClick={handleClick}
        className={`relative ${sizeMeta.container} flex items-center justify-center ${
          interactive ? 'cursor-pointer hover:scale-105 active:scale-95 transition-transform' : ''
        }`}
      >
        {/* Layered Effect: Confetti shower during Celebrating */}
        {activeState === 'celebrating' && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -top-4 overflow-visible z-10">
            {[
              { left: '10%', delay: '0s', color: 'bg-amber-400', size: 'w-1.5 h-1.5' },
              { left: '25%', delay: '0.2s', color: 'bg-purple-500', size: 'w-2 h-1' },
              { left: '40%', delay: '0.4s', color: 'bg-emerald-400', size: 'w-1.5 h-2' },
              { left: '60%', delay: '0.1s', color: 'bg-rose-400', size: 'w-2 h-1.5' },
              { left: '75%', delay: '0.3s', color: 'bg-blue-400', size: 'w-1.5 h-1.5' },
              { left: '88%', delay: '0.5s', color: 'bg-orange-500', size: 'w-2 h-2' },
            ].map((c, i) => (
              <span
                key={i}
                className={`absolute rounded-xs ${c.color} ${c.size}`}
                style={{
                  left: c.left,
                  animation: `kuruvi-confetti 1.8s ease-out infinite`,
                  animationDelay: c.delay,
                }}
              />
            ))}
          </div>
        )}

        {/* Layered Effect: Lightbulb spark in Idea state */}
        {activeState === 'idea' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-3 z-10 flex items-center justify-center animate-kuruvi-sparkle"
          >
            <span className="flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full bg-amber-100 text-amber-500 shadow-xs border border-amber-300 text-xs font-bold">
              💡
            </span>
          </div>
        )}

        {/* Layered Effect: Thought bubble in Thinking state */}
        {activeState === 'thinking' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-2.5 right-0 z-10 flex items-center gap-0.5 rounded-full bg-purple-100 border border-purple-200 px-1.5 py-0.5 shadow-2xs"
          >
            <span className="h-1 w-1 rounded-full bg-purple-600 animate-pulse" />
            <span
              className="h-1 w-1 rounded-full bg-purple-600 animate-pulse"
              style={{ animationDelay: '0.2s' }}
            />
            <span
              className="h-1 w-1 rounded-full bg-purple-600 animate-pulse"
              style={{ animationDelay: '0.4s' }}
            />
          </div>
        )}

        {/* Layered Effect: Curiosity question mark in Curious state */}
        {activeState === 'curious' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-2 right-1 z-10 flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center rounded-full bg-purple-100 border border-purple-300 text-[10px] font-bold text-purple-700 shadow-2xs animate-bounce"
          >
            ?
          </div>
        )}

        {/* Layered Effect: Gear or Laptop in Building / Typing */}
        {(activeState === 'building' || activeState === 'typing') && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-1 right-0 z-10 flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center rounded-full bg-orange-100 border border-orange-300 text-[10px] font-bold text-orange-700 shadow-2xs"
          >
            ⚡
          </div>
        )}

        {/* Layered Effect: Reassuring Warmth in Encouraging */}
        {activeState === 'encouraging' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1.5 right-0 z-10 flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center rounded-full bg-rose-100 border border-rose-300 text-[10px] font-bold text-rose-600 shadow-2xs"
          >
            ✨
          </div>
        )}

        {/* Layered Effect: Guiding arrow in Guiding */}
        {activeState === 'guiding' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1 right-0 z-10 flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center rounded-full bg-emerald-100 border border-emerald-300 text-[10px] font-bold text-emerald-700 shadow-2xs"
          >
            👉
          </div>
        )}

        {/* Character Image with CSS Animation */}
        <img
          src={getImageSource()}
          alt="Kuruvi X, CampusX Founder Sparrow Mascot"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className={`object-contain pointer-events-none ${sizeMeta.img} ${getAnimationClass()}`}
        />
      </div>
    </div>
  );
};
