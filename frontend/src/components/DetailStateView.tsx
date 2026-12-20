'use client';

import Link from 'next/link';

interface DetailErrorProps {
  message: string;
  onRetry: () => void;
  backHref?: string;
}

interface DetailNotFoundProps {
  label: string;
  backHref?: string;
}

export function DetailErrorView({ message, onRetry, backHref = '/dashboard' }: DetailErrorProps) {
  return (
    <div className="text-center py-20" role="alert">
      <div className="text-4xl mb-3" aria-hidden="true">&#9888;</div>
      <h2 className="text-lg font-heading font-bold text-text-primary mb-2">Something went wrong</h2>
      <p className="text-text-muted text-sm mb-6">{message}</p>
      <div className="flex gap-3 justify-center">
        <button
          onClick={onRetry}
          className="px-4 py-2 rounded-lg bg-accent-blue text-white text-sm font-medium hover:opacity-90 transition-opacity"
        >
          Try again
        </button>
        <Link
          href={backHref}
          className="px-4 py-2 rounded-lg border border-border text-text-muted text-sm font-medium hover:text-text-primary transition-colors"
        >
          &larr; Dashboard
        </Link>
      </div>
    </div>
  );
}

export function DetailNotFoundView({ label, backHref = '/dashboard' }: DetailNotFoundProps) {
  return (
    <div className="text-center py-20" role="status">
      <div className="text-4xl mb-3" aria-hidden="true">&#128269;</div>
      <h2 className="text-lg font-heading font-bold text-text-primary mb-2">{label} not found</h2>
      <p className="text-text-muted text-sm mb-6">
        This {label.toLowerCase()} may have been removed or the ID is incorrect.
      </p>
      <Link
        href={backHref}
        className="px-4 py-2 rounded-lg bg-accent-blue text-white text-sm font-medium hover:opacity-90 transition-opacity"
      >
        &larr; Back to Dashboard
      </Link>
    </div>
  );
}
