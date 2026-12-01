import type { BuildingResponse, FloorWall } from '@opengraffiti/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { floorQuery } from '../../api/building';
import { errorMessage } from '../../api/client';
import { FindWallButton } from '../../pages/ExplorePage';
import { useFloorRealtime } from '../../realtime/useFloorRealtime';
import { wallLabel } from '../format';
import { FloorPlanSvg, StatusLegend } from '../hud/FloorPlan';
import { STATUS_COLOR, STATUS_LABEL } from '../hud/status';
import { useWorld } from '../store';

type Filter = 'all' | FloorWall['status'];

const FILTERS: [Filter, string][] = [
  ['all', 'Tous'],
  ['free', 'Libres'],
  ['in_progress', 'En cours'],
  ['published', 'Publiés'],
];

/**
 * Le bâtiment sans 3D : un étage à la fois, en plan et en liste. Tout se fait au clavier et
 * se lit au lecteur d'écran ; c'est aussi la vue des appareils sans WebGL.
 */
export function Building2D({
  building,
  webgl,
}: {
  building: BuildingResponse;
  /** La 3D est-elle possible ? Sinon, pas de bouton pour y revenir. */
  webgl: boolean;
}) {
  const current = useWorld((state) => state.floor);
  const selectedCode = useWorld((state) => state.selectedCode);
  const select = useWorld((state) => state.select);
  const updateSettings = useWorld((state) => state.updateSettings);
  const floor = useQuery(floorQuery(current));
  useFloorRealtime([current]);
  const [filter, setFilter] = useState<Filter>('all');
  const floorSelectId = useId();

  const walls = (floor.data?.walls ?? []).filter(
    (wall) => filter === 'all' || wall.status === filter,
  );

  return (
    <div className="flex min-h-dvh flex-col bg-concrete-950">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-concrete-800 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link to="/" className="font-tag text-xl text-neon-cyan">
            OpenGraffiti
          </Link>
          <h1 className="text-lg font-semibold">{building.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={floorSelectId} className="text-sm text-concrete-400">
            Étage
          </label>
          <select
            id={floorSelectId}
            value={current}
            onChange={(event) => {
              select(null);
              useWorld.setState({ floor: Number(event.target.value) });
            }}
            className="rounded-lg border border-concrete-700 bg-concrete-900 px-3 py-2 text-sm"
          >
            {[...building.floors].reverse().map((f) => (
              <option key={f.index} value={f.index}>
                {f.name} — {f.walls.free} libre{f.walls.free > 1 ? 's' : ''}
              </option>
            ))}
          </select>
          {webgl && (
            <button
              type="button"
              onClick={() => {
                updateSettings({ view2d: false });
              }}
              className="rounded-lg border border-concrete-700 px-3 py-2 text-sm hover:border-neon-cyan focus-visible:outline-2 focus-visible:outline-neon-cyan"
            >
              Vue 3D
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6">
        {!webgl && (
          <p className="rounded-xl border border-neon-yellow/40 p-3 text-sm text-neon-yellow">
            Ton navigateur ne permet pas d’afficher le bâtiment en 3D : voici sa version en plan. Tu
            peux tout y faire, peindre compris.
          </p>
        )}
        <FindWallButton />
        {floor.isError && <p className="text-neon-magenta">{errorMessage(floor.error)}</p>}
        {floor.isPending && <div className="h-64 animate-pulse rounded-xl bg-concrete-900" />}
        {floor.data !== undefined && (
          <>
            <section aria-labelledby="plan-title" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="plan-title" className="font-tag text-2xl text-neon-cyan">
                  Plan — {floor.data.name}
                </h2>
                <StatusLegend />
              </div>
              <FloorPlanSvg
                floor={floor.data}
                includeFacade
                highlighted={selectedCode}
                onPick={(wall) => {
                  select(wall.code);
                }}
              />
            </section>

            <section aria-labelledby="walls-title" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="walls-title" className="font-tag text-2xl text-neon-cyan">
                  Murs de l’étage
                </h2>
                <div role="radiogroup" aria-label="Filtrer les murs" className="flex gap-2">
                  {FILTERS.map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={filter === id}
                      onClick={() => {
                        setFilter(id);
                      }}
                      className="rounded-lg border border-concrete-700 px-3 py-1.5 text-sm hover:border-neon-cyan aria-checked:border-neon-cyan aria-checked:text-neon-cyan"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-sm text-concrete-400" aria-live="polite">
                {walls.length} mur{walls.length > 1 ? 's' : ''}
              </p>
              <ul
                aria-labelledby="walls-title"
                className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
              >
                {walls.map((wall) => {
                  const thumb =
                    wall.currentVersion?.hidden === false
                      ? (wall.currentVersion.textures?.thumb ?? null)
                      : null;
                  return (
                    <li key={wall.code}>
                      <button
                        type="button"
                        aria-pressed={wall.code === selectedCode}
                        onClick={() => {
                          select(wall.code);
                        }}
                        className="flex w-full items-center gap-3 rounded-xl border border-concrete-700 p-2 text-left text-sm hover:border-neon-cyan focus-visible:outline-2 focus-visible:outline-neon-cyan aria-pressed:border-neon-cyan"
                      >
                        {thumb !== null ? (
                          <img
                            src={thumb}
                            alt=""
                            className="size-12 shrink-0 rounded object-cover"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="size-12 shrink-0 rounded border-2"
                            style={{ borderColor: STATUS_COLOR[wall.status] }}
                          />
                        )}
                        <span className="min-w-0">
                          <span className="block font-mono text-xs text-concrete-400">
                            {wall.code}
                          </span>
                          <span className="block truncate">{wallLabel(wall, new Date())}</span>
                          <span className="sr-only">, {STATUS_LABEL[wall.status]}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
