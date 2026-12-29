import { NextRequest } from 'next/server';
import { proxyToBackend } from '@/lib/api/proxy-helper';

// Seguimiento de la ejecución de proyectos (Innovasuyu). El backend exige admin o superadmin.
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return proxyToBackend(req, `/api/seguimiento/${encodeURIComponent(slug)}`);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = await req.json().catch(() => ({}));
  return proxyToBackend(req, `/api/seguimiento/${encodeURIComponent(slug)}`, { method: 'PUT', body, timeoutMs: 15000 });
}
