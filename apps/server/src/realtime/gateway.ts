import {
  BUILDING_CONFIG,
  type ClientToServerEvents,
  SOCKET_RATE_LIMITS,
  type ServerToClientEvents,
  type WallModeratedEvent,
  type WallPublishedEvent,
  WALL_CODE_PATTERN,
  editSessionIdSchema,
  lockTokenSchema,
} from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import type { Database } from '../db/prisma.js';
import type { User } from '../generated/prisma/client.js';
import type { Clock } from '../lib/clock.js';
import type { SessionService } from '../modules/auth/sessions.js';
import type { LockNotifier } from '../modules/locks/lock.notifier.js';
import type { LockService } from '../modules/locks/lock.service.js';
import { isBanned } from '../plugins/auth.js';
import { AppError } from '../plugins/errors.js';
import { SlidingWindowLimiter } from './rate-limiter.js';

interface SocketData {
  user: User | null;
}

type GatewaySocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

/** Un visiteur suit au plus quelques étages à la fois (le sien et ses voisins). */
const MAX_FLOOR_ROOMS = 4;

const floorPayload = z.object({ floorIndex: z.number().int().min(-10).max(200) });
const heartbeatPayload = z.object({
  wallCode: z.string().regex(WALL_CODE_PATTERN),
  token: lockTokenSchema,
  editSessionId: editSessionIdSchema,
});

export const rooms = {
  building: (buildingId: number) => `building:${String(buildingId)}`,
  floor: (buildingId: number, index: number) => `floor:${String(buildingId)}:${String(index)}`,
  edit: (editSessionId: string) => `edit:${editSessionId}`,
};

export interface RealtimeDeps {
  env: Env;
  db: Database;
  sessions: SessionService;
  clock: Clock;
}

/**
 * Passerelle Socket.IO. Authentifiée par le cookie de session au moment de la connexion,
 * avec la même vérification d'origine que l'API (une page d'un autre site ne peut pas
 * ouvrir de connexion au nom du visiteur).
 */
export class RealtimeGateway implements LockNotifier {
  readonly io: Server<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketData
  >;
  private readonly limiter = new SlidingWindowLimiter();
  private buildingId: number | null = null;
  private locks: LockService | null = null;

  /** `app` doit déjà avoir le plugin cookie (registerAuth) pour pouvoir lire le cookie de session. */
  constructor(
    private readonly app: FastifyInstance,
    private readonly deps: RealtimeDeps,
  ) {
    this.io = new Server(app.server, { path: '/socket.io', serveClient: false });
    const allowedOrigin = new URL(deps.env.WEB_ORIGIN).origin;

    this.io.use((socket, next) => {
      if (socket.handshake.headers.origin !== allowedOrigin) {
        next(new Error('Origine refusée.'));
        return;
      }
      void this.authenticate(socket.handshake.headers.cookie).then(
        (user) => {
          if (user !== null && isBanned(user, deps.clock())) {
            next(new Error('Compte suspendu.'));
            return;
          }
          socket.data.user = user;
          next();
        },
        () => {
          next(new Error('Authentification impossible.'));
        },
      );
    });

    this.io.on('connection', (socket) => {
      this.onConnection(socket);
    });
    app.addHook('onClose', async () => {
      await this.io.close();
    });
  }

  /** Branché après construction : le service de verrou dépend lui-même de cette passerelle. */
  attachLocks(locks: LockService): void {
    this.locks = locks;
  }

  private async authenticate(cookieHeader: string | undefined): Promise<User | null> {
    if (cookieHeader === undefined) return null;
    const token = this.app.parseCookie(cookieHeader)[this.deps.env.SESSION_COOKIE_NAME];
    if (token === undefined || token === '') return null;
    return (await this.deps.sessions.resolve(token))?.user ?? null;
  }

  private async mainBuildingId(): Promise<number | null> {
    if (this.buildingId === null) {
      const building = await this.deps.db.building.findUnique({
        where: { slug: BUILDING_CONFIG.slug },
      });
      this.buildingId = building?.id ?? null;
    }
    return this.buildingId;
  }

