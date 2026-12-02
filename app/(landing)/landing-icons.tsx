import type { ReactNode, SVGProps } from "react";

/**
 * Stroke icons for the landing (ported from the design's app-data.jsx).
 * Only the icons the landing uses are included. Each is a thin wrapper over
 * <Icon>, drawing with `currentColor` so it inherits the surrounding text color.
 */

type IconProps = {
  size?: number;
  fill?: string;
  sw?: number;
} & Omit<SVGProps<SVGSVGElement>, "fill" | "d">;

export function Icon({
  d,
  size = 22,
  fill = "none",
  sw = 1.9,
  ...rest
}: IconProps & { d: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {d}
    </svg>
  );
}

export const IconArrow = (p: IconProps) => (
  <Icon {...p} d={<path d="M5 12h14M13 6l6 6-6 6" />} />
);

export const IconHeart = (p: IconProps) => (
  <Icon
    {...p}
    d={
      <path d="M12 20s-7-4.3-9.2-8.4C1.2 8.3 2.8 5 6 5c2 0 3.2 1.2 4 2.4C10.8 6.2 12 5 14 5c3.2 0 4.8 3.3 3.2 6.6C19 15.7 12 20 12 20Z" />
    }
  />
);

export const IconBaby = (p: IconProps) => (
  <Icon
    {...p}
    d={
      <>
        <circle cx="12" cy="7" r="3.2" />
        <path d="M9 10c-1.5 1.5-2 3.5-1.5 5.5M15 10c1.5 1.5 2 3.5 1.5 5.5" />
        <path d="M7.5 15.5c1 2 2.7 3 4.5 3s3.5-1 4.5-3" />
        <circle cx="10.6" cy="6.6" r="0.4" fill="currentColor" />
        <circle cx="13.4" cy="6.6" r="0.4" fill="currentColor" />
      </>
    }
  />
);

export const IconLeaf = (p: IconProps) => (
  <Icon
    {...p}
    d={
      <>
        <path d="M5 19c0-8 5.5-13 14-13 0 8.5-5 14-14 13Z" />
        <path d="M5 19c4-5 7-7 11-9" />
      </>
    }
  />
);

export const IconCup = (p: IconProps) => (
  <Icon
    {...p}
    d={
      <>
        <path d="M4 8h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Z" />
        <path d="M17 9h2.5a2.5 2.5 0 0 1 0 5H17" />
        <path d="M7 3.5c0 1-1 1.5-1 2.5M11 3.5c0 1-1 1.5-1 2.5" />
      </>
    }
  />
);

export const IconBell = (p: IconProps) => (
  <Icon
    {...p}
    d={
      <>
        <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6Z" />
        <path d="M10 19a2 2 0 0 0 4 0" />
      </>
    }
  />
);

export const IconScissors = (p: IconProps) => (
  <Icon
    {...p}
    d={
      <>
        <circle cx="6" cy="6" r="2.6" />
        <circle cx="6" cy="18" r="2.6" />
        <path d="M8 8l12 9M8 16 20 7" />
      </>
    }
  />
);

export const IconHand = (p: IconProps) => (
  <Icon
    {...p}
    d={
      <>
        <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11" />
        <path d="M12 11V4.5a1.5 1.5 0 0 1 3 0V11" />
        <path d="M15 11V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1.2a5 5 0 0 1-3.7-1.7L5 16.5a1.6 1.6 0 0 1 2.3-2.2L9 16V6.5a1.5 1.5 0 0 1 3 0" />
      </>
    }
  />
);

export const IconSparkle = (p: IconProps) => (
  <Icon
    {...p}
    d={
      <>
        <path d="M12 3v4M12 17v4M3 12h4M17 12h4" />
        <path
          d="M12 8.5 13.2 11 16 12l-2.8 1L12 15.5 10.8 13 8 12l2.8-1L12 8.5Z"
          fill="currentColor"
          stroke="none"
        />
      </>
    }
  />
);

export const IconX = (p: IconProps) => (
  <Icon {...p} d={<path d="M6 6l12 12M18 6 6 18" />} />
);

export const IconMenu = (p: IconProps) => (
  <Icon {...p} d={<path d="M4 7h16M4 12h16M4 17h16" />} />
);
