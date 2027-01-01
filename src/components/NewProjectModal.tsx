import { Building2, FilePlus2, Home, Network, PenTool, Pentagon, RotateCcw, X } from 'lucide-react';
import { useEffect } from 'react';
import {
  PROJECT_TEMPLATES,
  type ProjectTemplateId,
} from '../data/projectTemplates';
import { useCadStore } from '../store/useCadStore';

const TEMPLATE_ICONS: Record<ProjectTemplateId, typeof FilePlus2> = {
  'studio-apartment-sketch': PenTool,
  'blank-canvas': FilePlus2,
  'residential-20x30': Home,
  'commercial-corner': Building2,
  'bubble-program': Network,
  'irregular-masterplan': Pentagon,
  'riverfront-demo': RotateCcw,
};

interface NewProjectModalProps {
  onTemplateLoaded: () => void;
}

export function NewProjectModal({ onTemplateLoaded }: NewProjectModalProps) {
  const open = useCadStore((s) => s.newProjectModalOpen);
  const setOpen = useCadStore((s) => s.setNewProjectModalOpen);
  const loadTemplate = useCadStore((s) => s.loadTemplate);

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
      aria-labelledby="new-project-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-2xl overflow-hidden">
        <div className="h-12 px-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 flex items-center justify-between">
          <div>
            <h2
              id="new-project-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              New Project — Choose a Template
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close New Project dialog"
            className="w-7 h-7 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[75vh] overflow-y-auto studio-scroll">
          {PROJECT_TEMPLATES.map((tpl) => {
            const Icon = TEMPLATE_ICONS[tpl.id];
            return (
              <button
                key={tpl.id}
                type="button"
                data-testid={`template-${tpl.id}`}
                onClick={() => {
                  loadTemplate(tpl.id);
                  requestAnimationFrame(() => onTemplateLoaded());
                }}
                className="text-left p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-blue-500 dark:hover:border-blue-400 hover:bg-blue-50/40 dark:hover:bg-slate-800 transition-colors flex flex-col gap-2 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="w-8 h-8 rounded bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {tpl.dimensionsLabel}
                  </span>
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {tpl.name}
                  </div>
                  <div className="text-[11px] text-blue-700 dark:text-blue-400 font-medium">
                    {tpl.subtitle}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {tpl.description}
                </p>
              </button>
            );
          })}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>Opening a template replaces the current workspace state.</span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="h-7 px-3 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
