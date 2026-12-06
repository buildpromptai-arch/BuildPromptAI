import { useState } from 'react';

interface BrandMarkProps {
  appName?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function BrandMark({ appName = 'BuildPromptAI', size = 'md' }: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const dim =
    size === 'sm' ? 'h-7 w-7 rounded-lg' : size === 'lg' ? 'h-11 w-11 rounded-xl' : 'h-8 w-8 rounded-lg';

  const textClass =
    size === 'sm'
      ? 'text-base font-bold tracking-tight'
      : size === 'lg'
        ? 'text-2xl font-bold tracking-tight'
        : 'text-lg font-bold tracking-tight';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      {!imgFailed ? (
        <img
          src="/assets/aistudio/app_icon_mark_1796524625999_6938ae84.jpg"
          alt={`${appName} icon`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${dim} object-cover border border-slate-200 dark:border-slate-700/80 shrink-0`}
        />
      ) : (
        <span
          className={`${dim} flex items-center justify-center bg-gradient-to-br from-blue-600 to-violet-600 text-white font-mono text-xs font-bold shrink-0`}
        >
          &gt;_
        </span>
      )}
      <span className={`${textClass} font-display text-slate-900 dark:text-white`}>{appName}</span>
    </span>
  );
}
