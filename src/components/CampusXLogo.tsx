import React from 'react';

interface CampusXMarkProps {
  className?: string;
}

export const CampusXMark: React.FC<CampusXMarkProps> = ({ className = 'h-8 w-8' }) => (
  <svg
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="cx-grad-a" x1="4" y1="6" x2="36" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#A78BFA" />
        <stop offset="55%" stopColor="#6D28D9" />
        <stop offset="100%" stopColor="#4C1D95" />
      </linearGradient>
      <linearGradient id="cx-grad-b" x1="36" y1="6" x2="4" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#7C3AED" />
        <stop offset="100%" stopColor="#C4B5FD" />
      </linearGradient>
    </defs>
    <path
      d="M7.5 8.5C8.5 7.2 10.6 7.2 12 8.6L20.5 17.5L29 8.6C30.4 7.2 32.5 7.2 33.5 8.5C34.4 9.7 34.2 11.5 32.9 12.8L24.2 21.4L32.8 30.1C34.1 31.4 34.3 33.2 33.4 34.4C32.4 35.7 30.3 35.7 28.9 34.3L20.5 25.4L12.1 34.3C10.7 35.7 8.6 35.7 7.6 34.4C6.7 33.2 6.9 31.4 8.2 30.1L16.8 21.4L8.1 12.8C6.8 11.5 6.6 9.7 7.5 8.5Z"
      fill="url(#cx-grad-a)"
    />
    <path
      d="M29 8.6C30.4 7.2 32.5 7.2 33.5 8.5C34.4 9.7 34.2 11.5 32.9 12.8L20.5 25.4L16.8 21.4L29 8.6Z"
      fill="url(#cx-grad-b)"
      opacity="0.85"
    />
  </svg>
);

export const CampusXLogo: React.FC<{ compact?: boolean; hideTextOnMobile?: boolean }> = ({
  compact = false,
  hideTextOnMobile = false,
}) => (
  <div className="inline-flex items-center gap-1.5 sm:gap-2 shrink-0">
    <CampusXMark className={compact ? 'h-6 w-6 sm:h-7 sm:w-7' : 'h-7 w-7 sm:h-8 sm:w-8'} />
    <div
      className={`leading-none font-display ${
        hideTextOnMobile ? 'hidden sm:flex flex-col' : 'flex flex-col'
      }`}
    >
      <span className="text-[13px] font-bold tracking-tight text-[#16132B]">CampusX</span>
      <span className="text-[11px] font-semibold tracking-tight text-[#6D28D9]">VentureOS</span>
    </div>
  </div>
);
