import type { BuildingResponse } from '@opengraffiti/shared';
import { type ReactNode, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useBuilding, useWallDetail } from '../api/building';
import { errorMessage } from '../api/client';
import { Building2D } from '../world/flat/Building2D';
import { Hud } from '../world/hud/Hud';
import { corridorSpawn } from '../world/hud/spawn';
import { WallPanel } from '../world/hud/WallPanel';
import { viewpointFor } from '../world/physics/lod';
import { type PlayerPose, useWorld } from '../world/store';
import { hasWebGL } from '../world/webgl';

const WorldCanvas = lazy(() => import('../world/WorldCanvas'));

function FullScreenMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="font-tag text-4xl text-neon-yellow">{title}</h1>
      {children}
      <Link to="/" className="text-neon-cyan hover:underline">
        Retour à l’entrée
      </Link>
    </main>
  );
}

function Loading() {
  return (
    <main className="flex min-h-dvh items-center justify-center" aria-busy="true">
      <p className="animate-pulse font-tag text-2xl text-neon-cyan">Ouverture du bâtiment…</p>
    </main>
  );
}

/** Situation à l'ouverture de la scène. */
interface Start {
  pose: PlayerPose;
  floor: number;
  wallCode: string | null;
}

/** Étage demandé dans l'URL, s'il existe. */
function requestedFloor(building: BuildingResponse, raw: string | undefined): number | null {
  if (raw === undefined || !/^-?\d+$/.test(raw)) return null;
  const index = Number(raw);
  return building.floors.some((f) => f.index === index) ? index : null;
}

function elevationOf(building: BuildingResponse, index: number): number {
  return building.floors.find((f) => f.index === index)?.elevation ?? 0;
}

/**
 * Le bâtiment en vue première personne. URL : /batiment, /batiment/etage/:index, /mur/:code.
 * L'URL suit l'étage courant et le mur sélectionné, pour être partagée telle quelle.
 */
export function BuildingPage() {
  const { index: indexParam, code } = useParams();
  const building = useBuilding();
  const wall = useWallDetail(code ?? null);
  const navigate = useNavigate();
  const [webgl] = useState(hasWebGL);
  const view2d = useWorld((state) => state.settings.view2d) || !webgl;

  const floor = useWorld((state) => state.floor);
  const selectedCode = useWorld((state) => state.selectedCode);
  const select = useWorld((state) => state.select);
  const requestTeleport = useWorld((state) => state.requestTeleport);

  // Point de départ : devant le mur demandé, sur l'étage demandé, ou au rez-de-chaussée.
  const candidate = useMemo((): Start | null => {
    if (building.data === undefined) return null;
    if (code !== undefined) {
      if (wall.data === undefined) return null;
      return {
        pose: viewpointFor(wall.data.wall, elevationOf(building.data, wall.data.floorIndex)),
        floor: wall.data.floorIndex,
        wallCode: code,
      };
    }
    const index = requestedFloor(building.data, indexParam) ?? 0;
    return {
      pose: corridorSpawn(index, elevationOf(building.data, index)),
      floor: index,
      wallCode: null,
    };
  }, [building.data, wall.data, code, indexParam]);

  // Le point de départ est figé à l'ouverture : la suite passe par des téléportations.
  const [start, setStart] = useState<Start | null>(null);
  if (start === null && candidate !== null) setStart(candidate);
  const spawn = start?.pose ?? null;

  useEffect(() => {
    if (start === null) return;
    useWorld.setState({ floor: start.floor, selectedCode: start.wallCode });
  }, [start]);
  // La scène attend que l'étage de départ soit enregistré, pour ne charger que les bons étages.
  const ready = start !== null && floor === start.floor;

  // Lien vers un autre mur alors que la scène est déjà ouverte : téléportation.
  const lastCode = useRef(code);
  useEffect(() => {
    if (spawn === null || building.data === undefined || code === lastCode.current) return;
    lastCode.current = code;
    if (code !== undefined && wall.data?.wall.code === code) {
      requestTeleport(
        viewpointFor(wall.data.wall, elevationOf(building.data, wall.data.floorIndex)),
      );
      select(code);
    }
  }, [code, wall.data, spawn, building.data, requestTeleport, select]);

  // L'URL reflète l'étage courant, ou le mur ouvert.
  useEffect(() => {
    if (spawn === null) return;
    const target =
      selectedCode !== null ? `/mur/${selectedCode}` : `/batiment/etage/${String(floor)}`;
    lastCode.current = selectedCode ?? undefined;
    void navigate(target, { replace: true });
  }, [floor, selectedCode, spawn, navigate]);

  // En quittant la page, on oublie le survol et la sélection.
  useEffect(
    () => () => {
      useWorld.setState({
        hovered: null,
        selectedCode: null,
        planOpen: false,
        floorPickerOpen: false,
      });
    },
    [],
  );

  if (building.isError) {
    return (
      <FullScreenMessage title="Bâtiment injoignable">
        <p className="text-concrete-100/80">{errorMessage(building.error)}</p>
      </FullScreenMessage>
    );
  }
  if (code !== undefined && wall.isError) {
    return (
      <FullScreenMessage title="Mur introuvable">
        <p className="text-concrete-100/80">{errorMessage(wall.error)}</p>
      </FullScreenMessage>
    );
  }
  if (building.data === undefined || spawn === null || !ready) return <Loading />;

  const panel = selectedCode !== null && (
    <WallPanel
      code={selectedCode}
      onClose={() => {
        select(null);
      }}
    />
  );

  if (view2d) {
    return (
      <div className="relative">
        <Building2D building={building.data} webgl={webgl} />
        {panel !== false && (
          <div className="fixed inset-y-0 right-0 z-10 w-full max-w-sm">{panel}</div>
        )}
      </div>
    );
  }

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-concrete-950">
      <h1 className="sr-only">{building.data.name}</h1>
      <Suspense fallback={<Loading />}>
        <WorldCanvas mode="interior" building={building.data} spawn={spawn} />
      </Suspense>
      <Hud building={building.data} />
      {panel}
    </main>
  );
}
