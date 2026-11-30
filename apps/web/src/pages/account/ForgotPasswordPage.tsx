import { forgotPasswordBodySchema } from '@opengraffiti/shared';
import { type SubmitEvent, useState } from 'react';
import { Link } from 'react-router';
import { useForgotPassword } from '../../api/auth';
import { errorMessage } from '../../api/client';
import { fieldErrors } from '../../lib/form-errors';
import { AuthCard, Button, FormAlert, TextField } from '../../ui/forms';

export function ForgotPasswordPage() {
  const forgot = useForgotPassword();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = forgotPasswordBodySchema.safeParse({
      email: new FormData(event.currentTarget).get('email'),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    forgot.mutate(parsed.data.email);
  };

  return (
    <AuthCard title="Mot de passe oublié">
      {forgot.isSuccess ? (
        <FormAlert tone="success">
          Si un compte existe avec cette adresse, un lien pour choisir un nouveau mot de passe vient
          d’y être envoyé. Il est valable 1 heure.
        </FormAlert>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          {forgot.isError && <FormAlert tone="error">{errorMessage(forgot.error)}</FormAlert>}
          <TextField
            label="Email du compte"
            name="email"
            type="email"
            autoComplete="email"
            error={errors.email}
          />
          <Button type="submit" disabled={forgot.isPending}>
            {forgot.isPending ? 'Envoi…' : 'Recevoir un lien'}
          </Button>
        </form>
      )}
      <Link to="/connexion" className="mt-6 block text-sm text-concrete-400 hover:text-neon-cyan">
        Retour à la connexion
      </Link>
    </AuthCard>
  );
}
