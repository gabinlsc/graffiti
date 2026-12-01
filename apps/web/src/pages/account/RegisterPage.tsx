import { PASSWORD_MIN, PSEUDO_MAX, PSEUDO_MIN, registerBodySchema } from '@opengraffiti/shared';
import { type SubmitEvent, useState } from 'react';
import { Link } from 'react-router';
import { useRegister } from '../../api/auth';
import { ApiRequestError, errorMessage } from '../../api/client';
import { fieldErrors } from '../../lib/form-errors';
import { AuthCard, Button, FormAlert, TextField } from '../../ui/forms';

/** Erreurs serveur rattachées à un champ précis du formulaire. */
const FIELD_OF_CODE: Record<string, string> = {
  PSEUDO_TAKEN: 'pseudo',
  EMAIL_TAKEN: 'email',
  WEAK_PASSWORD: 'password',
};

export function RegisterPage() {
  const register = useRegister();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = registerBodySchema.safeParse({
      pseudo: data.get('pseudo'),
      email: data.get('email'),
      password: data.get('password'),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    register.mutate(parsed.data, {
      onError: (error) => {
        const field = error instanceof ApiRequestError ? FIELD_OF_CODE[error.code] : undefined;
        if (field !== undefined) setErrors({ [field]: error.message });
      },
    });
  };

  if (register.isSuccess) {
    return (
      <AuthCard title="Bienvenue !">
        <div className="flex flex-col gap-4">
          <FormAlert tone="success">
            Ton compte est créé. On t’a envoyé un lien à <strong>{register.data.user.email}</strong>{' '}
            : clique dessus pour confirmer ton adresse et pouvoir peindre.
          </FormAlert>
          <Link to="/" className="text-center text-neon-cyan hover:underline">
            Aller au bâtiment
          </Link>
        </div>
      </AuthCard>
    );
  }

  const serverError =
    register.isError &&
    !(register.error instanceof ApiRequestError && register.error.code in FIELD_OF_CODE);

  return (
    <AuthCard title="Inscription">
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        {serverError && <FormAlert tone="error">{errorMessage(register.error)}</FormAlert>}
        <TextField
          label="Pseudo"
          name="pseudo"
          autoComplete="username"
          hint={`${String(PSEUDO_MIN)} à ${String(PSEUDO_MAX)} caractères : lettres, chiffres, « _ » et « - ».`}
          error={errors.pseudo}
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          error={errors.email}
        />
        <TextField
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete="new-password"
          hint={`Au moins ${String(PASSWORD_MIN)} caractères. Une phrase fonctionne très bien.`}
          error={errors.password}
        />
        <Button type="submit" disabled={register.isPending}>
          {register.isPending ? 'Création…' : 'Créer mon compte'}
        </Button>
      </form>
      <p className="mt-6 text-sm text-concrete-400">
        Déjà un compte ?{' '}
        <Link
          to="/connexion"
          className="text-neon-cyan underline underline-offset-2 hover:no-underline"
        >
          Connecte-toi
        </Link>
      </p>
    </AuthCard>
  );
}
