import { useAppStore } from '../../core/store/state';
import type { FilterKey } from '../../types';
import { IconHome, IconFolder, IconWrench, IconSettings } from './Icons';

interface BottomNavProps {
  onNavigate: (filter: FilterKey) => void;
}

const FILES_KEYS: FilterKey[] = [
  'files',
  'all',
  'recent',
  'favorites',
  'categories',
  'collections',
  'saved-searches',
  'trash',
];

const TOOLS_KEYS: FilterKey[] = [
  'tools',
  'duplicates',
  'large',
  'storage',
  'cleanup',
  'archives',
  'activity',
  'lab',
];

export function BottomNav({ onNavigate }: BottomNavProps) {
  const { activeFilter } = useAppStore();

  const isHome = activeFilter === 'home';
  const isFiles = FILES_KEYS.includes(activeFilter);
  const isTools = TOOLS_KEYS.includes(activeFilter);
  const isSettings = activeFilter === 'settings';

  return (
    <nav className="bottom-nav" aria-label="Primary navigation">
      <button
        className={`bottom-nav-item ${isHome ? 'active' : ''}`}
        aria-current={isHome ? 'page' : undefined}
        onClick={() => onNavigate('home')}
      >
        <IconHome size={20} />
        <span>Home</span>
      </button>
      <button
        className={`bottom-nav-item ${isFiles ? 'active' : ''}`}
        aria-current={isFiles ? 'page' : undefined}
        onClick={() => onNavigate('files')}
      >
        <IconFolder size={20} />
        <span>Files</span>
      </button>
      <button
        className={`bottom-nav-item ${isTools ? 'active' : ''}`}
        aria-current={isTools ? 'page' : undefined}
        onClick={() => onNavigate('tools')}
      >
        <IconWrench size={20} />
        <span>Tools</span>
      </button>
      <button
        className={`bottom-nav-item ${isSettings ? 'active' : ''}`}
        aria-current={isSettings ? 'page' : undefined}
        onClick={() => onNavigate('settings')}
      >
        <IconSettings size={20} />
        <span>Settings</span>
      </button>
    </nav>
  );
}
