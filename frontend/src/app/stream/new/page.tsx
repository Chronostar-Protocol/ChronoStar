'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useWallet } from '@/lib/store';
import { TxToast } from '@/components/TxToast';
import { stellarAddressError } from '@/lib/stellarAddress';
import { StrKey } from '@stellar/stellar-sdk';
import { streamDurationError } from '@/lib/streamDuration';

export default function CreateStreamPage() {
  const { address, isConnected } = useWallet();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isMulti, setIsMulti] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [recipients, setRecipients] = useState([{ address: '', amount: '' }]);
  const [token, setToken] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [duration, setDuration] = useState('');
  const [durationTouched, setDurationTouched] = useState(false);
  const [label, setLabel] = useState('');
  const [txStatus, setTxStatus] = useState<null | 'pending' | 'success' | 'error'>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const submitting = useRef(false);

  useEffect(() => {
    if (!searchParams.get('duplicate')) return;
    setRecipient(searchParams.get('recipient') ?? '');
    setToken(searchParams.get('token') ?? '');
    setTotalAmount(searchParams.get('totalAmount') ?? '');
    // Duration is deliberately blank so a duplicated stream cannot inherit an expired end ledger.
  }, [searchParams]);

  const addRecipientRow = () => {
    setRecipients((rows) => [...rows, { address: '', amount: '' }]);
  };

  const updateRecipientRow = (index: number, field: 'address' | 'amount', val: string) => {
    setRecipients((rows) => rows.map((row, i) => i === index ? { ...row, [field]: val } : row));
    setRowErrors({});
  };

  const removeRecipientRow = (index: number) => {
    setRecipients((rows) => rows.length <= 1 ? rows : rows.filter((_, i) => i !== index));
    setRowErrors({});
  };

  const calculatedTotal = recipients.reduce((sum, row) =>
    /^\d+$/.test(row.amount) ? sum + BigInt(row.amount) : sum, 0n);

  const durationError = durationTouched ? streamDurationError(duration) : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!address || submitting.current || txStatus === 'success') return;

    setDurationTouched(true);
    if (streamDurationError(duration)) return;

    const rows = (isMulti ? recipients : [{ address: recipient, amount: totalAmount }])
      .map((row) => ({ recipient: row.address.trim().toUpperCase(), amount: row.amount.trim() }));
    const seen = new Set<string>();
    const errors: Record<number, string> = {};
    rows.forEach((row, index) => {
      if (!row.recipient || stellarAddressError(row.recipient) || !StrKey.isValidEd25519PublicKey(row.recipient)) {
        errors[index] = 'Enter a valid G-address.';
      } else if (seen.has(row.recipient)) {
        errors[index] = 'This recipient is already listed.';
      } else if (!/^\d+$/.test(row.amount) || BigInt(row.amount) <= 0n) {
        errors[index] = 'Enter a positive whole amount.';
      }
      seen.add(row.recipient);
    });
    setRowErrors(isMulti ? errors : {});
    if (Object.keys(errors).length > 0 || (isMulti && rows.length < 2)) {
      setTxStatus('error');
      setErrorMessage(isMulti ? 'Add at least two valid, unique recipients.' : errors[0]);
      return;
    }

    submitting.current = true;
    setTxStatus('pending');
    setTxHash(null);
    setErrorMessage(undefined);

    try {
      const { createStreamTx, createSplitStreamTx } = await import('@/lib/contracts');
      const common = { token: token.trim(), durationLedgers: duration, label: label || (isMulti ? 'Multi-Stream' : 'Stream') };
      const { hash } = isMulti
        ? await createSplitStreamTx(address, { ...common, recipients: rows })
        : await createStreamTx(address, { ...common, recipient: rows[0].recipient, totalAmount: rows[0].amount });
      if (!hash) throw new Error('Transaction submission did not return a hash');
      setTxHash(hash);
      setTxStatus('success');
      setTimeout(() => router.push('/dashboard?tab=streams'), 1500);
    } catch (error: unknown) {
      setTxStatus('error');
      setErrorMessage(error instanceof Error ? error.message : 'Transaction failed');
    } finally {
      submitting.current = false;
    }
  };

  if (!isConnected) {
    return <p className="text-text-muted text-center py-20">Connect your wallet to create a stream.</p>;
  }

  return (
    <div className="max-w-lg mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-heading font-bold text-text-primary">Create Stream</h1>
        <button
          type="button"
          onClick={() => { setRowErrors({}); setIsMulti(!isMulti); }}
          className="text-xs px-3 py-1.5 rounded border border-border hover:bg-bg-card transition-colors text-text-muted"
        >
          {isMulti ? "Single Recipient Mode" : "Multi-Recipient Mode"}
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {!isMulti ? (
          <Field label="Recipient Address" value={recipient} onChange={setRecipient} placeholder="G..." />
        ) : (
          <div className="space-y-3 p-3 rounded-lg border border-border bg-bg-card">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-text-primary">Recipients</span>
              <button
                type="button"
                onClick={addRecipientRow}
                className="text-xs text-accent-blue hover:underline"
              >
                + Add Recipient
              </button>
            </div>
            {recipients.map((r, idx) => (
              <div key={idx}>
                <div className="flex gap-2 items-center">
                <input
                  type="text"
                  placeholder="Recipient (G...)"
                  aria-label={`Recipient ${idx + 1} address`}
                  aria-invalid={Boolean(rowErrors[idx])}
                  aria-describedby={rowErrors[idx] ? `recipient-error-${idx}` : undefined}
                  value={r.address}
                  onChange={(e) => updateRecipientRow(idx, 'address', e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs rounded border border-border bg-bg-primary text-text-primary focus:outline-none"
                  required
                />
                <input
                  type="number"
                  placeholder="Amount"
                  aria-label={`Recipient ${idx + 1} amount`}
                  aria-invalid={Boolean(rowErrors[idx])}
                  aria-describedby={rowErrors[idx] ? `recipient-error-${idx}` : undefined}
                  value={r.amount}
                  onChange={(e) => updateRecipientRow(idx, 'amount', e.target.value)}
                  className="w-28 px-3 py-1.5 text-xs rounded border border-border bg-bg-primary text-text-primary focus:outline-none"
                  required
                />
                {recipients.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeRecipientRow(idx)}
                    className="text-accent-red text-xs px-1"
                  >
                    &times;
                  </button>
                )}
                </div>
                {rowErrors[idx] && (
                  <p id={`recipient-error-${idx}`} className="mt-1 text-xs text-accent-red">{rowErrors[idx]}</p>
                )}
              </div>
            ))}
          </div>
        )}

        <Field label="Token Address" value={token} onChange={setToken} placeholder="C..." />
        {isMulti ? (
          <p className="text-sm text-text-muted">Total Amount (Calculated): {calculatedTotal.toString()}</p>
        ) : (
          <Field label="Total Amount" type="number" value={totalAmount} onChange={setTotalAmount} placeholder="1000000" />
        )}
        <div>
          <Field label="Duration (ledgers)" type="number" value={duration} onChange={setDuration} onBlur={() => setDurationTouched(true)} placeholder="e.g. 1440 (~2 hrs)" />
          {durationError && (
            <p role="alert" className="mt-1 text-xs text-accent-red">{durationError}</p>
          )}
        </div>
        <Field label="Label" value={label} onChange={setLabel} placeholder="Salary stream" maxLength={64} showCounter />
        {errorMessage && (
          <p role="alert" className="text-sm text-accent-red">{errorMessage}</p>
        )}
        <button
          type="submit"
          disabled={txStatus === 'pending' || txStatus === 'success'}
          className="w-full py-3 rounded-lg bg-accent-green text-white font-medium hover:opacity-90 disabled:opacity-50 transition-opacity"
        >
          {txStatus === 'pending' ? 'Submitting...' : 'Create Stream'}
        </button>
      </form>
      <TxToast
        status={txStatus}
        hash={txHash}
        message={txStatus === 'success' ? 'Stream created!' : errorMessage}
        onClose={() => setTxStatus(null)}
      />
    </div>
  );
}

function Field({ label, type = 'text', value, onChange, onBlur, placeholder, maxLength, showCounter }: {
  label: string; type?: string; value: string; onChange: (v: string) => void; onBlur?: () => void; placeholder?: string; maxLength?: number; showCounter?: boolean;
}) {
  return (
    <div>
      <div className="flex justify-between mb-1">
        <label className="block text-sm text-text-muted">{label}</label>
        {showCounter && maxLength && (
          <span className="text-xs text-text-muted">{value.length}/{maxLength}</span>
        )}
      </div>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        maxLength={maxLength}
        className="w-full px-3 py-2 rounded-lg border border-border bg-bg-card text-text-primary placeholder:text-text-muted/50 focus:outline-none focus:border-accent-green transition-colors"
        required
      />
    </div>
  );
}
