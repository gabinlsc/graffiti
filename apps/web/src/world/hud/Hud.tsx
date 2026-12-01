import type { BuildingResponse } from '@opengraffiti/shared';
import { useQuery } from '@tanstack/react-query';
import type { WallPublishedEvent } from '@opengraffiti/shared';
import { useEffect, useState } from 'react';
import { usePresence } from '../../realtime/presence';
import { getSocket } from '../../realtime/socket';
import { Link, useNavigate } from 'react-router';
import { randomFreeWall } from '../../api/social';
import { floorQuery } from '../../api/building';
import { wallLabel } from '../format';
import { FADE_MS, useWorld } from '../store';
import { FloorPicker } from './FloorPicker';
import { FloorPlan } from './FloorPlan';
import { TouchControls } from './TouchControls';

function HudButton({
  label,
  shortcut,
  onClick,
  active,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-keyshortcuts={shortcut}
      className="rounded-lg border border-concrete-700 bg-concrete-950/80 px-3 py-1.5 text-sm backdrop-blur hover:border-neon-cyan focus-visible:outline-2 focus-visible:outline-neon-cyan aria-pressed:border-neon-cyan aria-pressed:text-neon-cyan"
    >
      {label}
      {shortcut !== undefined && <kbd className="ml-1.5 text-xs text-concrete-400">{shortcut}</kbd>}
    </button>
  );
}

/** Étiquette du mur survolé, au-dessus du viseur. */
function HoverLabel() {
  const hovered = useWorld((state) => state.hovered);
  if (hovered === null) return null;
  return (
    <div className="absolute left-1/2 top-[calc(50%-4rem)] -translate-x-1/2 rounded-lg bg-concrete-950/85 px-3 py-1.5 text-sm whitespace-nowrap shadow-lg">
      {wallLabel(hovered, new Date())}
    </div>
  );
}

/** Annonce discrète des graffs publiés pendant la visite. */
function PublishedToast() {
  const [last, setLast] = useState<WallPublishedEvent | null>(null);
  useEffect(() => {
    const socket = getSocket();
    let timer: number | undefined;
    const onPublished = (event: WallPublishedEvent) => {
      setLast(event);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setLast(null);
      }, 6000);
    };
    socket.on('wall:published', onPublished);
    return () => {
      socket.off('wall:published', onPublished);
      window.clearTimeout(timer);
    };
  }, []);
  if (last === null) return null;
  return (
    <Link
      to={`/mur/${last.wallCode}`}
      role="status"
      className="pointer-events-auto absolute bottom-20 right-4 flex max-w-xs items-center gap-3 rounded-xl bg-concrete-950/90 p-2 pr-4 text-sm shadow-lg"
    >
      <img src={last.thumbUrl} alt="" className="size-12 rounded object-cover" />
      <span>
        Nouveau graff de <strong>{last.author.pseudo}</strong>
        {last.title !== null && ` : « ${last.title} »`}
      </span>
    </Link>
  );
}

/** Combien de visiteurs à l'étage et dans le bâtiment ; bascule du mode discret. */
function PresenceBadge({ floor }: { floor: number }) {
  const counts = usePresence((state) => state.counts);
  const discreet = useWorld((state) => state.settings.discreet);
  const updateSettings = useWorld((state) => state.updateSettings);
  const here = counts.floors[String(floor)] ?? 0;
  const plural = (n: number) => (n > 1 ? 's' : '');
  return (
    <div className="pointer-events-auto absolute left-4 top-16 flex items-center gap-2 text-sm">
      <span className="rounded-lg bg-concrete-950/80 px-3 py-1.5" aria-live="polite">
        👥 {here} personne{plural(here)} à cet étage · {counts.total} dans le bâtiment
      </span>
      <button
        type="button"
        aria-pressed={discreet}
        onClick={() => {
          updateSettings({ discreet: !discreet });
        }}
        title="En mode discret, tu restes compté mais les autres ne te voient pas."
        className="rounded-lg border border-concrete-700 bg-concrete-950/80 px-3 py-1.5 hover:border-neon-cyan focus-visible:outline-2 focus-visible:outline-neon-cyan aria-pressed:border-neon-cyan aria-pressed:text-neon-cyan"
      >
        {discreet ? 'Discret' : 'Visible'}
      </button>
    </div>
  );
}

