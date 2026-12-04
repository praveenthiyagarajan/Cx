import React, { useEffect } from 'react';
import { Award, Sparkles, X } from 'lucide-react';
import { KuruviMascot } from './KuruviMascot';

interface KuruviMilestoneCelebrationProps {
  open: boolean;
  onClose: () => void;
  milestoneTitle: string;
  ventureName?: string;
  xpAwarded?: number;
  stageName?: string;
}

export const KuruviMilestoneCelebration: React.FC<KuruviMilestoneCelebrationProps> = ({
  open,
  onClose,
  milestoneTitle,
  ventureName,
  xpAwarded = 50,
  stageName,
}) => {
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      // Auto-dismiss celebration after 4.5s if not closed manually
    }, 4500);
    return () => clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="milestone-celeb-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs animate-in fade-in duration-200"
    >
      <div className="relative flex w-full max-w-md flex-col items-center rounded-3xl border border-[#DDD6FE] bg-white p-6 sm:p-8 shadow-2xl text-center space-y-4">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close milestone celebration"
          className="absolute right-4 top-4 rounded-full p-1.5 text-[#6B6687] hover:bg-[#F5F2FF] hover:text-[#16132B] transition-colors"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Kuruvi Mascot in Celebrating state */}
        <div className="py-2">
          <KuruviMascot
            state="celebrating"
            size="xl"
            autoReturnToIdle={false}
          />
        </div>

        {/* Milestone Unlocked Header */}
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-bold text-amber-800">
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            <span>Milestone Unlocked! 🚀</span>
          </div>

          <h3 id="milestone-celeb-title" className="text-lg font-bold text-[#16132B] sm:text-xl leading-snug">
            {milestoneTitle}
          </h3>

          <p className="text-xs text-[#6B6687]">
            {ventureName ? `${ventureName} · ` : ''}
            {stageName ? `Stage Progress: ${stageName}` : 'Founder execution verified by CampusX'}
          </p>
        </div>

        {/* XP Badge */}
        {xpAwarded > 0 && (
          <div className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FAF8FF] border border-[#DDD6FE] px-4 py-2 text-xs font-semibold text-[#5B21B6]">
            <Award className="h-4 w-4 text-[#6D28D9]" />
            <span>+{xpAwarded} Venture XP Earned</span>
          </div>
        )}

        {/* Action Button */}
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-xl bg-[#6D28D9] py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#5B21B6] transition-colors"
        >
          Keep Building ⚡
        </button>
      </div>
    </div>
  );
};
