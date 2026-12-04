import { ArrowRight, Check, Rocket } from 'lucide-react';
import React, { useState } from 'react';
import { VENTURE_STAGES } from '../data/ventureStagesAndQuests';
import { BLUEPRINT_LIMITS } from '../lib/validation';
import type { OnboardingInput } from '../services/ventureRepository';
import type { VentureStageIndex } from '../types/ventureos';
import { CampusXLogo } from './CampusXLogo';

interface OnboardingWizardProps {
  defaultName: string;
  onComplete: (input: OnboardingInput) => Promise<void>;
  isSubmitting: boolean;
  errorMessage: string | null;
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  defaultName,
  onComplete,
  isSubmitting,
  errorMessage,
}) => {
  const [founderName, setFounderName] = useState(defaultName);
  const [ventureName, setVentureName] = useState('');
  const [ventureTagline, setVentureTagline] = useState('');
  const [industry, setIndustry] = useState('Technology');
  const [stageIndex, setStageIndex] = useState<VentureStageIndex>(1);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!founderName.trim()) {
      setLocalError('Please enter your name.');
      return;
    }
    if (!ventureName.trim() || !ventureTagline.trim()) {
      setLocalError('Please enter both your startup name and a short one-line summary.');
      return;
    }
    setLocalError(null);
    await onComplete({
      founderName: founderName.trim(),
      headline: `Founder · ${ventureName.trim()}`,
      ventureName: ventureName.trim(),
      ventureTagline: ventureTagline.trim(),
      industry: industry.trim() || 'Technology',
      problemStatement: '',
      stageIndex,
    });
  };

  const displayError = localError || errorMessage;

  return (
    <div className="min-h-screen bg-[#FAF8FF] px-4 py-8 sm:px-6 flex items-center justify-center">
      <div className="w-full max-w-lg rounded-3xl border border-[#EAE4F7] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <CampusXLogo compact />
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#4C1D95]">
            <Rocket className="h-4 w-4" />
          </span>
        </div>

        <div className="mt-5">
          <h1 className="text-2xl font-bold tracking-tight text-[#16132B]">
            Quick-start your startup
          </h1>
          <p className="mt-1 text-sm text-[#6B6687]">
            Tell CampusX VentureOS who you are and what you are building, then start chatting right
            away.
          </p>
        </div>

        {displayError && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
          >
            {displayError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="founder-name" className="block text-xs font-semibold text-[#16132B]">
                Your name
              </label>
              <input
                id="founder-name"
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                value={founderName}
                onChange={(e) => setFounderName(e.target.value)}
                placeholder="e.g. Aarav Menon"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] px-3.5 py-2.5 text-sm text-[#16132B] outline-none focus:border-[#6D28D9] focus:bg-white"
              />
            </div>

            <div>
              <label htmlFor="venture-name" className="block text-xs font-semibold text-[#16132B]">
                Startup name
              </label>
              <input
                id="venture-name"
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                value={ventureName}
                onChange={(e) => setVentureName(e.target.value)}
                placeholder="e.g. GridPulse Energy"
                className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] px-3.5 py-2.5 text-sm text-[#16132B] outline-none focus:border-[#6D28D9] focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="venture-tagline" className="block text-xs font-semibold text-[#16132B]">
              One-line summary
            </label>
            <input
              id="venture-tagline"
              type="text"
              required
              maxLength={BLUEPRINT_LIMITS.TAGLINE_MAX}
              value={ventureTagline}
              onChange={(e) => setVentureTagline(e.target.value)}
              placeholder="e.g. Cold-chain sensors for rural clinics"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] px-3.5 py-2.5 text-sm text-[#16132B] outline-none focus:border-[#6D28D9] focus:bg-white"
            />
          </div>

          <div>
            <label htmlFor="venture-industry" className="block text-xs font-semibold text-[#16132B]">
              Sector <span className="font-normal text-[#8B84A8]">(optional)</span>
            </label>
            <input
              id="venture-industry"
              type="text"
              maxLength={BLUEPRINT_LIMITS.INDUSTRY_MAX}
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="e.g. HealthTech, Climate, SaaS"
              className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] px-3.5 py-2.5 text-sm text-[#16132B] outline-none focus:border-[#6D28D9] focus:bg-white"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#16132B]">Starting stage</span>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {VENTURE_STAGES.slice(0, 4).map((stage) => {
                const selected = stage.index === stageIndex;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setStageIndex(stage.index)}
                    className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3.5 py-2 text-left text-xs transition-colors ${
                      selected
                        ? 'border-[#6D28D9] bg-[#EDE9FE] font-semibold text-[#4C1D95]'
                        : 'border-[#EAE4F7] bg-[#FAF8FF] text-[#2D2847] hover:bg-[#F5F2FF]'
                    }`}
                  >
                    <span className="truncate">
                      {stage.index}. {stage.name}
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#6D28D9] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#5B21B6] disabled:opacity-60"
          >
            <span>{isSubmitting ? 'Setting up workspace...' : 'Start Chatting'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
