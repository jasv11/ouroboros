/** A ring that almost closes on itself: the loop, about to eat its tail. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M19.5 9.2A8 8 0 1 0 20 12"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="19.6" cy="8.6" r="2.1" fill="#f6821f" />
    </svg>
  );
}
