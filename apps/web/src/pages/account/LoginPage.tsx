import { loginBodySchema } from '@opengraffiti/shared';
import { type SubmitEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useLogin } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { fieldErrors } from '../../lib/form-errors';
import { safeRedirect } from '../../lib/redirect';
import { AuthCard, Button, FormAlert, TextField } from '../../ui/forms';

export function LoginPage() {
  const login = useLogin();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = loginBodySchema.safeParse({
      login: data.get('login'),
      password: data.get('password'),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    login.mutate(parsed.data, {
      onSuccess: () => {
        void navigate(safeRedirect(params.get('retour')));
      },
    });
  };

  return (
    <AuthCard title="Connexion">
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        {login.isError && <FormAlert tone="error">{errorMessage(login.error)}</FormAlert>}
        <TextField
          label="Pseudo ou email"
          name="login"
          autoComplete="username"
          error={errors.login}
        />
        <TextField
          label="Mot de passe"
          name="password"
          type="password"
          autoComplete="current-password"
          error={errors.password}
        />
        <Button type="submit" disabled={login.isPending}>
          {login.isPending ? 'Connexion…' : 'Se connecter'}
        </Button>
      </form>
      <div className="mt-6 flex flex-col gap-2 text-sm text-concrete-400">
        <Link to="/mot-de-passe-oublie" className="hover:text-neon-cyan">
          Mot de passe oublié ?
        </Link>
        <p>
          Pas encore de compte ?{' '}
          <Link
            to="/inscription"
            className="text-neon-cyan underline underline-offset-2 hover:no-underline"
          >
            Inscris-toi
          </Link>
        </p>
      </div>
    </AuthCard>
  );
}
