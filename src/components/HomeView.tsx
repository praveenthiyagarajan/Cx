import {
  FlaskConical,
  Lightbulb,
  MoreHorizontal,
  Rocket,
  ShoppingCart,
  Users,
  Wrench,
} from 'lucide-react';
import React, { useCallback, useState } from 'react';
import type { AuthMode, WorkspaceState } from '../types/ventureos';
import { ChatComposer, type ComposerSubmitPayload } from './ChatComposer';

interface HomeViewProps {
  workspace: WorkspaceState;
  mode: AuthMode;
  getIdToken: () => Promise<string | null>;
  isSubmitting: boolean;
  onSubmitUpdate: (payload: ComposerSubmitPayload) => Promise<void>;
  onSelectVenture?: (ventureId: string) => Promise<void>;
}

const PRIMARY_SHORTCUTS = [
  {
    id: 'learned',
    label: 'Learned',
    icon: Lightbulb,
    prompt: 'Today I learned from a user conversation that ',
  },
  {
    id: 'built',
    label: 'Built',
    icon: Wrench,
    prompt: 'Today I built and assembled ',
  },
  {
    id: 'tested',
    label: 'Tested',
    icon: FlaskConical,
    prompt: 'Today I tested our prototype and observed ',
  },
  {
    id: 'purchased',
    label: 'Purchased',
    icon: ShoppingCart,
    prompt: 'Today I bought ',
  },
  {
    id: 'validated',
    label: 'Validated',
    icon: Users,
    prompt: 'Today I validated with target customers that ',
  },
];

const MORE_SHORTCUTS = [
  {
    id: 'discovered',
    label: 'Discovered',
    prompt: 'Today I discovered a key user pain point: ',
  },
  {
    id: 'mentorship',
    label: 'Mentor feedback',
    prompt: 'In our mentor session today, we decided to ',
  },
  {
    id: 'blocker',
    label: 'Blocker',
    prompt: 'Today I ran into a blocker while working on ',
  },
];

export const HomeView: React.FC<HomeViewProps> = ({
  workspace,
  mode,
  getIdToken,
  isSubmitting,
  onSubmitUpdate,
  onSelectVenture,
}) => {
  const [prefill, setPrefill] = useState('');
  const [showMore, setShowMore] = useState(false);

  const consumePrefill = useCallback(() => {
    setPrefill('');
  }, []);

  if (!workspace.founder || !workspace.activeVenture) return null;

  return (
    <div className="relative flex min-h-[calc(100dvh-124px)] flex-col justify-between overflow-hidden rounded-[28px] bg-white lg:min-h-[calc(100dvh-64px)] lg:border lg:border-[#EAE4F7] lg:shadow-[0_10px_40px_rgba(91,33,182,0.05)]">
      {/* Flowing soft lavender wave backdrop matching reference Screen 1 */}
      <svg
        viewBox="0 0 800 420"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="founder-space-wave" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#EFE8FF" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#FAF8FF" stopOpacity="1" />
          </linearGradient>
        </defs>
        <path
          d="M0,115 C190,20 340,175 545,82 C675,24 755,62 800,42 L800,420 L0,420 Z"
          fill="url(#founder-space-wave)"
        />
      </svg>

      {/* Main Centered Hero Content */}
      <div className="relative z-10 mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-between px-5 pb-28 pt-7 text-center sm:px-8 sm:pt-12 lg:pb-6">
        <div className="flex flex-col items-center">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F3EEFF] px-3.5 py-1.5 text-xs font-semibold text-[#5B21B6]">
            <Rocket className="h-3.5 w-3.5" />
            <span>Founder Space · {workspace.activeVenture.name}</span>
          </div>

          {workspace.ventures.length > 1 && onSelectVenture && (
            <div className="mt-2.5">
              <select
                aria-label="Select active startup"
                value={workspace.activeVenture.id}
                onChange={(e) => void onSelectVenture(e.target.value)}
                className="min-h-[34px] rounded-full border border-[#E4DCFC] bg-white/95 px-3.5 py-1 text-xs font-medium text-[#4C1D95] shadow-sm"
              >
                {workspace.ventures.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.stageName})
                  </option>
                ))}
              </select>
            </div>
          )}

          <h1 className="mt-7 max-w-[330px] text-[30px] font-extrabold leading-[1.13] tracking-tight text-[#16132B] sm:max-w-md sm:text-[38px]">
            What have you done for your mission today?
          </h1>

          <p className="mt-4 max-w-[320px] text-[15px] leading-relaxed text-[#5D5975] sm:max-w-md">
            Share what you learned, built, tested, purchased or discovered. Your AI companion will
            take it from there.
          </p>
        </div>

        {/* Floating Activity Shortcuts */}
        <div className="mt-10 w-full">
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {PRIMARY_SHORTCUTS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPrefill(item.prompt)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#E6E0F5] bg-white/95 px-4 py-2 text-[13px] font-semibold text-[#1E1A36] shadow-[0_2px_12px_rgba(91,33,182,0.06)] transition-all hover:border-[#C4B5FD] hover:bg-[#F9F7FF] active:scale-[0.98]"
                >
                  <Icon className="h-3.5 w-3.5 text-[#6D28D9]" strokeWidth={2} />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              aria-label="More activity shortcuts"
              aria-expanded={showMore}
              className={`inline-flex min-h-[40px] min-w-[46px] items-center justify-center rounded-full border px-3.5 py-2 text-xs font-semibold shadow-[0_2px_12px_rgba(91,33,182,0.06)] transition-all ${
                showMore
                  ? 'border-[#6D28D9] bg-[#EDE9FE] text-[#4C1D95]'
                  : 'border-[#E6E0F5] bg-white/95 text-[#4C1D95] hover:border-[#C4B5FD]'
              }`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>

          {showMore && (
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
              {MORE_SHORTCUTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPrefill(item.prompt)}
                  className="inline-flex min-h-[34px] items-center rounded-full border border-[#E6E0F5] bg-white/95 px-3.5 py-1.5 text-xs font-medium text-[#4C1D95] shadow-sm hover:bg-[#EDE9FE]"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Persistent Pill Chat Composer */}
      <div className="relative z-20 lg:px-6 lg:pb-4">
        <ChatComposer
          placeholder="Tell me about your progress..."
          mode={mode}
          getIdToken={getIdToken}
          prefillText={prefill}
          onConsumePrefill={consumePrefill}
          isSubmitting={isSubmitting}
          onSubmitMessage={onSubmitUpdate}
          fixedBottom
        />
      </div>
    </div>
  );
};
