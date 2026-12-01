import { type EditorTool, useEditor } from '../store';
import { TOOL_INFO } from '../tools';

/** Barre d'outils : verticale à gauche sur ordinateur, horizontale en bas sur mobile. */
export function Toolbar() {
  const tool = useEditor((s) => s.tool);
  const set = useEditor((s) => s.set);
  return (
    <nav
      aria-label="Outils"
      className="flex shrink-0 gap-1 overflow-x-auto border-concrete-700 bg-concrete-900 p-1.5 max-md:order-last max-md:border-t md:flex-col md:border-r"
    >
      {(Object.keys(TOOL_INFO) as EditorTool[]).map((id) => {
        const info = TOOL_INFO[id];
        return (
          <button
            key={id}
            type="button"
            title={`${info.label} (${info.key})`}
            aria-label={info.label}
            aria-pressed={tool === id}
            aria-keyshortcuts={info.key}
            onClick={() => {
              set({ tool: id });
            }}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-xl hover:bg-concrete-700 focus-visible:outline-2 focus-visible:outline-neon-cyan aria-pressed:bg-neon-cyan/20 aria-pressed:ring-1 aria-pressed:ring-neon-cyan"
          >
            <span aria-hidden="true">{info.icon}</span>
          </button>
        );
      })}
    </nav>
  );
}
