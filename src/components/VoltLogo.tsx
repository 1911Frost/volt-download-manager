import React from "react";
import { ThemePalette } from "../themes";

interface VoltLogoProps {
  theme: ThemePalette;
  size?: number;
  className?: string;
}

export const VoltLogo: React.FC<VoltLogoProps> = ({ theme, size = 22, className = "" }) => {
  const radius = Math.round(size * 0.24);
  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: theme.accent,
        color: theme.accentFg ?? "#ffffff",
      }}
      className={`inline-flex items-center justify-center shrink-0 transition-colors duration-200 ${className}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="36 36 440 440"
        width={size}
        height={size}
        className="block"
      >
        <rect x="181" y="114" width="26" height="42" rx="7" fill="currentColor" />
        <rect x="243" y="114" width="26" height="82" rx="7" fill="currentColor" />
        <rect x="305" y="114" width="26" height="102" rx="7" fill="currentColor" />
        <path
          d="M 194 184 L 194 286 L 140 286 L 256 396 L 372 286 L 318 286 L 318 244"
          fill="none"
          stroke="currentColor"
          strokeWidth="26"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M 256 224 L 256 392"
          fill="none"
          stroke="currentColor"
          strokeWidth="26"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
};