/** Aide de première visite : disparaît dès que la souris est verrouillée une fois. */
function FirstVisitHint() {
  const hasLocked = useWorld((state) => state.hasLocked);
  if (hasLocked) return null;
  return (
    <div className="absolute bottom-6 left-1/2 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-xl bg-concrete-950/85 px-4 py-3 text-center text-sm">
      <span className="pointer-coarse:hidden">
        Clique pour regarder autour · <kbd>Z Q S D</kbd> ou <kbd>W A S D</kbd> pour avancer ·{' '}
        <kbd>Maj</kbd> pour courir · <kbd>M</kbd> pour le plan · <kbd>Échap</kbd> pour libérer la
        souris
      </span>
      <span className="hidden pointer-coarse:inline">
        Joystick à gauche pour avancer, glisse à droite pour regarder.
      </span>
    </div>
  );
}

export function Hud({ building }: { building: BuildingResponse }) {
  const current = useWorld((state) => state.floor);
  const locked = useWorld((state) => state.pointerLocked);
  const fading = useWorld((state) => state.fading);
  const planOpen = useWorld((state) => state.planOpen);
  const pickerOpen = useWorld((state) => state.floorPickerOpen);
  const togglePlan = useWorld((state) => state.togglePlan);
  const togglePicker = useWorld((state) => state.toggleFloorPicker);
  const updateSettings = useWorld((state) => state.updateSettings);
  const floor = useQuery(floorQuery(current));
  const floorName = building.floors.find((f) => f.index === current)?.name ?? '';
  const navigate = useNavigate();
  const findWall = async () => {
    const wall = await randomFreeWall().catch(() => null);
    if (wall !== null) void navigate(`/mur/${wall.wallCode}`);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLElement &&
        ['INPUT', 'TEXTAREA'].includes(event.target.tagName)
      )
        return;
      if (event.code === 'KeyM' || event.key === 'm' || event.key === 'M') {
        if (document.pointerLockElement !== null) document.exitPointerLock();
        togglePlan();
      } else if (event.key === 'Escape') {
        togglePlan(false);
        togglePicker(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [togglePlan, togglePicker]);

  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <header className="pointer-events-auto absolute inset-x-0 top-0 flex items-center justify-between gap-2 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link to="/" className="font-tag text-xl text-neon-cyan">
            OpenGraffiti
          </Link>
          <span className="rounded-lg bg-concrete-950/80 px-3 py-1.5 text-sm" aria-live="polite">
            {floorName}
          </span>
        </div>
        <nav aria-label="Navigation dans le bâtiment" className="flex gap-2">
          <HudButton
            label="Plan"
            shortcut="M"
            active={planOpen}
            onClick={() => {
              togglePlan();
            }}
          />
          <HudButton label="Trouve-moi un mur" onClick={() => void findWall()} />
          <HudButton
            label="Vue 2D"
            onClick={() => {
              if (document.pointerLockElement !== null) document.exitPointerLock();
              updateSettings({ view2d: true });
            }}
          />
          <HudButton
            label="Étages"
            active={pickerOpen}
            onClick={() => {
              togglePicker();
            }}
          />
        </nav>
      </header>

      {locked && (
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 size-1.5 -translate-1/2 rounded-full bg-concrete-100/80"
        />
      )}
      <PresenceBadge floor={current} />
      <HoverLabel />
      <FirstVisitHint />
      <PublishedToast />
      <TouchControls />

      {planOpen && floor.data !== undefined && <FloorPlan floor={floor.data} />}
      {pickerOpen && <FloorPicker building={building} />}

      <div
        aria-hidden="true"
        className="absolute inset-0 bg-black transition-opacity"
        style={{ opacity: fading ? 1 : 0, transitionDuration: `${String(FADE_MS / 2)}ms` }}
      />
    </div>
  );
}
