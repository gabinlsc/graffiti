import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="font-tag text-5xl text-neon-yellow">Mur introuvable</h1>
      <p className="text-concrete-100/80">
        Cette page n’existe pas, ou elle a été recouverte depuis.
      </p>
      <Link to="/" className="text-neon-cyan hover:underline">
        Retour à l’entrée
      </Link>
    </main>
  );
}
