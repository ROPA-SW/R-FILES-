import { useEffect, useState } from 'react';
import { adapter } from '../../core/fs/adapter';
import { categoryOf, CATEGORY_LABELS } from '../../core/fs/classify';
import { formatSize } from '../../core/utils/format';
import type { Node } from '../../types';
import { useAppStore } from '../../core/store/state';
import { getFileIcon } from '../components/Icons';

interface CategoryGroup {
  category: string;
  nodes: Node[];
  totalSize: number;
}

export function CategoriesView({ onOpenCategory }: { onOpenCategory: (category: string) => void }) {
  const [groups, setGroups] = useState<CategoryGroup[]>([]);
  const { setSearchQuery } = useAppStore();

  useEffect(() => {
    adapter.listAll(false).then(nodes => {
      const map = new Map<string, Node[]>();
      for (const n of nodes) {
        const cat = categoryOf(n);
        if (!map.has(cat)) map.set(cat, []);
        map.get(cat)!.push(n);
      }
      const result = [...map.entries()]
        .map(([category, nodes]) => ({
          category,
          nodes,
          totalSize: nodes.filter(n => n.kind === 'file').reduce((s, n) => s + n.size, 0),
        }))
        .sort((a, b) => b.totalSize - a.totalSize);
      setGroups(result);
    });
  }, []);

  const handleCategoryClick = (category: string) => {
    if (category === 'folder') {
      useAppStore.getState().setActiveFilter('all');
    } else {
      setSearchQuery(`type:${category}`);
      useAppStore.getState().setActiveFilter('all');
    }
    onOpenCategory(category);
  };

  return (
    <div className="categories-view">
      <div className="category-grid">
        {groups.map(group => (
          <button
            key={group.category}
            className="category-card"
            onClick={() => handleCategoryClick(group.category)}
          >
            <div className="category-icon">
              {group.nodes[0] ? getFileIcon(group.nodes[0].ext, group.nodes[0].kind, 32) : getFileIcon('', 'file', 32)}
            </div>
            <div className="category-info">
              <span className="category-name">{CATEGORY_LABELS[group.category] ?? group.category}</span>
              <span className="category-count">{group.nodes.length} items · {formatSize(group.totalSize)}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