  private allowed(socket: GatewaySocket, event: keyof typeof SOCKET_RATE_LIMITS): boolean {
    const { max, windowMs } = SOCKET_RATE_LIMITS[event];
    return this.limiter.allow(`${socket.id}:${event}`, max, windowMs);
  }

  private onConnection(socket: GatewaySocket): void {
    void this.mainBuildingId().then((id) => {
      if (id !== null) void socket.join(rooms.building(id));
    });

    socket.on('floor:join', (payload) => {
      const parsed = floorPayload.safeParse(payload);
      if (!parsed.success || !this.allowed(socket, 'floor:join')) return;
      void this.mainBuildingId().then((id) => {
        if (id === null) return;
        const joined = [...socket.rooms].filter((room) => room.startsWith('floor:'));
        // Au-delà de la limite, on quitte les étages suivis depuis le plus longtemps.
        for (const room of joined.slice(0, Math.max(0, joined.length - MAX_FLOOR_ROOMS + 1))) {
          void socket.leave(room);
        }
        void socket.join(rooms.floor(id, parsed.data.floorIndex));
      });
    });

    socket.on('floor:leave', (payload) => {
      const parsed = floorPayload.safeParse(payload);
      if (!parsed.success || !this.allowed(socket, 'floor:leave') || this.buildingId === null)
        return;
      void socket.leave(rooms.floor(this.buildingId, parsed.data.floorIndex));
    });

    socket.on('lock:heartbeat', (payload, ack) => {
      if (typeof ack !== 'function') return;
      const user = socket.data.user;
      const parsed = heartbeatPayload.safeParse(payload);
      if (user === null) {
        ack({ ok: false, code: 'UNAUTHORIZED', message: 'Connecte-toi pour continuer.' });
        return;
      }
      if (!parsed.success) {
        ack({ ok: false, code: 'VALIDATION_FAILED', message: 'Requête invalide.' });
        return;
      }
      if (!this.allowed(socket, 'lock:heartbeat')) {
        ack({ ok: false, code: 'RATE_LIMITED', message: 'Trop de signaux de présence.' });
        return;
      }
      const locks = this.locks;
      if (locks === null) return;
      // L'onglet d'édition rejoint sa room : il y recevra une éventuelle révocation.
      void socket.join(rooms.edit(parsed.data.editSessionId));
      locks.heartbeat(user, parsed.data.wallCode, parsed.data.token).then(
        (data) => {
          ack({ ok: true, data });
        },
        (error: unknown) => {
          const known = error instanceof AppError;
          ack({
            ok: false,
            code: known ? error.code : 'INTERNAL_ERROR',
            message: known ? error.message : 'Erreur inattendue.',
          });
        },
      );
    });

    socket.on('disconnect', () => {
      this.limiter.forget(`${socket.id}:`);
    });
  }

  // ─── LockNotifier ─────────────────────────────────────────────────────────

  wallStatus: LockNotifier['wallStatus'] = (buildingId, event) => {
    this.io
      .to(rooms.floor(buildingId, event.floorIndex))
      .to(rooms.building(buildingId))
      .emit('wall:status', event);
  };

  lockRevoked: LockNotifier['lockRevoked'] = (editSessionId, event) => {
    this.io.to(rooms.edit(editSessionId)).emit('lock:revoked', event);
  };

  /** Publication : tout le bâtiment voit le graff apparaître. */
  wallPublished(buildingId: number, event: WallPublishedEvent): void {
    this.io.to(rooms.building(buildingId)).emit('wall:published', event);
  }

  /** Masquage ou rétablissement : les étages rechargent la texture du mur. */
  wallModerated(buildingId: number, event: WallModeratedEvent): void {
    this.io.to(rooms.building(buildingId)).emit('wall:moderated', event);
  }

  lockExpiring: LockNotifier['lockExpiring'] = (editSessionId, event) => {
    this.io.to(rooms.edit(editSessionId)).emit('lock:expiring', event);
  };
}
