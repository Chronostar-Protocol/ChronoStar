'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api, getApiErrorMessage } from '@/lib/api';
import { useWallet } from '@/lib/store';
import { TxToast } from '@/components/TxToast';
import { DetailPageSkeleton } from '@/components/Skeleton';
import { ShareModal } from '@/components/ShareModal';
import { DetailErrorView, DetailNotFoundView } from '@/components/DetailStateView';
import { scheduleDuplicateHref, type DCAEntry, type DCAExecution } from '@/types';
import { sumBaseUnits, totalExecutions } from '@/lib/utils';

const HISTORY_PAGE_SIZE = 10;

export default function DCADetailPage() {
  const { id } = useParams<{ id: string }>();
  const { address } = useWallet();
  const [dca, setDca] = useState<DCAEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [txStatus, setTxStatus] = useState<null | 'pending' | 'success' | 'error'>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState('');
  const [topUpOpen, setTopUpOpen] = useState(false);
  const [topUpError, setTopUpError] = useState<string | null>(null);
  const [history, setHistory] = useState<DCAExecution[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const activeRequest = useRef<AbortController | null>(null);

  const handleTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!address || !dca || !topUpAmount) return;
    setTopUpError(null);
    try {
      const topUpBig = BigInt(topUpAmount);
      const perSwapBig = BigInt(dca.amount_per_swap);
      if (topUpBig <= 0n) {
        setTopUpError('Top-up amount must be greater than zero');
        return;
      }
      if (topUpBig % perSwapBig !== 0n) {
        setTopUpError(`Top-up amount must be a multiple of ${dca.amount_per_swap}`);
        return;
      }
      setTxStatus('pending');
      const { topUpDcaTx } = await import('@/lib/contracts');
      await topUpDcaTx(address, dca.id, topUpAmount);
      setTxStatus('success');
      setTopUpOpen(false);
      setTopUpAmount('');
      fetchDCA();
    } catch (err: any) {
      setTxStatus('error');
      setTopUpError(err?.message || 'Top-up failed');
    }
  };

  const fetchDCA = useCallback(() => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    if (!address) {
      setLoading(false);
      setDca(null);
      return;
    }
    setLoading(true);
    setError(null);
    api.getDCA(address, { signal: controller.signal })
      .then(dcas => {
        if (controller.signal.aborted) return;
        const found = dcas.find(item => item.id === Number(id));
        if (found) setDca(found);
        else {
          setDca(null);
          setError('DCA policy not found. It may have been removed.');
        }
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
  }, [address, id]);

  useEffect(() => {
    fetchDCA();
    return () => activeRequest.current?.abort();
  }, [fetchDCA]);

  useEffect(() => {
    if (!address || !id) return;
    const controller = new AbortController();
    setHistoryError(null);

    api
      .getDCAHistory(address, Number(id), (historyPage - 1) * HISTORY_PAGE_SIZE + 1, HISTORY_PAGE_SIZE, { signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) setHistory(res.executions || []);
      })
      .catch(err => {
        if (!controller.signal.aborted) {
          setHistory([]);
          setHistoryError(getApiErrorMessage(err));
        }
      });

    return () => {
      controller.abort();
    };
  }, [address, id, historyPage]);

  if (loading) {
    return <DetailPageSkeleton />;
  }

  if (error) {
    return <DetailErrorView message={error} onRetry={fetchDCA} />;
  }

  if (!dca) {
    return <DetailNotFoundView label="DCA Policy" />;
  }

  const completed = dca.executions_completed;
  // BigInt division: Number(...) would round large stroop budgets first.
  const totalExecs = dca.total_budget && dca.amount_per_swap
    ? totalExecutions(dca.total_budget, dca.amount_per_swap).toString()
    : '0';

  return (
    <div className="max-w-lg mx-auto">
      <div className="flex items-center justify-between">
        <Link href="/dashboard" className="text-sm text-accent-blue hover:underline">&larr; Dashboard</Link>
        <div className="flex gap-2">
          <Link href={scheduleDuplicateHref(dca)} className="text-xs px-3 py-1 rounded border border-border hover:bg-bg-card transition-colors text-text-muted">
            Duplicate
          </Link>
          <button onClick={() => setShareOpen(true)} className="text-xs px-3 py-1 rounded border border-border hover:bg-bg-card transition-colors text-text-muted">
            Share QR
          </button>
        </div>
      </div>
      <h1 className="text-2xl font-heading font-bold text-text-primary mt-4 mb-6">DCA Policy #{dca.id}</h1>

      <div className="space-y-3 p-4 rounded-lg border border-border bg-bg-card">
        <DetailRow label="Label" value={dca.label} />
        <DetailRow label="Total Budget" value={dca.total_budget} />
        <DetailRow label="Remaining" value={dca.remaining_budget} />
        <DetailRow label="Per Swap" value={dca.amount_per_swap} />
        <DetailRow label="Executions" value={`${completed} / ${totalExecs}`} />
        <DetailRow label="Next Execution" value={String(dca.next_execution_ledger)} />
        <DetailRow label="Status" value={dca.status} />
      </div>

      {address && dca.owner === address && dca.status !== 'Cancelled' && (
        <div className="mt-4 p-4 rounded-lg border border-border bg-bg-card">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-text-primary">Owner Budget Top-Up</span>
            <button
              onClick={() => setTopUpOpen(!topUpOpen)}
              className="text-xs text-accent-blue hover:underline"
            >
              {topUpOpen ? 'Cancel' : 'Top Up'}
            </button>
          </div>
          {topUpOpen && (
            <form onSubmit={handleTopUp} className="space-y-3 mt-3">
              <div>
                <label className="block text-xs text-text-muted mb-1">
                  Top-Up Amount (must be multiple of {dca.amount_per_swap})
                </label>
                <input
                  type="number"
                  value={topUpAmount}
                  onChange={(e) => setTopUpAmount(e.target.value)}
                  placeholder={dca.amount_per_swap}
                  className="w-full px-3 py-2 text-sm rounded border border-border bg-bg-primary text-text-primary focus:outline-none"
                  required
                />
              </div>
              {topUpError && <p className="text-xs text-accent-red">{topUpError}</p>}
              <button
                type="submit"
                disabled={txStatus === 'pending'}
                className="w-full py-2 rounded bg-accent-blue text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 transition-opacity"
              >
                {txStatus === 'pending' ? 'Submitting...' : 'Confirm Top-Up'}
              </button>
            </form>
          )}
        </div>
      )}

      <ExecutionHistory
        executions={history}
        total={completed}
        page={historyPage}
        pageSize={HISTORY_PAGE_SIZE}
        error={historyError}
        onPageChange={setHistoryPage}
      />

      {dca.status === 'Active' && (
        <button
          onClick={() => setTxStatus('pending')}
          className="mt-6 w-full py-3 rounded-lg bg-accent-red text-white font-medium hover:opacity-90"
        >
          Cancel DCA
        </button>
      )}

      <ShareModal
        title={`DCA Policy #${dca.id}`}
        url={typeof window !== 'undefined' ? window.location.href : ''}
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
      />

      <TxToast status={txStatus} onClose={() => setTxStatus(null)} />
    </div>
  );
}

