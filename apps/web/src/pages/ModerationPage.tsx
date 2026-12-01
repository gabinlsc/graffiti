import {
  type AuditEntry,
  type MeUser,
  type ModeratedUser,
  type ModerationItem,
  PERMANENT_BAN_UNTIL,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  ROLES,
  type Role,
} from '@opengraffiti/shared';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useMe } from '../api/auth';
import { errorMessage } from '../api/client';
import {
  useAuditLog,
  useDecision,
  useModerationQueue,
  useModeratedUsers,
  useUserAction,
} from '../api/moderation';
import { Button, FormAlert } from '../ui/forms';

const INPUT = 'rounded-lg border border-concrete-700 bg-concrete-900 px-3 py-2 text-sm';

const ROLE_LABELS: Record<Role, string> = {
  USER: 'Graffeur',
  MODERATOR: 'Modérateur',
  ADMIN: 'Administrateur',
};

const BAN_DURATIONS: [string, number | null][] = [
  ['1 jour', 1],
  ['7 jours', 7],
  ['30 jours', 30],
  ['1 an', 365],
  ['Définitive', null],
];

const AUDIT_LABELS: Record<string, string> = {
  'graff.auto_hide': 'Masquage automatique',
  'graff.hide': 'Graff masqué',
  'graff.restore': 'Graff rétabli',
  'user.ban': 'Compte suspendu',
  'user.unban': 'Suspension levée',
  'user.role.set': 'Rôle modifié',
  'lock.force_release': 'Verrou libéré de force',
};

function date(iso: string): string {
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Note obligatoire et bouton d'action, partagés par toutes les décisions. */
function NoteAction({
  label,
  pending,
  onSubmit,
  tone = 'primary',
}: {
  label: string;
  pending: boolean;
  onSubmit: (note: string) => void;
  tone?: 'primary' | 'ghost';
}) {
  const [note, setNote] = useState('');
  const id = useId();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(note.trim());
      }}
    >
      <label htmlFor={id} className="sr-only">
        Motif ({label})
      </label>
      <input
        id={id}
        value={note}
        maxLength={500}
        placeholder="Motif (inscrit au journal)"
        onChange={(event) => {
          setNote(event.target.value);
        }}
        className={`${INPUT} min-w-0 flex-1`}
      />
      <Button type="submit" variant={tone} disabled={pending || note.trim().length < 3}>
        {label}
      </Button>
    </form>
  );
}

function QueueItem({ item }: { item: ModerationItem }) {
  const decision = useDecision();
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-concrete-700 p-4 sm:flex-row">
      <img
        src={item.medium}
        alt={`${item.title ?? 'Graff sans titre'} par ${item.author.pseudo}`}
        className="w-full rounded-lg border border-concrete-700 object-cover sm:w-56"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="font-semibold">{item.title ?? 'Sans titre'}</h3>
          <span className="text-concrete-400">
            par{' '}
            <Link to={`/graffeur/${item.author.pseudo}`} className="text-neon-cyan hover:underline">
              {item.author.pseudo}
            </Link>{' '}
            ·{' '}
            <Link to={`/mur/${item.wallCode}`} className="font-mono hover:underline">
              {item.wallCode}
            </Link>
          </span>
          {item.hidden && (
            <span className="rounded bg-neon-yellow px-1.5 text-xs font-semibold text-concrete-950">
              Masqué
            </span>
          )}
        </div>
        <p>
          {item.reportCount} signalement{item.reportCount > 1 ? 's' : ''} depuis le{' '}
          {date(item.firstReportedAt)} :{' '}
          {REPORT_REASONS.filter((reason) => item.reasons[reason] !== undefined)
            .map((reason) => `${REPORT_REASON_LABELS[reason]} (${String(item.reasons[reason])})`)
            .join(', ')}
        </p>
        {item.comments.length > 0 && (
          <ul className="flex flex-col gap-1 border-l-2 border-concrete-700 pl-3 text-concrete-400">
            {item.comments.map((comment, index) => (
              <li key={index}>« {comment} »</li>
            ))}
          </ul>
        )}
        <NoteAction
          label={item.hidden ? 'Confirmer le masquage' : 'Masquer'}
          pending={decision.isPending}
          onSubmit={(note) => {
            decision.mutate({ versionId: item.versionId, action: 'hide', note });
          }}
        />
        <NoteAction
          label={item.hidden ? 'Rétablir' : 'Rejeter les signalements'}
          tone="ghost"
          pending={decision.isPending}
          onSubmit={(note) => {
            decision.mutate({ versionId: item.versionId, action: 'restore', note });
          }}
        />
        {decision.isError && <FormAlert tone="error">{errorMessage(decision.error)}</FormAlert>}
      </div>
    </li>
  );
}

