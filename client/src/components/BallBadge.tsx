interface BallBadgeProps {
  label: string;
  isWicket?: boolean;
  runsBat?: number;
  size?: 'sm' | 'md' | 'lg';
}

export function BallBadge({ label, isWicket, runsBat, size = 'md' }: BallBadgeProps) {
  const dims =
    size === 'sm'
      ? 'w-7 h-7 text-xs'
      : size === 'lg'
        ? 'w-11 h-11 text-base'
        : 'w-9 h-9 text-sm';

  let style = 'bg-[#1E293B] text-slate-200 border-[#334155]';
  if (isWicket || label === 'W') {
    style = 'bg-[#FF3D57] text-white border-[#FF3D57] shadow-[0_0_14px_rgba(255,61,87,0.45)]';
  } else if (runsBat === 6 || label === '6') {
    style = 'bg-[#FFB300] text-[#1A1200] border-[#FFB300] shadow-[0_0_14px_rgba(255,179,0,0.45)]';
  } else if (runsBat === 4 || label === '4') {
    style = 'bg-[#00E676] text-[#052E16] border-[#00E676] shadow-[0_0_14px_rgba(0,230,118,0.45)]';
  } else if (label === '2' || label === '3') {
    style = 'bg-[#2563EB] text-white border-[#3B82F6]';
  } else if (label === 'Wd' || label === 'Nb') {
    style = 'bg-purple-500/25 text-purple-200 border-purple-400/50';
  }

  return (
    <span
      className={`${dims} ${style} inline-flex items-center justify-center rounded-full border font-bold tabular-nums shrink-0`}
      aria-label={isWicket || label === 'W' ? 'Wicket' : `${label} runs`}
    >
      {label}
    </span>
  );
}
