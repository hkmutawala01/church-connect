import { Suspense } from 'react';
import { LoginForm } from '@/components/login-form';

export const metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-[var(--cc-bg)]">
      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
