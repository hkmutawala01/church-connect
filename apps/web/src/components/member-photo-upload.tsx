'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@church-connect/ui';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BYTES = 5 * 1024 * 1024;

export function MemberPhotoUpload({
  memberId,
  hasPhoto,
}: {
  memberId: string;
  hasPhoto: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function uploadWithRefresh(url: string, init: RequestInit): Promise<Response> {
    const res = await fetch(url, { ...init, credentials: 'include' });
    if (res.status !== 401) return res;
    const refresh = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!refresh.ok) return res;
    return fetch(url, { ...init, credentials: 'include' });
  }

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Please choose a JPEG, PNG, WebP, or GIF image.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('Image must be 5 MB or smaller.');
      return;
    }

    setBusy(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await uploadWithRefresh(`/api/v1/members/${memberId}/photo`, {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? 'Upload failed.');
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto() {
    if (!window.confirm('Remove this profile photo?')) return;
    setBusy(true);
    setError(null);
    try {
      const res = await uploadWithRefresh(`/api/v1/members/${memberId}/photo`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? 'Could not remove photo.');
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove photo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={handleFile}
        className="hidden"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />}
          {hasPhoto ? 'Change photo' : 'Upload photo'}
        </Button>
        {hasPhoto ? (
          <Button
            size="sm"
            variant="outline"
            type="button"
            disabled={busy}
            onClick={removePhoto}
            title="Remove photo"
          >
            <Trash2 size={13} className="text-[var(--cc-danger)]" />
          </Button>
        ) : null}
      </div>
      {error ? <p role="alert" className="text-xs text-[var(--cc-danger)]">{error}</p> : null}
    </div>
  );
}
