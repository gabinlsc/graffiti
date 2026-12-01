import type { FloorWall } from '@opengraffiti/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorCanvas } from './canvas/EditorCanvas';
import type { EditorDocument } from './document';
import { download, exportPng } from './renderWorker';
import { nextSize, shortcutFor } from './shortcuts';
import { useEditor } from './store';
import { ColorPanel } from './ui/ColorPanel';
import { LayersPanel } from './ui/LayersPanel';
import { MiniMap } from './ui/MiniMap';
import { ReferencePanel } from './ui/ReferencePanel';
import { ShortcutsHelp } from './ui/ShortcutsHelp';
import { ToolOptions } from './ui/ToolOptions';
import { Toolbar } from './ui/Toolbar';

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded-lg border border-concrete-700 bg-concrete-950/80 px-2.5 py-1.5 text-sm hover:border-neon-cyan disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/**
 * Éditeur de graff complet : outils, couleurs, calques, historique, vue, raccourcis.
 * Le document est fourni par l'appelant (chargé depuis le brouillon) ; `onChange` lui
 * signale chaque modification pour la sauvegarde.
 */
export function Editor({
  doc,
  wall,
  readOnly,
  onChange,
}: {
  doc: EditorDocument;
  wall: FloorWall;
  readOnly: boolean;
  /** Après chaque changement du document (trait, annulation, calque). */
  onChange?: () => void;
}) {
  const uiHidden = useEditor((s) => s.uiHidden);
  const helpOpen = useEditor((s) => s.helpOpen);
  const set = useEditor((s) => s.set);
  const bump = useEditor((s) => s.bump);
  useEditor((s) => s.revision);
  const [notice, setNotice] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 800, height: 600 });

  useEffect(() => {
    const el = area.current;
    if (el === null) return;
    const observer = new ResizeObserver(() => {
      setViewport({ width: el.clientWidth, height: el.clientHeight });
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  // Le message disparaît tout seul.
  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => {
      setNotice(null);
    }, 3500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [notice]);

  const changed = useCallback(() => {
    bump();
    onChange?.();
  }, [bump, onChange]);

  const undo = useCallback(() => {
    if (doc.undo() !== null) changed();
  }, [doc, changed]);
  const redo = useCallback(() => {
    if (doc.redo() !== null) changed();
  }, [doc, changed]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return;
      const action = shortcutFor(event);
      if (action === null) return;
      event.preventDefault();
      const state = useEditor.getState();
      switch (action.kind) {
        case 'tool':
          state.set({ tool: action.tool });
          break;
        case 'size':
          state.set({ size: nextSize(state.size, action.delta) });
          break;
        case 'opacity':
          state.set({ opacity: action.value });
          break;
        case 'undo':
          undo();
          break;
        case 'redo':
          redo();
          break;
        case 'fit':
          state.set({ fitToken: state.fitToken + 1 });
          break;
        case 'toggleUi':
          state.set({ uiHidden: !state.uiHidden });
          break;
        case 'help':
          state.set({ helpOpen: !state.helpOpen });
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [undo, redo]);

  const onExport = async () => {
    setExporting(true);
    try {
      download(await exportPng(doc.width, doc.height, doc.layers, doc.strokes), `${wall.code}.png`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Export impossible.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
      {!uiHidden && !readOnly && <Toolbar />}
      <div ref={area} className="relative min-h-0 flex-1">
        <EditorCanvas
          doc={doc}
          surface={wall.surface}
          readOnly={readOnly}
          onNotice={setNotice}
          onStroke={changed}
        />

        {!uiHidden && (
          <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-start justify-between gap-2">
            <div className="pointer-events-auto flex gap-1">
              <IconButton
                label="Annuler (Ctrl+Z)"
                onClick={undo}
                disabled={readOnly || !doc.canUndo}
              >
                ↶
              </IconButton>
              <IconButton
                label="Rétablir (Ctrl+Maj+Z)"
                onClick={redo}
                disabled={readOnly || !doc.canRedo}
              >
                ↷
              </IconButton>
              <IconButton
                label="Ajuster la vue (Ctrl+0)"
                onClick={() => {
                  set({ fitToken: useEditor.getState().fitToken + 1 });
                }}
              >
                ⤢
              </IconButton>
            </div>
            <div className="pointer-events-auto flex gap-1">
              <IconButton
                label="Exporter en PNG"
                onClick={() => void onExport()}
                disabled={exporting}
              >
                {exporting ? '…' : 'PNG'}
              </IconButton>
              <IconButton
                label="Raccourcis (?)"
                onClick={() => {
                  set({ helpOpen: true });
                }}
              >
                ?
              </IconButton>
              <IconButton
                label="Masquer l’interface (Tab)"
                onClick={() => {
                  set({ uiHidden: true });
                }}
              >
                ⛶
              </IconButton>
              <span className="md:hidden">
                <IconButton
                  label="Réglages"
                  onClick={() => {
                    setPanelOpen((open) => !open);
                  }}
                >
                  ☰
                </IconButton>
              </span>
            </div>
          </div>
        )}
        {uiHidden && (
          <button
            type="button"
            onClick={() => {
              set({ uiHidden: false });
            }}
            className="absolute right-2 top-2 rounded-lg bg-concrete-950/70 px-2.5 py-1.5 text-sm"
          >
            Afficher l’interface
          </button>
        )}

        {!uiHidden && (
          <div className="absolute bottom-2 right-2 max-md:hidden">
            <MiniMap doc={doc} viewport={viewport} />
          </div>
        )}
        {notice !== null && (
          <p
            role="status"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-lg bg-concrete-950/90 px-4 py-2 text-sm text-neon-yellow"
          >
            {notice}
          </p>
        )}
      </div>

      {!uiHidden && !readOnly && (
        <aside
          aria-label="Réglages de peinture"
          className={`w-72 shrink-0 overflow-y-auto border-l border-concrete-700 bg-concrete-900 max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-10 max-md:shadow-2xl ${panelOpen ? '' : 'max-md:hidden'}`}
        >
          <ToolOptions />
          <ColorPanel />
          <LayersPanel doc={doc} onChange={changed} />
          <ReferencePanel />
        </aside>
      )}

      {helpOpen && (
        <ShortcutsHelp
          onClose={() => {
            set({ helpOpen: false });
          }}
        />
      )}
    </div>
  );
}
