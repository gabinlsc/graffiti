import { emailTokenSchema } from '@opengraffiti/shared';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useVerifyEmail } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { AuthCard, FormAlert } from '../../ui/forms';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('jeton');
  const valid = emailTokenSchema.safeParse(token).success;
  const verify = useVerifyEmail();
  const { mutate } = verify;
  const sent = useRef(false);

  // Le lien ne sert qu'une fois : on garantit un seul envoi, même en double rendu de développement.
  useEffect(() => {
    if (!valid || token === null || sent.current) return;
    sent.current = true;
    mutate(token);
  }, [valid, token, mutate]);

  return (
    <AuthCard title="Confirmation de l’email">
      <div className="flex flex-col gap-4">
        {!valid && (
          <FormAlert tone="error">
            Ce lien est incomplet. Copie-le en entier depuis l’email.
          </FormAlert>
        )}
        {valid && verify.isPending && <p className="text-concrete-400">Vérification en cours…</p>}
        {verify.isError && <FormAlert tone="error">{errorMessage(verify.error)}</FormAlert>}
        {verify.isSuccess && (
          <FormAlert tone="success">
            C’est confirmé ! Tu peux maintenant peindre les murs du bâtiment.
          </FormAlert>
        )}
        <Link to="/" className="text-center text-neon-cyan hover:underline">
          Retour au bâtiment
        </Link>
      </div>
    </AuthCard>
  );
}
