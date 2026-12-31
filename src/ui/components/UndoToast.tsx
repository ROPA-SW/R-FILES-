import { useEffect, useRef, useState } from 'react';
import { executeUndo } from '../../core/activity/log';
import type { ActivityEntry } from '../../core/tasks/types';
import { IconX, IconRotateCcw, IconCheck, IconAlertTriangle, IconInfo } from './Icons';

export type ToastVariant = 'success' | 'error' | 'info';

interface StatusToastPayload {
  message: string;
  variant: ToastVariant;
  durationMs: number;
}

let undoCallback: ((entry: ActivityEntry) => void) | null = null;
let statusCallback: ((payload: StatusToastPayload) => void) | null = null;

export function showUndoToast(entry: ActivityEntry) {
  if (undoCallback) undoCallback(entry);
}

export function showStatusToast(
  message: string,
  variant: ToastVariant = 'info',
  durationMs?: number,
) {
  const defaultDuration = variant === 'error' ? 5000 : 2800;
  if (statusCallback) {
    statusCallback({ message, variant, durationMs: durationMs ?? defaultDuration });
  }
}

export function UndoToast() {
  const [entry, setEntry] = useState<ActivityEntry | null>(null);
  const [status, setStatus] = useState<StatusToastPayload | null>(null);
  const [working, setWorking] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    undoCallback = (next) => {
      setStatus(null);
      setEntry(next);
    };
    statusCallback = (payload) => {
      setEntry(null);
      setStatus(payload);
    };
    return () => {
      undoCallback = null;
      statusCallback = null;
    };
  }, []);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!entry && !status) return;
    const ms = entry ? 8000 : status!.durationMs;
    timerRef.current = setTimeout(() => {
      setEntry(null);
      setStatus(null);
      timerRef.current = null;
    }, ms);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [entry, status]);

  if (!entry && !status) return null;

  const handleUndo = async () => {
    if (!entry || working) return;
    setWorking(true);
    try {
      const result = await executeUndo(entry);
      if (result.success) {
        const label = entry.label;
        setEntry(null);
        setStatus({ message: `Undone: ${label}`, variant: 'success', durationMs: 2800 });
        window.dispatchEvent(new CustomEvent('rfiles:refresh'));
      } else {
        setEntry(null);
        setStatus({ message: `Could not undo: ${result.message}`, variant: 'error', durationMs: 5000 });
      }
    } catch (err) {
      setEntry(null);
      setStatus({
        message: err instanceof Error ? err.message : 'Undo failed',
        variant: 'error',
        durationMs: 5000,
      });
    } finally {
      setWorking(false);
    }
  };

  const variantClass = status ? `toast-${status.variant}` : '';
  const ariaRole = status?.variant === 'error' ? 'alert' : 'status';
  const ariaLive = status?.variant === 'error' ? 'assertive' : 'polite';

  return (
    <div className={`undo-toast ${variantClass}`} role={ariaRole} aria-live={ariaLive}>
      {entry ? (
        <>
          <span className="undo-toast-label">{entry.label}</span>
          <button
            className="btn btn-sm btn-secondary"
            onClick={() => void handleUndo()}
            disabled={working}
          >
            <IconRotateCcw size={14} /> {working ? 'Undoing…' : 'Undo'}
          </button>
          <button className="icon-btn" onClick={() => setEntry(null)} aria-label="Dismiss notification">
            <IconX size={14} />
          </button>
        </>
      ) : (
        <>
          {status!.variant === 'error' ? (
            <IconAlertTriangle size={14} className="toast-icon-error" />
          ) : status!.variant === 'success' ? (
            <IconCheck size={14} className="toast-icon-success" />
          ) : (
            <IconInfo size={14} className="toast-icon-info" />
          )}
          <span className="undo-toast-label">{status!.message}</span>
          <button className="icon-btn" onClick={() => setStatus(null)} aria-label="Dismiss notification">
            <IconX size={14} />
          </button>
        </>
      )}
    </div>
  );
}
