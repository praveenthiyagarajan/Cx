import { ArrowRight, Check } from 'lucide-react';
import React from 'react';
import { FOUR_AI_ROLES } from '../lib/roleDirectory';
import { CampusXLogo } from './CampusXLogo';

interface AuthGateViewProps {
  onGoogleSignIn: () => Promise<void>;
  isSigningIn: boolean;
  errorMessage: string | null;
  inviteMessage?: string | null;
}

export const AuthGateView: React.FC<AuthGateViewProps> = ({
  onGoogleSignIn,
  isSigningIn,
  errorMessage,
  inviteMessage,
}) => {
  return (
    <div className="min-h-screen bg-[#FAF8FF] text-[#16132B] flex flex-col">
      <header className="w-full border-b border-[#EAE4F7] bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <CampusXLogo />
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={isSigningIn}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#6D28D9] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#5B21B6] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <span>{isSigningIn ? 'Signing in...' : 'Sign in with Google'}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Left: Sign-in Hero */}
          <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6D28D9]">
                Conversational Venture Operating System
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-[#16132B] sm:text-[34px] leading-[1.15]">
                One conversation for every role in the Venture Centre.
              </h1>
              <p className="text-sm leading-relaxed text-[#524C6B]">
                Sign in with your Google account. CampusX VentureOS opens directly to your
                authorised workspace and data scope.
              </p>
            </div>

            <div className="rounded-3xl border border-[#EAE4F7] bg-white p-6 space-y-4">
              {inviteMessage && (
                <div className="rounded-2xl border border-purple-200 bg-purple-50/80 px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-[#5B21B6]">
                  {inviteMessage}
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-relaxed text-rose-800"
                >
                  {errorMessage}
                </div>
              )}

              <button
                type="button"
                onClick={onGoogleSignIn}
                disabled={isSigningIn}
                className="flex w-full min-h-[48px] items-center justify-center gap-2.5 rounded-2xl bg-[#6D28D9] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#5B21B6] disabled:opacity-60"
              >
                <span>{isSigningIn ? 'Connecting Google Account...' : 'Continue with Google'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <p className="text-xs leading-relaxed text-[#6B6687]">
                Students and founders sign in automatically as{' '}
                <strong className="font-semibold text-[#16132B]">Student / Founder</strong>.
                Facilitator, Coordinator, and GIEC CEO workspaces unlock automatically for
                authorised accounts.
              </p>
            </div>
          </div>

          {/* Right: Four Clearly Defined AI Roles */}
          <div className="lg:col-span-8">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-[#16132B]">
                CampusX VentureOS — Four AI Roles
              </h2>
              <span className="font-mono text-xs text-[#6B6687]">4 Role Scopes</span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {FOUR_AI_ROLES.map((role, index) => (
                <article
                  key={role.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#EAE4F7] bg-white p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#6D28D9]">
                        0{index + 1} · {role.actionVerb}
                      </span>
                    </div>

                    <h3 className="mt-1.5 text-base font-bold text-[#16132B]">{role.title}</h3>

                    <p className="mt-2 rounded-xl bg-[#FAF8FF] px-3 py-2 text-xs font-medium italic text-[#4C1D95] border border-[#EFEAFF]">
                      “{role.promptQuestion}”
                    </p>

                    <ul className="mt-3 space-y-1.5">
                      {role.capabilities.map((cap) => (
                        <li
                          key={cap}
                          className="flex items-start gap-2 text-xs leading-relaxed text-[#45405C]"
                        >
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6D28D9]" />
                          <span>{cap}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-4 border-t border-[#F3EEFF] pt-3">
                    <p className="text-[11px] leading-relaxed text-[#6B6687]">
                      <span className="font-semibold text-[#16132B]">Data scope:</span>{' '}
                      {role.dataScope}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
