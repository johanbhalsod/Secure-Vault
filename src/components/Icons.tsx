import {
  Check,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Folder,
  Heart,
  KeyRound,
  Link,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Trash2,
  TriangleAlert,
  Unlock,
  Upload,
  User,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const icons = {
  shield: Shield,
  plus: Plus,
  search: Search,
  copy: Copy,
  eye: Eye,
  eyeOff: EyeOff,
  edit: Pencil,
  trash: Trash2,
  lock: Lock,
  unlock: Unlock,
  gear: Settings,
  heart: Heart,
  close: X,
  refresh: RefreshCw,
  key: KeyRound,
  check: Check,
  alert: TriangleAlert,
  folder: Folder,
  download: Download,
  upload: Upload,
  link: Link,
  user: User,
  chevron: ChevronRight,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof icons;

export function Icon({
  name,
  size = 16,
  filled = false,
  strokeWidth = 1.75,
}: {
  name: IconName;
  size?: number;
  filled?: boolean;
  strokeWidth?: number;
}) {
  const Component = icons[name];
  return (
    <Component
      size={size}
      strokeWidth={strokeWidth}
      fill={filled ? 'currentColor' : 'none'}
      aria-hidden="true"
    />
  );
}