function ReportQueue() {
  const queue = useModerationQueue();
  if (queue.isPending) return <p className="text-concrete-400">Chargement…</p>;
  if (queue.isError) return <FormAlert tone="error">{errorMessage(queue.error)}</FormAlert>;
  if (queue.data.items.length === 0)
    return (
      <p className="text-concrete-400">Aucun signalement en attente. Le quartier est calme.</p>
    );
  return (
    <ul className="flex flex-col gap-4">
      {queue.data.items.map((item) => (
        <QueueItem key={item.versionId} item={item} />
      ))}
    </ul>
  );
}

function banLabel(user: ModeratedUser): string | null {
  if (user.bannedUntil === null || new Date(user.bannedUntil) <= new Date()) return null;
  return user.bannedUntil === PERMANENT_BAN_UNTIL
    ? 'Suspendu définitivement'
    : `Suspendu jusqu’au ${new Date(user.bannedUntil).toLocaleDateString('fr-FR', { dateStyle: 'long' })}`;
}

function UserRow({ user, me }: { user: ModeratedUser; me: MeUser }) {
  const action = useUserAction();
  const [days, setDays] = useState<number | null>(7);
  const [role, setRole] = useState<Role>(user.role);
  const banned = banLabel(user);
  const rank = (r: Role) => ROLES.indexOf(r);
  const canSanction = user.pseudo !== me.pseudo && rank(user.role) < rank(me.role);
  const durationId = useId();
  const roleId = useId();
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-concrete-700 p-4 text-sm">
      <div className="flex flex-wrap items-baseline gap-2">
        <Link
          to={`/graffeur/${user.pseudo}`}
          className="font-semibold text-neon-cyan hover:underline"
        >
          {user.pseudo}
        </Link>
        <span className="text-concrete-400">
          {ROLE_LABELS[user.role]} · inscrit le{' '}
          {new Date(user.createdAt).toLocaleDateString('fr-FR')} · {user.publishedCount} graff
          {user.publishedCount > 1 ? 's' : ''}
          {user.hiddenCount > 0 &&
            `, dont ${String(user.hiddenCount)} masqué${user.hiddenCount > 1 ? 's' : ''}`}
        </span>
      </div>
      {banned !== null && (
        <p className="text-neon-yellow">
          {banned}
          {user.banReason !== null && ` — ${user.banReason}`}
        </p>
      )}
      {canSanction &&
        (banned === null ? (
          <div className="flex flex-col gap-2">
            <label htmlFor={durationId} className="text-concrete-400">
              Durée de la suspension
            </label>
            <select
              id={durationId}
              value={days === null ? 'permanent' : String(days)}
              onChange={(event) => {
                setDays(event.target.value === 'permanent' ? null : Number(event.target.value));
              }}
              className={INPUT}
            >
              {BAN_DURATIONS.map(([label, value]) => (
                <option key={label} value={value === null ? 'permanent' : String(value)}>
                  {label}
                </option>
              ))}
            </select>
            <NoteAction
              label="Suspendre"
              pending={action.isPending}
              onSubmit={(reason) => {
                action.mutate({ kind: 'ban', pseudo: user.pseudo, days, reason });
              }}
            />
          </div>
        ) : (
          <NoteAction
            label="Lever la suspension"
            tone="ghost"
            pending={action.isPending}
            onSubmit={(note) => {
              action.mutate({ kind: 'unban', pseudo: user.pseudo, note });
            }}
          />
        ))}
      {me.role === 'ADMIN' && user.pseudo !== me.pseudo && (
        <div className="flex flex-col gap-2">
          <label htmlFor={roleId} className="text-concrete-400">
            Rôle
          </label>
          <select
            id={roleId}
            value={role}
            onChange={(event) => {
              setRole(event.target.value as Role);
            }}
            className={INPUT}
          >
            {ROLES.map((value) => (
              <option key={value} value={value}>
                {ROLE_LABELS[value]}
              </option>
            ))}
          </select>
          {role !== user.role && (
            <NoteAction
              label="Changer le rôle"
              pending={action.isPending}
              onSubmit={(note) => {
                action.mutate({ kind: 'role', pseudo: user.pseudo, role, note });
              }}
            />
          )}
        </div>
      )}
      {action.isError && <FormAlert tone="error">{errorMessage(action.error)}</FormAlert>}
    </li>
  );
}

