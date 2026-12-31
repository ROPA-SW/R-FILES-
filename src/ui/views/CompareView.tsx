import { useEffect, useState } from 'react';
import { adapter } from '../../core/fs/adapter';
import { buildEntries, compareFolders, type FolderDiff, type CompareEntry } from '../../core/fs/compare';
import { formatSize } from '../../core/utils/format';
import type { Node } from '../../types';
import { IconX } from '../components/Icons';

interface Props {
  folderA: Node;
  folderB: Node;
  onClose: () => void;
  onSwap: () => void;
}

export function CompareView({ folderA, folderB, onClose, onSwap }: Props) {
  const [diff, setDiff] = useState<FolderDiff | null>(null);

  useEffect(() => {
    (async () => {
      const all = await adapter.listAll(false);
      const entriesA = buildEntries(all, folderA.id);
      const entriesB = buildEntries(all, folderB.id);
      setDiff(compareFolders(entriesA, entriesB));
    })();
  }, [folderA.id, folderB.id]);

  if (!diff) return <div className="browser-loading">Comparing…</div>;

  const Section = ({
    title, count, children, defaultExpanded = true, testid,
  }: {
    title: string;
    count: number;
    children: React.ReactNode;
    defaultExpanded?: boolean;
    testid?: string;
  }) => {
    const [expanded, setExpanded] = useState(defaultExpanded);
    return (
      <div className="compare-section" data-testid={testid}>
        <button className="compare-section-header" onClick={() => setExpanded(!expanded)}>
          <span>{expanded ? '▼' : '▶'}</span>
          <span>{title}</span>
          <span className="compare-count">{count}</span>
        </button>
        {expanded && (
          <div className="compare-section-body">
            {count === 0 ? <span className="text-tertiary">None</span> : children}
          </div>
        )}
      </div>
    );
  };

  const Row = ({ entry, otherSize, basis }: { entry: CompareEntry; otherSize?: number; basis?: string }) => (
    <div className="compare-row">
      <span className="compare-path" title={entry.relPath}>{entry.relPath}</span>
      <span className="compare-size">{entry.node.kind === 'file' ? formatSize(entry.node.size) : '—'}</span>
      {otherSize !== undefined && (
        <span className="compare-size">{formatSize(otherSize)}</span>
      )}
      {basis && <span className="compare-basis">{basis}</span>}
    </div>
  );

  return (
    <div className="compare-view">
      <header className="compare-header">
        <button className="icon-btn" onClick={onClose}><IconX size={18} /></button>
        <div className="compare-folder-names">
          <span>{folderA.name}</span>
          <button className="btn btn-sm btn-secondary" onClick={onSwap}>⇄ Swap</button>
          <span>{folderB.name}</span>
        </div>
      </header>

      <div className="compare-body">
        <Section title="Different" count={diff.different.length} testid="compare-section-different">
          {diff.different.map(d => (
            <Row
              key={d.a.relPath}
              entry={d.a}
              otherSize={d.b.node.size}
              basis={`${d.reason} differs`}
            />
          ))}
        </Section>

        <Section title="Only in A" count={diff.onlyInA.length} testid="compare-section-only-a">
          {diff.onlyInA.map(e => <Row key={e.relPath} entry={e} />)}
        </Section>

        <Section title="Only in B" count={diff.onlyInB.length} testid="compare-section-only-b">
          {diff.onlyInB.map(e => <Row key={e.relPath} entry={e} />)}
        </Section>

        <Section title="Identical (verified by hash)" count={diff.identical.length} defaultExpanded={false} testid="compare-section-identical">
          {diff.identical.map(i => (
            <Row
              key={i.a.relPath}
              entry={i.a}
              basis="identical by hash"
            />
          ))}
        </Section>

        <Section title="Probable match (unverified)" count={diff.probable.length} defaultExpanded={false} testid="compare-section-probable">
          {diff.probable.map(i => (
            <Row
              key={i.a.relPath}
              entry={i.a}
              basis="same size and time (hash missing)"
            />
          ))}
        </Section>
      </div>
    </div>
  );
}
