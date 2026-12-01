import { GRAFF_IMAGE_SIZES } from '@opengraffiti/shared';
import sharp from 'sharp';

export interface GraffImages {
  full: Buffer;
  medium: Buffer;
  thumb: Buffer;
}

/**
 * Trois images WebP (transparence conservée) à partir des pixels rendus par le serveur.
 * sharp ne recopie aucune métadonnée par défaut : les fichiers servis sont « propres ».
 */
export async function encodeGraff(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<GraffImages> {
  const source = () =>
    sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
      raw: { width, height, channels: 4 },
    });
  const resized = (max: number) =>
    source()
      .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82, alphaQuality: 90 })
      .toBuffer();
  const [full, medium, thumb] = await Promise.all([
    source().webp({ quality: 90, alphaQuality: 100 }).toBuffer(),
    resized(GRAFF_IMAGE_SIZES.medium),
    resized(GRAFF_IMAGE_SIZES.thumb),
  ]);
  return { full, medium, thumb };
}
