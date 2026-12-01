/**
 * Teintes de bombes d'une marque fictive, aux noms originaux, regroupées par familles.
 * 12 familles de 10 teintes : 120 couleurs.
 */
export interface PaletteColor {
  name: string;
  hex: string;
}

export interface PaletteFamily {
  name: string;
  colors: PaletteColor[];
}

const family = (name: string, entries: [string, string][]): PaletteFamily => ({
  name,
  colors: entries.map(([colorName, hex]) => ({ name: colorName, hex })),
});

export const PALETTE: PaletteFamily[] = [
  family('Blancs et gris', [
    ['Blanc Craie', '#f4f2ec'],
    ['Blanc Néon', '#ffffff'],
    ['Gris Brume', '#d4d3cf'],
    ['Gris Quai', '#b0afab'],
    ['Gris Ciment', '#8d8d93'],
    ['Gris Ardoise', '#6b6e73'],
    ['Gris Rail', '#55575b'],
    ['Gris Bitume', '#3f4044'],
    ['Gris Tunnel', '#2b2c30'],
    ['Gris Nuit', '#1c1c20'],
  ]),
  family('Noirs', [
    ['Noir Béton', '#0e0e10'],
    ['Noir Charbon', '#151515'],
    ['Noir Encre', '#10131c'],
    ['Noir Suie', '#1a1714'],
    ['Noir Pneu', '#121212'],
    ['Noir Corbeau', '#0b0d12'],
    ['Noir Fumée', '#232325'],
    ['Noir Aubergine', '#1b1220'],
    ['Noir Forêt', '#0f1a13'],
    ['Noir Abysse', '#06121a'],
  ]),
  family('Rouges', [
    ['Rouge Kop', '#d7262b'],
    ['Rouge Feu', '#f2301e'],
    ['Rouge Brique', '#a7372a'],
    ['Rouge Cerise', '#c4122f'],
    ['Rouge Sirène', '#ff3b3b'],
    ['Rouge Bordeaux', '#6e1423'],
    ['Rouge Grenat', '#8a1c2b'],
    ['Rouge Piment', '#e0352b'],
    ['Rouge Rouille', '#9c3d1f'],
    ['Rouge Tomette', '#b5513a'],
  ]),
  family('Oranges', [
    ['Orange Chantier', '#ff7a00'],
    ['Orange Balise', '#ff5f1f'],
    ['Orange Mandarine', '#ff9a2e'],
    ['Orange Cuivre', '#c8662b'],
    ['Orange Abricot', '#f6a45c'],
    ['Orange Cône', '#ff6b35'],
    ['Orange Safran', '#f08a24'],
    ['Orange Terre Cuite', '#c25b39'],
    ['Orange Pêche', '#ffb38a'],
    ['Orange Ambre', '#e88b1a'],
  ]),
  family('Jaunes', [
    ['Jaune Signal', '#ffd400'],
    ['Jaune Taxi', '#ffc20e'],
    ['Jaune Citron', '#f7e51b'],
    ['Jaune Moutarde', '#c9a227'],
    ['Jaune Paille', '#eed98a'],
    ['Jaune Soleil', '#ffcf3d'],
    ['Jaune Ocre', '#c88f2a'],
    ['Jaune Banane', '#f9e07a'],
    ['Jaune Vanille', '#f4e6b4'],
    ['Jaune Miel', '#d9a441'],
  ]),
  family('Verts', [
    ['Vert Friche', '#4c8c2b'],
    ['Vert Lichen', '#8fae5a'],
    ['Vert Bouteille', '#0f5132'],
    ['Vert Menthe', '#5fd3a1'],
    ['Vert Olive', '#6b6d2b'],
    ['Vert Kaki', '#7a7a4a'],
    ['Vert Sapin', '#1f4d36'],
    ['Vert Pomme', '#86c232'],
    ['Vert Canal', '#2f7a6d'],
    ['Vert Mousse', '#5b6e3a'],
  ]),
  family('Bleus', [
    ['Bleu Rade', '#1f4fa3'],
    ['Bleu Nuit', '#14213d'],
    ['Bleu Cobalt', '#0047ab'],
    ['Bleu Piscine', '#2bb3d9'],
    ['Bleu Ciel', '#7cc4f0'],
    ['Bleu Marine', '#1b2a4a'],
    ['Bleu Acier', '#4a6b8a'],
    ['Bleu Glacier', '#b8e1f2'],
    ['Bleu Électrique', '#2f6bff'],
    ['Bleu Pétrole', '#1f5568'],
  ]),
  family('Violets', [
    ['Violet Prune', '#5b2a6e'],
    ['Violet Lilas', '#b39ddb'],
    ['Violet Améthyste', '#7e4fa8'],
    ['Violet Indigo', '#3d2f8f'],
    ['Violet Mauve', '#9c6fa8'],
    ['Violet Glycine', '#c9a7e8'],
    ['Violet Raisin', '#4a1e5c'],
    ['Violet Orage', '#5a4e7a'],
    ['Violet Parme', '#a77bca'],
    ['Violet Royal', '#5e35b1'],
  ]),
  family('Roses', [
    ['Rose Bonbon', '#ff6fb5'],
    ['Rose Poudre', '#f4c2c2'],
    ['Rose Fuchsia', '#e0218a'],
    ['Rose Saumon', '#fa8072'],
    ['Rose Framboise', '#c72c64'],
    ['Rose Corail', '#ff7f6e'],
    ['Rose Dragée', '#f7b3d1'],
    ['Rose Pivoine', '#d64f8a'],
    ['Rose Chewing-gum', '#ff8fcf'],
    ['Rose Grenadine', '#e8456b'],
  ]),
  family('Bruns', [
    ['Brun Carton', '#a67b4f'],
    ['Brun Café', '#4b3123'],
    ['Brun Châtaigne', '#6b3f22'],
    ['Brun Sable', '#c8a878'],
    ['Brun Cuir', '#8b5a2b'],
    ['Brun Caramel', '#b5733d'],
    ['Brun Tabac', '#6f4e37'],
    ['Brun Noisette', '#9a6b42'],
    ['Brun Glaise', '#7d5a44'],
    ['Brun Cacao', '#3e2a20'],
  ]),
  family('Fluos', [
    ['Fluo Cyan', '#22e3f0'],
    ['Fluo Magenta', '#ff2bd6'],
    ['Fluo Jaune', '#e6ff00'],
    ['Fluo Vert', '#39ff14'],
    ['Fluo Orange', '#ff8c1a'],
    ['Fluo Rose', '#ff4fa3'],
    ['Fluo Rouge', '#ff3131'],
    ['Fluo Bleu', '#1f8fff'],
    ['Fluo Violet', '#b026ff'],
    ['Fluo Citron', '#ccff33'],
  ]),
  family('Métallisés', [
    ['Chrome Lune', '#c9ccd1'],
    ['Argent Rail', '#a8adb3'],
    ['Or Vieilli', '#b8973a'],
    ['Or Clinquant', '#d4af37'],
    ['Bronze Statue', '#8c6b3e'],
    ['Cuivre Gouttière', '#b06b3a'],
    ['Acier Bleui', '#5f7385'],
    ['Étain', '#8d9196'],
    ['Laiton', '#b5a642'],
    ['Graphite', '#4a4d52'],
  ]),
];

export const ALL_COLORS: PaletteColor[] = PALETTE.flatMap((f) => f.colors);
