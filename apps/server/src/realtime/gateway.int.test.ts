import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  BUILDING_CONFIG,
  type ClientToServerEvents,
  type PresenceCountsEvent,
  type PresenceFloorEvent,
  type PresenceWelcomeEvent,
  type ServerToClientEvents,
  type WallStatusEvent,
  lockGrantSchema,
} from '@opengraffiti/shared';
import { type Socket, io } from 'socket.io-client';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type TestApp, cookieFor, createTestApp } from '../test/app.js';
import { createTestDatabase, createUser, createWall, resetDatabase } from '../test/db.js';

const db = createTestDatabase();
const WALL = 'B1-F00-Z01-W01';
type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function once<T>(socket: ClientSocket, event: keyof ServerToClientEvents): Promise<T> {
  return new Promise((resolve) => {
    socket.once(event, ((payload: T) => {
      resolve(payload);
    }) as never);
  });
}

describe('temps réel', () => {
  let t: TestApp;
  let url: string;
  const sockets: ClientSocket[] = [];

  function connect(headers: Record<string, string> = {}): ClientSocket {
    const socket: ClientSocket = io(url, {
      path: '/socket.io',
      transports: ['websocket'],
      extraHeaders: { origin: t.env.WEB_ORIGIN, ...headers },
      reconnection: false,
    });
    sockets.push(socket);
    return socket;
  }

  function connected(socket: ClientSocket): Promise<void> {
    return new Promise((resolve, reject) => {
      socket.once('connect', () => {
        resolve();
      });
      socket.once('connect_error', reject);
    });
  }

  beforeEach(async () => {
    await resetDatabase(db);
    // Le temps réel suit le bâtiment principal (slug de BUILDING_CONFIG).
    await createWall(db, WALL, BUILDING_CONFIG.slug);
    t = await createTestApp(db);
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    url = `http://127.0.0.1:${String((t.app.server.address() as AddressInfo).port)}`;
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.disconnect();
    await t.app.close();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  it('refuse une connexion venant d’une autre origine', async () => {
    const socket = connect({ origin: 'https://site-malveillant.example' });
    await expect(connected(socket)).rejects.toThrow(/Origine refusée/);
  });

  it('diffuse en direct la réservation d’un mur aux visiteurs de l’étage', async () => {
    const visitor = connect();
    await connected(visitor);
    visitor.emit('floor:join', { floorIndex: 0 });
    await new Promise((resolve) => setTimeout(resolve, 100));

    const status = once<WallStatusEvent>(visitor, 'wall:status');
    const alice = await cookieFor(t, (await createUser(db, 'alice', { verified: true })).id);
    await t.request('POST', `/api/v1/walls/${WALL}/lock`, { editSessionId: randomUUID() }, alice);

    expect(await status).toMatchObject({
      wallCode: WALL,
      status: 'in_progress',
      lockedBy: { pseudo: 'alice' },
    });
  });

  it('accepte les heartbeats par socket et prévient l’onglet dépossédé', async () => {
    const user = await createUser(db, 'alice', { verified: true });
    const cookie = await cookieFor(t, user.id);
    const tabA = randomUUID();
    const grant = lockGrantSchema.parse(
      (
        await t.request('POST', `/api/v1/walls/${WALL}/lock`, { editSessionId: tabA }, cookie)
      ).json(),
    );

    const editor = connect({ cookie });
    await connected(editor);
    const ack = await editor.emitWithAck('lock:heartbeat', {
      wallCode: WALL,
      token: grant.token,
      editSessionId: tabA,
    });
    expect(ack.ok).toBe(true);

    // Un second heartbeat immédiat dépasse la limite (1 toutes les 10 s).
    const limited = await editor.emitWithAck('lock:heartbeat', {
      wallCode: WALL,
      token: grant.token,
      editSessionId: tabA,
    });
    expect(limited).toMatchObject({ ok: false, code: 'RATE_LIMITED' });

    const revoked = once(editor, 'lock:revoked');
    await t.request(
      'POST',
      `/api/v1/walls/${WALL}/lock/takeover`,
      { editSessionId: randomUUID() },
      cookie,
    );
    expect(await revoked).toEqual({ wallCode: WALL, reason: 'takeover' });
  });

  it('refuse les heartbeats d’un visiteur anonyme', async () => {
    const anonymous = connect();
    await connected(anonymous);
    const ack = await anonymous.emitWithAck('lock:heartbeat', {
      wallCode: WALL,
      token: 'a'.repeat(43),
      editSessionId: randomUUID(),
    });
    expect(ack).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
  });

  it('montre la position des autres visiteurs de l’étage, avec leur pseudo', async () => {
    const cookie = await cookieFor(t, (await createUser(db, 'alice', { verified: true })).id);
    const walker = connect({ cookie });
    const welcome = once<PresenceWelcomeEvent>(walker, 'presence:welcome');
    await connected(walker);
    const { id } = await welcome;

    const watcher = connect();
    await connected(watcher);
    const empty = once<PresenceFloorEvent>(watcher, 'presence:floor');
    watcher.emit('floor:join', { floorIndex: 0 });
    expect(await empty).toEqual({ floorIndex: 0, people: [] });

    const seen = new Promise<PresenceFloorEvent>((resolve) => {
      watcher.on('presence:floor', (event) => {
        if (event.people.length > 0) resolve(event);
      });
    });
    walker.emit('presence:update', { floorIndex: 0, x: 3, y: 0, z: -2, yaw: 1, visible: true });
    // Une position hors limites est ignorée.
    walker.emit('presence:update', { floorIndex: 0, x: 1e9, y: 0, z: 0, yaw: 0, visible: true });
    expect(await seen).toEqual({
      floorIndex: 0,
      people: [{ id, pseudo: 'alice', x: 3, y: 0, z: -2, yaw: 1 }],
    });

    const gone = new Promise<PresenceFloorEvent>((resolve) => {
      watcher.on('presence:floor', (event) => {
        if (event.people.length === 0) resolve(event);
      });
    });
    walker.disconnect();
    expect((await gone).people).toEqual([]);

    // Un nouvel arrivant reçoit tout de suite les compteurs du bâtiment.
    const late = connect();
    const counts = once<PresenceCountsEvent>(late, 'presence:counts');
    await connected(late);
    expect(await counts).toEqual({ total: 0, floors: {} });
  });
});