function Accounts({ me }: { me: MeUser }) {
  const [query, setQuery] = useState('');
  const users = useModeratedUsers(query.trim());
  const id = useId();
  return (
    <div className="flex flex-col gap-4">
      <label htmlFor={id} className="text-sm text-concrete-400">
        Rechercher un pseudo (vide : comptes suspendus et équipe)
      </label>
      <input
        id={id}
        type="search"
        value={query}
        maxLength={20}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        className={INPUT}
      />
      {users.isError && <FormAlert tone="error">{errorMessage(users.error)}</FormAlert>}
      {users.data?.users.length === 0 && <p className="text-concrete-400">Aucun compte trouvé.</p>}
      <ul className="flex flex-col gap-3">
        {users.data?.users.map((user) => (
          <UserRow key={user.pseudo} user={user} me={me} />
        ))}
      </ul>
    </div>
  );
}

function AuditRow({ entry }: { entry: AuditEntry }) {
  const details = Object.entries(entry.payload)
    .map(([key, value]) => `${key} : ${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(' · ');
  return (
    <tr className="border-t border-concrete-800 align-top">
      <td className="py-2 pr-3 whitespace-nowrap text-concrete-400">{date(entry.createdAt)}</td>
      <td className="py-2 pr-3">{AUDIT_LABELS[entry.action] ?? entry.action}</td>
      <td className="py-2 pr-3">{entry.actor?.pseudo ?? 'Système'}</td>
      <td className="py-2 pr-3 font-mono text-xs">{entry.target}</td>
      <td className="py-2 text-concrete-400">{details}</td>
    </tr>
  );
}

function Audit() {
  const [action, setAction] = useState('');
  const log = useAuditLog(action);
  const id = useId();
  return (
    <div className="flex flex-col gap-4">
      <label htmlFor={id} className="text-sm text-concrete-400">
        Type d’action
      </label>
      <select
        id={id}
        value={action}
        onChange={(event) => {
          setAction(event.target.value);
        }}
        className={INPUT}
      >
        <option value="">Toutes</option>
        <option value="graff">Graffs</option>
        <option value="user">Comptes</option>
        <option value="lock">Verrous</option>
      </select>
      {log.isError && <FormAlert tone="error">{errorMessage(log.error)}</FormAlert>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-concrete-400">
            <tr>
              <th className="pb-2 font-normal">Date</th>
              <th className="pb-2 font-normal">Action</th>
              <th className="pb-2 font-normal">Par</th>
              <th className="pb-2 font-normal">Cible</th>
              <th className="pb-2 font-normal">Détails</th>
            </tr>
          </thead>
          <tbody>
            {log.data?.pages.flatMap((page) =>
              page.entries.map((entry) => <AuditRow key={entry.id} entry={entry} />),
            )}
          </tbody>
        </table>
      </div>
      {log.hasNextPage && (
        <Button
          variant="ghost"
          disabled={log.isFetchingNextPage}
          onClick={() => {
            void log.fetchNextPage();
          }}
        >
          Plus ancien
        </Button>
      )}
    </div>
  );
}

type Tab = 'reports' | 'accounts' | 'audit';

export function ModerationPage() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>('reports');

  if (me.isPending) return <main className="flex-1 p-8 text-concrete-400">Chargement…</main>;
  const user = me.data ?? null;
  if (user?.role !== 'MODERATOR' && user?.role !== 'ADMIN') {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        <FormAlert tone="error">Cette page est réservée à l’équipe de modération.</FormAlert>
      </main>
    );
  }

  const tabs: [Tab, string][] = [
    ['reports', 'Signalements'],
    ['accounts', 'Comptes'],
    ...(user.role === 'ADMIN' ? ([['audit', 'Journal']] as [Tab, string][]) : []),
  ];

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
      <h1 className="mb-6 font-tag text-4xl text-neon-cyan">Modération</h1>
      <div role="tablist" aria-label="Sections" className="mb-6 flex gap-2">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
            }}
            className="rounded-lg border border-concrete-700 px-3 py-1.5 text-sm hover:border-neon-cyan aria-selected:border-neon-cyan aria-selected:text-neon-cyan"
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'reports' && <ReportQueue />}
        {tab === 'accounts' && <Accounts me={user} />}
        {tab === 'audit' && <Audit />}
      </div>
    </main>
  );
}
