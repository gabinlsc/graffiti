-- Développement local uniquement : `prisma migrate dev` crée une base fantôme temporaire
-- pour détecter les dérives de schéma, ce qui exige le droit de créer des bases.
GRANT ALL PRIVILEGES ON *.* TO 'opengraffiti'@'%';
FLUSH PRIVILEGES;
