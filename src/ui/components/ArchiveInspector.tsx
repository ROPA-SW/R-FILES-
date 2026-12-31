import { useState, useEffect } from 'react';
import type { Node } from '../../types';
import { adapter } from '../../core/fs/adapter';
import {
  detectFormat, inspectZip, parseTar, extractGzip,
  getCapability, formatLabel, capabilityNote, type ArchiveFormat,
} from '../../core/archive/engine';
import { assessArchive, ArchiveError, type ArchiveEntry } from '../../core/archive/safety';
import { formatSize } from '../../core/utils/format';
import { IconArchive, IconAlertTriangle } from './Icons';

interface ArchiveInfo {
  format: ArchiveFormat;
  capability: ReturnType<typeof getCapability>;
  entries: ArchiveEntry[];
  assessment: ReturnType<typeof assessArchive>;
  archiveSize: number;
  error?: string;
  errorCode?: string;
}

async function analyzeArchive(node: Node): Promise<ArchiveInfo> {
  if (!node.contentId) {
    return {
      format: 'unknown',
      capability: 'none',
      entries: [],
      assessment: assessArchive([], 0),
      archiveSize: node.size,
      error: 'Demo file, no real content',
      errorCode: 'NO_CONTENT',
    };
  }

  const blob = await adapter.getContent(node.contentId);
  if (!blob) {
    return {
      format: 'unknown',
      capability: 'none',
      entries: [],
      assessment: assessArchive([], 0),
      archiveSize: node.size,
      error: 'Content not found',
      errorCode: 'NO_CONTENT',
    };
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const format = detectFormat(bytes, node.name);
  const capability = getCapability(format);

  if (capability === 'identify' || capability === 'none') {
    return {
      format,
      capability,
      entries: [],
      assessment: assessArchive([], bytes.length),
      archiveSize: bytes.length,
    };
  }

  try {
    let entries: ArchiveEntry[] = [];
    if (format === 'zip') {
      entries = inspectZip(bytes);
    } else if (format === 'tar') {
      entries = parseTar(bytes).entries;
    } else if (format === 'tar.gz' || format === 'tgz') {
      const decompressed = extractGzip(bytes);
      entries = parseTar(decompressed).entries;
    } else if (format === 'gzip') {
      // Single-file gzip: one entry
      const decompressed = extractGzip(bytes);
      const name = node.name.replace(/\.gz$/i, '') || 'decompressed';
      entries = [{
        path: name,
        rawPath: name,
        size: decompressed.length,
        isDirectory: false,
        safe: true,
      }];
    }

    return {
      format,
      capability,
      entries,
      assessment: assessArchive(entries, bytes.length),
      archiveSize: bytes.length,
    };
  } catch (e) {
    if (e instanceof ArchiveError) {
      return {
        format,
        capability,
        entries: [],
        assessment: assessArchive([], bytes.length),
        archiveSize: bytes.length,
        error: e.message,
        errorCode: e.code,
      };
    }
    return {
      format,
      capability,
      entries: [],
      assessment: assessArchive([], bytes.length),
      archiveSize: bytes.length,
      error: e instanceof Error ? e.message : 'Unknown error',
      errorCode: 'CORRUPT',
    };
  }
}

export function ArchiveInspector({ node, onInspect }: {
  node: Node;
  onInspect: (info: ArchiveInfo, node: Node) => void;
  onClose?: () => void;
}) {
  const [info, setInfo] = useState<ArchiveInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    analyzeArchive(node).then(result => {
      if (!active) return;
      setInfo(result);
      setLoading(false);
    });
    return () => { active = false; };
  }, [node]);

  if (loading) return <div className="archive-inspector">Analyzing archive…</div>;
  if (!info) return null;

  const { format, capability, entries, assessment, error, errorCode } = info;

  return (
    <div className="archive-inspector">
      <div className="archive-header">
        <IconArchive size={24} className="icon-archive" />
        <div>
          <div className="archive-format">{formatLabel(format)}</div>
          <div className="archive-note">{capabilityNote(format)}</div>
        </div>
      </div>

      {error ? (
        <div className="archive-error">
          <IconAlertTriangle size={16} />
          <span>{error}</span>
          {errorCode && <code className="error-code">{errorCode}</code>}
        </div>
      ) : capability === 'identify' || capability === 'none' ? (
        <div className="archive-identify-only">
          <IconAlertTriangle size={16} />
          <span>This format can only be identified, not processed in the browser beta.</span>
        </div>
      ) : (
        <>
          <dl className="archive-stats">
            <div><dt>Entries</dt><dd>{entries.length}</dd></div>
            <div><dt>Uncompressed</dt><dd>{formatSize(assessment.totalUncompressed)}</dd></div>
            <div><dt>Ratio</dt><dd>{assessment.ratio.toFixed(1)}×</dd></div>
            {assessment.unsafeCount > 0 && (
              <div className="stat-danger"><dt>Unsafe</dt><dd>{assessment.unsafeCount}</dd></div>
            )}
            {assessment.executableCount > 0 && (
              <div className="stat-warning"><dt>Executables</dt><dd>{assessment.executableCount}</dd></div>
            )}
          </dl>

          {assessment.tooLarge && (
            <div className="archive-warning danger">
              <IconAlertTriangle size={14} />
              <span>Archive expands beyond safe limits. Extraction blocked.</span>
            </div>
          )}
          {assessment.tooManyEntries && (
            <div className="archive-warning danger">
              <IconAlertTriangle size={14} />
              <span>Too many entries ({entries.length}). Extraction blocked.</span>
            </div>
          )}
          {assessment.suspiciousRatio && !assessment.tooLarge && (
            <div className="archive-warning">
              <IconAlertTriangle size={14} />
              <span>High compression ratio ({assessment.ratio.toFixed(0)}×). Confirm before extracting.</span>
            </div>
          )}
          {assessment.unsafeCount > 0 && (
            <div className="archive-warning danger">
              <IconAlertTriangle size={14} />
              <span>{assessment.unsafeCount} unsafe entr{assessment.unsafeCount === 1 ? 'y' : 'ies'} — will be blocked from extraction.</span>
            </div>
          )}

          <button
            className="btn btn-primary btn-block"
            onClick={() => onInspect(info, node)}
            disabled={assessment.tooLarge || assessment.tooManyEntries}
          >
            Inspect Contents
          </button>
        </>
      )}
    </div>
  );
}
