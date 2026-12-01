import { type GraffCard, floorName } from '@opengraffiti/shared';
import { Link } from 'react-router';

/** Grille de graffs (exploration, profil) : vignette, titre, auteur, étage, j'aime. */
export function GraffCards({
  graffs,
  showAuthor = true,
}: {
  graffs: GraffCard[];
  showAuthor?: boolean;
}) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {graffs.map((g) => (
        <li key={g.id}>
          <Link
            to={`/mur/${g.wallCode}`}
            className="group block overflow-hidden rounded-xl border border-concrete-700 bg-concrete-900 hover:border-neon-cyan"
          >
            <img
              src={g.medium}
              alt=""
              loading="lazy"
              className="aspect-[4/3] w-full bg-concrete-700 object-contain"
            />
            <div className="p-2 text-sm">
              <p className="truncate font-semibold group-hover:text-neon-cyan">
                {g.title ?? 'Sans titre'}
              </p>
              <p className="truncate text-xs text-concrete-400">
                {showAuthor && `${g.author.pseudo} · `}
                {floorName(g.floorIndex)} · ❤ {g.likeCount}
              </p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
