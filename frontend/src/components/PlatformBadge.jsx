import { platforms } from '../utils/platformEntries.js';

// Platforma to kolorowa kropka i nazwa, tak samo na każdym ekranie.
export default function PlatformBadge({ platform }) {
  return <span className="platform-badge">
    <span className={`platform-dot platform-${platform}`} aria-hidden="true" />
    {platforms.find(({ value }) => value === platform)?.label ?? platform}
  </span>;
}
