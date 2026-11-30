import { PASSWORD_MIN, emailTokenSchema, passwordSchema } from '@opengraffiti/shared';
import { type SubmitEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useResetPassword } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { AuthCard, Button, FormAlert, TextField } from '../../ui/forms';

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('jeton');
  const reset = useResetPassword();
  const [error, setError] = useState<string | undefined>();

  if (token === null || !emailTokenSchema.safeParse(token).success) {
    return (
      <AuthCard title="Nouveau mot de passe">
        <FormAlert tone="error">
          Ce lien est incomplet. Copie-le en entier depuis l’email.
        </FormAlert>
      </AuthCard>
    );
  }

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = data.get('password');
    if (password !== data.get('confirm')) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    reset.mutate({ token, password: parsed.data });
  };

  return (
    <AuthCard title="Nouveau mot de passe">
      {reset.isSuccess ? (
        <div className="flex flex-col gap-4">
          <FormAlert tone="success">
            Mot de passe changé. Par sécurité, toutes tes sessions ont été fermées.
          </FormAlert>
          <Link to="/connexion" className="text-center text-neon-cyan hover:underline">
            Se connecter
          </Link>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          {reset.isError && <FormAlert tone="error">{errorMessage(reset.error)}</FormAlert>}
          <TextField
            label="Nouveau mot de passe"
            name="password"
            type="password"
            autoComplete="new-password"
            hint={`Au moins ${String(PASSWORD_MIN)} caractères.`}
            error={error}
          />
          <TextField
            label="Confirmation"
            name="confirm"
            type="password"
            autoComplete="new-password"
          />
          <Button type="submit" disabled={reset.isPending}>
            {reset.isPending ? 'Enregistrement…' : 'Changer mon mot de passe'}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