function ExecutionHistory({
  executions,
  total,
  page,
  pageSize,
  error,
  onPageChange,
}: {
  executions: DCAExecution[];
  total: number;
  page: number;
  pageSize: number;
  error: string | null;
  onPageChange: (page: number) => void;
}) {
  const pageCount = Math.ceil(total / pageSize);
  // Execution totals stay in base units (BigInt) end to end and are only
  // formatted as strings at render time, so large amounts never round.
  let totalIn: string | null = null;
  let totalOut: string | null = null;
  try {
    totalIn = sumBaseUnits(executions.map(r => r.amount_in)).toString();
    totalOut = sumBaseUnits(executions.map(r => r.amount_out)).toString();
  } catch {
    totalIn = null;
    totalOut = null;
  }

  return (
    <section className="mt-6">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-heading font-bold text-text-primary">Execution History</h2>
        {pageCount > 1 && (
          <span className="text-xs text-text-muted font-mono">
            Page {page} of {pageCount}
          </span>
        )}
      </div>

      {error && <p className="text-sm text-accent-red mb-3">{error}</p>}

      {!error && executions.length === 0 && (
        <p className="text-sm text-text-muted py-4 text-center border border-border rounded-lg bg-bg-card">
          No executions recorded yet.
        </p>
      )}

      {executions.length > 0 && (
        <div className="border border-border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-bg-elevated">
              <tr className="text-left text-text-muted">
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Ledger</th>
                <th className="px-3 py-2 font-medium text-right">In</th>
                <th className="px-3 py-2 font-medium text-right">Out</th>
                <th className="px-3 py-2 font-medium text-right">Remaining</th>
              </tr>
            </thead>
            <tbody>
              {executions.map(record => (
                <tr key={record.index} className="border-t border-border">
                  <td className="px-3 py-2 font-mono text-text-primary">{record.index}</td>
                  <td className="px-3 py-2 font-mono text-text-muted">{record.ledger}</td>
                  <td className="px-3 py-2 font-mono text-text-primary text-right">
                    {record.amount_in}
                  </td>
                  <td className="px-3 py-2 font-mono text-text-primary text-right">
                    {record.amount_out}
                  </td>
                  <td className="px-3 py-2 font-mono text-text-muted text-right">
                    {record.remaining_budget}
                  </td>
                </tr>
              ))}
              {totalIn !== null && totalOut !== null && (
                <tr className="border-t border-border font-semibold">
                  <td className="px-3 py-2 text-text-muted" colSpan={2}>Total (this page)</td>
                  <td className="px-3 py-2 font-mono text-text-primary text-right">{totalIn}</td>
                  <td className="px-3 py-2 font-mono text-text-primary text-right">{totalOut}</td>
                  <td className="px-3 py-2" />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <div className="flex justify-between items-center mt-3">
          <button
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            className="px-3 py-1.5 rounded-lg border border-border text-sm text-text-muted hover:text-text-primary transition-colors disabled:opacity-40 disabled:hover:text-text-muted"
          >
            &larr; Newer
          </button>
          <button
            onClick={() => onPageChange(page + 1)}
            disabled={page >= pageCount}
            className="px-3 py-1.5 rounded-lg border border-border text-sm text-text-muted hover:text-text-primary transition-colors disabled:opacity-40 disabled:hover:text-text-muted"
          >
            Older &rarr;
          </button>
        </div>
      )}
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex justify-between">
      <span className="text-sm text-text-muted">{label}</span>
      <span className="text-sm text-text-primary font-mono">{value}</span>
    </div>
  );
}
