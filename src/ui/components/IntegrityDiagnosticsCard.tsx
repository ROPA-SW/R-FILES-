import { useState } from 'react';
import { runDatabaseDiagnostics, type IntegrityReport } from '../../core/fs/diagnostics';
import { IconShield, IconCheck, IconAlertTriangle, IconRefresh } from './Icons';

export function IntegrityDiagnosticsCard() {
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async () => {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await runDatabaseDiagnostics();
      setReport(res);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('rfiles-lastIntegrityCheck', String(res.checkedAt));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostics failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="settings-section">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconShield size={18} /> Database Integrity
        </h3>
        <button className="btn btn-secondary btn-sm" onClick={() => void handleRun()} disabled={running}>
          <IconRefresh size={14} /> {running ? 'Checking…' : 'Run Check'}
        </button>
      </div>
      <p className="text-tertiary text-sm" style={{ marginTop: 6 }}>
        Read-only scan checking parent links, cycles, missing or orphaned blobs, and duplicate sibling names.
      </p>

      {error && <div className="settings-error" style={{ marginTop: 10 }}>{error}</div>}

      {report && (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.88rem', fontWeight: 600, color: report.healthy ? 'var(--success)' : 'var(--warning)' }}>
            {report.healthy ? <IconCheck size={15} /> : <IconAlertTriangle size={15} />}
            <span>
              {report.healthy
                ? `Healthy — ${report.nodeCount} nodes, ${report.blobCount} blobs checked`
                : `${report.issues.length} issue(s) found across ${report.nodeCount} nodes`}
            </span>
          </div>
          {report.issues.length > 0 && (
            <ul style={{ margin: '8px 0 0 18px', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {report.issues.slice(0, 8).map((issue, idx) => (
                <li key={`${issue.kind}-${idx}`}>{issue.message}</li>
              ))}
              {report.issues.length > 8 && (
                <li>…and {report.issues.length - 8} more issue(s).</li>
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
