import { RegisterForm } from '@/components/register-form';

export const metadata = { title: 'Create account' };

export default function RegisterPage() {
  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-[var(--cc-bg)]">
      <RegisterForm />
    </div>
  );
}
