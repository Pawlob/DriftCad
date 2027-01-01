import { Keyboard, X } from 'lucide-react';
import { useEffect } from 'react';
import { useCadStore } from '../store/useCadStore';

const SHORTCUT_GROUPS = [
  {
    title: 'Navigation & View',
    items: [
      { keys: 'V / Esc', desc: 'Select & cancel active drawing' },
      { keys: 'H / Space+Drag', desc: 'Pan infinite canvas' },
      { keys: 'F', desc: 'Fit project to screen' },
      { keys: '+ / −', desc: 'Zoom in / out' },
      { keys: 'G', desc: 'Toggle structural grid snapping' },
      { keys: '?', desc: 'Toggle this shortcuts sheet' },
    ],
  },
  {
    title: 'Drafting Tools',
    items: [
      { keys: 'L', desc: 'Line / Adjacency connector tool' },
      { keys: 'B', desc: 'Program Bubble tool' },
      { keys: 'Z', desc: 'Zoning Block tool' },
      { keys: 'W', desc: 'Parametric Wall tool' },
      { keys: 'M', desc: 'Measure distance & area ruler' },
      { keys: 'S', desc: 'Site Analysis stamps library' },
      { keys: 'T / K', desc: 'Text label / Calibrate scale' },
    ],
  },
  {
    title: 'Editing & History',
    items: [
      { keys: 'Delete / Backspace', desc: 'Delete selected object' },
      { keys: 'Ctrl/Cmd + Z', desc: 'Undo last action' },
      { keys: 'Ctrl/Cmd + Y', desc: 'Redo action (or Ctrl+Shift+Z)' },
      { keys: 'Ctrl/Cmd + D', desc: 'Duplicate selected entity' },
      { keys: '[ / ]', desc: 'Send backward / Bring forward' },
      { keys: 'Shift + [ / ]', desc: 'Send to back / Bring to front' },
      { keys: 'Shift + Draw', desc: '45° / 90° ortho angle lock' },
      { keys: 'Enter / Double-click', desc: 'Close polygon, wall, or ruler' },
    ],
  },
];

export function ShortcutsModal() {
  const open = useCadStore((s) => s.shortcutsModalOpen);
  const setOpen = useCadStore((s) => s.setShortcutsModalOpen);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-2xl overflow-hidden">
        <div className="h-11 px-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-slate-700 dark:text-slate-300" />
            <h2
              id="shortcuts-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              CAD Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close shortcuts dialog"
            className="w-7 h-7 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[72vh] overflow-y-auto studio-scroll">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                {group.title}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80"
                  >
                    <span className="text-xs text-slate-700 dark:text-slate-300">
                      {item.desc}
                    </span>
                    <kbd className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
