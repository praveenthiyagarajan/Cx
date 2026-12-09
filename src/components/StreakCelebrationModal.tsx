import {
  Check,
  Copy,
  Flame,
  Instagram,
  Linkedin,
  Share2,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { APP_CANONICAL_URL, APP_DOMAIN } from '../lib/appConfig';
import type { Founder, Venture } from '../types/ventureos';

interface StreakCelebrationModalProps {
  open: boolean;
  onClose: () => void;
  founder: Founder | null;
  venture: Venture | null;
  streakDays: number;
}

export const StreakCelebrationModal: React.FC<StreakCelebrationModalProps> = ({
  open,
  onClose,
  founder,
  venture,
  streakDays,
}) => {
  const [copiedType, setCopiedType] = useState<'linkedin' | 'instagram' | null>(null);

  if (!open) return null;

  const founderName = founder?.name || 'Founder';
  const startupName = venture?.name || 'Our Startup';
  const sector = venture?.industry || 'Tech Innovation';

  // Formatted LinkedIn post copy
  const linkedinPostText = `🔥 Milestone Unlocked: We've officially maintained a ${streakDays}-Day Builder Streak building ${startupName} at CampusX!

Every day for the last ${streakDays} days, our team has been executing customer discovery interviews, shipping prototype updates, and refining our product roadmap at the GIEC Venture Centre incubator.

Key progress along the way:
✅ ${venture?.customerDiscoveryCount || 10}+ customer discovery interviews
✅ Prototype readiness advanced to ${venture?.productProgressPct || 45}%
✅ Weekly evidence & milestones submitted and verified

Building a company is about daily discipline. Grateful to our mentors, the CampusX cohort, and everyone supporting our journey on ${APP_DOMAIN}.

#StartupIndia #CampusX #Entrepreneurship #FounderStreak #${startupName.replace(/[^a-zA-Z0-9]/g, '')} #BuildingInPublic`;

  // Formatted Instagram Story caption/text
  const instagramStoryText = `🔥 DAY ${streakDays} STREAK UNLOCKED!
🚀 Building ${startupName} (${sector})
📍 GIEC Venture Centre · ${APP_DOMAIN}
⚡ Daily check-ins, interviews & product shipping!

Proud of the hustle! #CampusX #${startupName.replace(/[^a-zA-Z0-9]/g, '')}`;

  const handleCopy = (type: 'linkedin' | 'instagram', text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2500);
  };

  const linkedInShareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(APP_CANONICAL_URL)}`;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B0914]/80 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto">
      <div className="relative w-full max-w-xl rounded-2xl sm:rounded-3xl border border-[#DDD6FE] bg-white p-5 sm:p-7 shadow-2xl space-y-6 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500 text-white shadow-md shadow-amber-500/20">
              <Flame className="h-6 w-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 uppercase tracking-wider">
                  Achievement Unlocked
                </span>
                <span className="text-xs text-[#6B6687]">{streakDays}-Day Milestone</span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-[#16132B]">
                {streakDays}-Day Builder Streak!
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[#6B6687] hover:bg-[#F5F2FF] hover:text-[#16132B]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Visual Story Graphic Card (Instagram 9:16 Preview Card) */}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#4C1D95] via-[#5B21B6] to-[#7C3AED] p-5 text-white shadow-lg space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-[#DDD6FE]">
              CampusX · GIEC Venture Centre
            </span>
            <div className="flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[10.5px] font-bold backdrop-blur-xs">
              <Sparkles className="h-3 w-3 text-amber-300" />
              <span>Verified Streak</span>
            </div>
          </div>

          <div className="py-2 text-center space-y-1">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-sm">
              <Flame className="h-7 w-7 text-amber-300" />
            </div>
            <p className="font-mono text-3xl sm:text-4xl font-black tracking-tight text-white">
              {streakDays} DAYS
            </p>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#C4B5FD]">
              Consistent Builder Streak
            </p>
          </div>

          <div className="rounded-xl bg-white/10 p-3 backdrop-blur-xs border border-white/15 flex items-center justify-between text-xs">
            <div>
              <p className="font-bold text-white">{startupName}</p>
              <p className="text-[11px] text-[#DDD6FE]">Lead: {founderName}</p>
            </div>
            <div className="text-right">
              <p className="font-mono font-bold text-amber-300">{venture?.customerDiscoveryCount || 10} Interviews</p>
              <p className="text-[11px] text-[#DDD6FE]">{venture?.productProgressPct || 45}% Prototype</p>
            </div>
          </div>
        </div>

        {/* Share Actions Grid */}
        <div className="space-y-4 pt-1">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
            Share Your Accomplishment
          </h3>

          {/* LinkedIn Share Box */}
          <div className="rounded-2xl border border-[#EAE4F7] bg-[#FAF8FF] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Linkedin className="h-4 w-4 text-[#0077B5]" />
                <span className="text-xs font-bold text-[#16132B]">LinkedIn Post Copy</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy('linkedin', linkedinPostText)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
                >
                  {copiedType === 'linkedin' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedType === 'linkedin' ? 'Copied!' : 'Copy Post'}</span>
                </button>
                <a
                  href={linkedInShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => handleCopy('linkedin', linkedinPostText)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0077B5] px-2.5 py-1 text-xs font-bold text-white hover:bg-[#005E93]"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Post on LinkedIn</span>
                </a>
              </div>
            </div>
            <p className="text-[11px] text-[#524C6B] line-clamp-3 font-sans bg-white rounded-xl p-2.5 border border-[#EAE4F7]">
              {linkedinPostText}
            </p>
          </div>

          {/* Instagram Story Copy */}
          <div className="rounded-2xl border border-[#EAE4F7] bg-[#FAF8FF] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Instagram className="h-4 w-4 text-[#E1306C]" />
                <span className="text-xs font-bold text-[#16132B]">Instagram Story Copy</span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('instagram', instagramStoryText)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
              >
                {copiedType === 'instagram' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedType === 'instagram' ? 'Copied!' : 'Copy Caption'}</span>
              </button>
            </div>
            <p className="text-[11px] text-[#524C6B] font-mono bg-white rounded-xl p-2.5 border border-[#EAE4F7] whitespace-pre-line">
              {instagramStoryText}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-2 border-t border-[#F1ECFA]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#6D28D9] px-4 py-2 text-xs font-bold text-white hover:bg-[#5B21B6] transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
