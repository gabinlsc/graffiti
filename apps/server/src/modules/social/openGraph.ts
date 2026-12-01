import { readFile } from 'node:fs/promises';
import { APP_NAME, WALL_CODE_PATTERN, floorName } from '@opengraffiti/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../db/prisma.js';

function escapeAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export interface OpenGraphDeps {
  db: Database;
  /** `index.html` du front compilé. */
  indexPath: string;
  /** Origine publique du site (liens absolus attendus par les réseaux sociaux). */
  publicOrigin: string;
  mediaBaseUrl: string;
}

/** Balises de partage d'un mur, publié ou non. */
export async function wallMetaTags(
  deps: Pick<OpenGraphDeps, 'db' | 'publicOrigin' | 'mediaBaseUrl'>,
  code: string,
): Promise<string | null> {
  const wall = await deps.db.wall.findUnique({
    where: { code },
    include: {
      currentVersion: { include: { author: { select: { pseudo: true } } } },
      zone: { select: { floor: { select: { index: true } } } },
    },
  });
  if (wall === null) return null;
  const version =
    wall.currentVersion !== null && !wall.currentVersion.hidden ? wall.currentVersion : null;
  const where = floorName(wall.zone.floor.index);
  const title =
    version === null
      ? `Mur libre ${code} — ${APP_NAME}`
      : `${version.title ?? 'Sans titre'} par ${version.author.pseudo} — ${APP_NAME}`;
  const description =
    version?.description ??
    (version === null
      ? `Un mur encore vierge au ${where} du bâtiment. Réserve-le et peins-le.`
      : `Graff peint au ${where} du bâtiment ${APP_NAME}.`);
  const url = `${deps.publicOrigin}/mur/${code}`;
  const tags = [
    ['og:type', 'article'],
    ['og:site_name', APP_NAME],
    ['og:title', title],
    ['og:description', description],
    ['og:url', url],
    ['twitter:card', version === null ? 'summary' : 'summary_large_image'],
  ];
  if (version !== null) {
    const image = `${deps.publicOrigin}${deps.mediaBaseUrl}/${version.mediumKey}`;
    tags.push(['og:image', image], ['og:image:alt', title]);
  }
  return [
    `<title>${escapeAttr(title)}</title>`,
    `<meta name="description" content="${escapeAttr(description)}" />`,
    `<link rel="canonical" href="${escapeAttr(url)}" />`,
    ...tags.map(
      ([property, content]) =>
        `<meta property="${property ?? ''}" content="${escapeAttr(content ?? '')}" />`,
    ),
  ].join('\n    ');
}

/**
 * Pré-rendu des métadonnées de partage : `/mur/:code` renvoie l'application habituelle, avec
 * dans son en-tête le titre, la description et l'image du graff (aperçus de liens).
 * En production, Nginx envoie `/mur/` vers cette route ; en développement, Vite sert la page.
 */
export function registerOpenGraph(app: FastifyInstance, deps: OpenGraphDeps): void {
  let template: Promise<string> | null = null;
  app.get('/mur/:code', async (request, reply) => {
    template ??= readFile(deps.indexPath, 'utf8');
    const html = await template;
    const { code } = request.params as { code: string };
    const meta = WALL_CODE_PATTERN.test(code) ? await wallMetaTags(deps, code) : null;
    const page =
      meta === null
        ? html
        : html.replace(/<title>[\s\S]*?<\/title>/, '').replace('</head>', `    ${meta}\n  </head>`);
    return reply
      .header('content-type', 'text/html; charset=utf-8')
      .header('cache-control', 'public, max-age=60')
      .send(page);
  });
}
