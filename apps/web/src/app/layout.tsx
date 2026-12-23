import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Church Connect',
    template: '%s · Church Connect',
  },
  description:
    'Open-source church management and digital ministry platform — membership, attendance, giving, pastoral care and discipleship for every church.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
