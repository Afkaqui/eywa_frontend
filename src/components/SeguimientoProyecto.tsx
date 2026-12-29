"use client";

// Seguimiento de la ejecución del proyecto Innovasuyu (EINCUS-1-P-233-26):
// órdenes de servicio con sus entregables, conformidades, facturas y pagos; hitos
// del contrato; informes técnico-financieros (ITF) y datos generales.
// Solo superadmin (hoy: coordinador general y CTO). Todo se guarda como un documento por proyecto en el
// backend; si otra persona guardó antes, el backend responde 409 y se pide recargar.

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ClipboardList, Pencil, Save, X, Loader2, Plus, Trash2, CalendarClock,
  FileText, Flag, Building, Wallet, Landmark, AlertTriangle, RefreshCw,
} from 'lucide-react';

// ── Tipos del documento ──────────────────────────────────────────────────────
interface Proyecto {
  codigo: string; nombre: string; contrato: string; entidad: string; financiador: string;
  monto_total: number | null; rnr: number | null; cofinanciamiento: number | null;
  inicio: string; fin: string; nota: string;
}
interface EntregableOS {
  id: string; nombre: string; contenido: string; pct: number | null; monto: number | null; dia: number | null;
  recibido: string; conf_cto: string; conf_cgp: string; factura: string; fecha_factura: string;
  pagado: string; estado: string; nota: string;
}
interface Orden {
  id: string; codigo: string; tipo: string; servicio: string; proveedor: string;
  monto: number | null; fecha: string; plazo_dias: number | null; carpeta: string; nota: string;
  rubro_id?: string; // línea del presupuesto a la que se carga
  entregables: EntregableOS[];
}
interface ItemHito { id: string; nombre: string; estado: string; fecha: string; evidencia: string; nota: string }
interface Hito {
  id: string; nombre: string; periodo: string; pct: number | null; monto_rnr: number | null;
  fecha_limite: string; estado: string; entregables: ItemHito[]; indicadores?: string;
}
interface Informe { id: string; nombre: string; periodo: string; fecha_limite: string; fecha_envio: string; estado: string; nota: string }
interface Desembolso {
  id: string; nombre: string; rnr: number | null; monetario: number | null; no_monetario: number | null;
  fecha_prevista: string; fecha_recibida: string; estado: string; nota: string;
}
interface Rubro { id: string; partida: string; concepto: string; rnr: number | null; monetario: number | null; no_monetario: number | null; nota: string }
interface Gasto { id: string; fecha: string; rubro_id: string; concepto: string; comprobante: string; monto: number | null; nota: string }
interface Doc {
  proyecto: Proyecto; ordenes: Orden[]; hitos: Hito[]; informes: Informe[];
  desembolsos: Desembolso[]; rubros: Rubro[]; gastos: Gasto[];
}
interface Respuesta { slug: string; nombre: string; data: Doc; updated_by: string | null; version: string }

const SLUG = 'innovasuyu-eincus-1-p-233-26';
const NOMBRE = 'Innovasuyu · EINCUS-1-P-233-26';

const ESTADOS_ENT = ['Pendiente', 'Entregado', 'Observado', 'Aceptado', 'Facturado', 'Pagado'];
const ESTADOS_HITO = ['Pendiente', 'En curso', 'Cumplido'];
const ESTADOS_DES = ['Pendiente', 'Solicitado', 'Recibido'];
const ESTADOS_INF = ['Pendiente', 'En preparación', 'Presentado', 'Observado', 'Aprobado'];

const uid = () => Math.random().toString(36).slice(2, 10);
const vacio = (): Doc => ({
  proyecto: { codigo: 'EINCUS-1-P-233-26', nombre: '', contrato: '', entidad: '', financiador: '', monto_total: null, rnr: null, cofinanciamiento: null, inicio: '', fin: '', nota: '' },
  ordenes: [], hitos: [], informes: [], desembolsos: [], rubros: [], gastos: [],
});
const normalizar = (d?: Partial<Doc>): Doc => ({ ...vacio(), ...d, proyecto: { ...vacio().proyecto, ...(d?.proyecto ?? {}) } });
const nuevoEnt = (): EntregableOS => ({ id: uid(), nombre: 'E', contenido: '', pct: null, monto: null, dia: null, recibido: '', conf_cto: '', conf_cgp: '', factura: '', fecha_factura: '', pagado: '', estado: 'Pendiente', nota: '' });

// ── Utilidades ────────────────────────────────────────────────────────────────
const soles = (n: number | null | undefined) => n == null ? '—' : `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (s: string) => {
  if (!s) return '—';
  const [y, m, d] = s.split('-');
  return y && m && d ? `${d}/${m}/${y}` : s;
};
const hoyISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
// El día N del TDR se cuenta desde la firma de la orden como día 1.
const vence = (o: Orden, e: EntregableOS) => {
  if (!o.fecha || !e.dia) return '';
  const d = new Date(`${o.fecha}T12:00:00`);
  d.setDate(d.getDate() + e.dia - 1);
  return d.toISOString().slice(0, 10);
};
const hecho = (estado: string) => ['Aceptado', 'Facturado', 'Pagado'].includes(estado);

const COLOR: Record<string, string> = {
  Pendiente: 'bg-gray-100 text-gray-700', 'En curso': 'bg-amber-50 text-amber-800', 'En preparación': 'bg-amber-50 text-amber-800',
  Entregado: 'bg-sky-50 text-sky-800', Presentado: 'bg-sky-50 text-sky-800', Observado: 'bg-red-50 text-red-700',
  Aceptado: 'bg-emerald-50 text-emerald-800', Facturado: 'bg-emerald-100 text-emerald-900', Pagado: 'bg-emerald-600 text-white',
  Solicitado: 'bg-sky-50 text-sky-800', Recibido: 'bg-emerald-600 text-white',
  Cumplido: 'bg-emerald-600 text-white', Aprobado: 'bg-emerald-600 text-white',
};
const Chip = ({ v }: { v: string }) => <span className={`inline-block whitespace-nowrap text-xs font-medium px-2 py-0.5 rounded-full ${COLOR[v] ?? 'bg-gray-100 text-gray-700'}`}>{v || '—'}</span>;

// ── Campos editables ─────────────────────────────────────────────────────────
const base = 'w-full border border-gray-300 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500';
function T({ v, on, ph, area }: { v: string; on: (s: string) => void; ph?: string; area?: boolean }) {
  return area
    ? <textarea className={base} rows={2} value={v} placeholder={ph} onChange={e => on(e.target.value)} />
    : <input className={base} value={v} placeholder={ph} onChange={e => on(e.target.value)} />;
}
function N({ v, on, ph }: { v: number | null; on: (n: number | null) => void; ph?: string }) {
  return <input className={base} type="number" step="any" value={v ?? ''} placeholder={ph}
    onChange={e => on(e.target.value === '' ? null : Number(e.target.value))} />;
}
function D({ v, on }: { v: string; on: (s: string) => void }) {
  return <input className={base} type="date" value={v} onChange={e => on(e.target.value)} />;
}
function S({ v, on, ops }: { v: string; on: (s: string) => void; ops: string[] }) {
  return <select className={base} value={v} onChange={e => on(e.target.value)}>{ops.map(o => <option key={o}>{o}</option>)}</select>;
}

// ── Componente ────────────────────────────────────────────────────────────────
export function SeguimientoProyecto() {
  const [resp, setResp] = useState<Respuesta | null>(null);
  const [noExiste, setNoExiste] = useState(false);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [tab, setTab] = useState<'hitos' | 'fondo' | 'ordenes' | 'informes' | 'proyecto'>('hitos');

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await fetch(`/api/proxy/seguimiento/${SLUG}`, { credentials: 'include' });
      const d = await r.json().catch(() => ({}));
      if (r.status === 404) { setNoExiste(true); setResp(null); setDoc(vacio()); return; }
      if (!r.ok) throw new Error(d?.error ?? 'No se pudo cargar el seguimiento');
      const s = d.seguimiento as Respuesta;
      setResp(s); setNoExiste(false);
      setDoc(normalizar(s.data));
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo cargar el seguimiento'); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const guardar = async () => {
    if (!doc) return;
    setGuardando(true); setError(null); setAviso(null);
    try {
      const r = await fetch(`/api/proxy/seguimiento/${SLUG}`, {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: NOMBRE, version: resp?.version ?? null, data: doc }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error ?? 'No se pudo guardar');
      setResp(d.seguimiento); setNoExiste(false); setEditando(false); setAviso('Cambios guardados.');
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar'); }
    finally { setGuardando(false); }
  };
  const cancelar = () => { setEditando(false); setAviso(null); setDoc(normalizar(resp?.data)); };

  // Editores inmutables
  const upd = (fn: (d: Doc) => void) => setDoc(prev => { if (!prev) return prev; const n = structuredClone(prev); fn(n); return n; });

  // ── Cifras de resumen ──
  const res = useMemo(() => {
    if (!doc) return null;
    const ents = doc.ordenes.flatMap(o => o.entregables.map(e => ({ o, e, vence: vence(o, e) })));
    const comprometido = doc.ordenes.reduce((s, o) => s + (o.monto ?? 0), 0);
    const pagado = ents.reduce((s, x) => s + (x.e.pagado ? (x.e.monto ?? 0) : 0), 0);
    const aceptados = ents.filter(x => hecho(x.e.estado)).length;
    const recibido = doc.desembolsos.reduce((s, d) => s + (d.estado === 'Recibido' ? (d.rnr ?? 0) : 0), 0);
    // Ejecutado por línea: entregables pagados de sus órdenes más los gastos directos.
    const ejecutado: Record<string, number> = {};
    for (const o of doc.ordenes) for (const e of o.entregables)
      if (e.pagado) ejecutado[o.rubro_id ?? ''] = (ejecutado[o.rubro_id ?? ''] ?? 0) + (e.monto ?? 0);
    for (const g of doc.gastos) ejecutado[g.rubro_id] = (ejecutado[g.rubro_id] ?? 0) + (g.monto ?? 0);
    const idsRubro = new Set(doc.rubros.map(x => x.id));
    const sinPartida = Object.entries(ejecutado).reduce((s, [k, v]) => s + (idsRubro.has(k) ? 0 : v), 0);
    const gastado = Object.values(ejecutado).reduce((s, v) => s + v, 0);
    const monetario = doc.rubros.reduce((s, x) => s + (x.rnr ?? 0) + (x.monetario ?? 0), 0);
    const itemsHito = doc.hitos.flatMap(h => h.entregables);
    const hitosOk = itemsHito.filter(x => x.estado === 'Cumplido').length;
    const hoy = hoyISO();
    const proximos = [
      ...ents.filter(x => !hecho(x.e.estado) && x.vence).map(x => ({ cuando: x.vence, que: `${x.o.codigo} · ${x.e.nombre}`, detalle: x.o.servicio, estado: x.e.estado })),
      ...doc.informes.filter(i => i.fecha_limite && !['Presentado', 'Aprobado'].includes(i.estado)).map(i => ({ cuando: i.fecha_limite, que: i.nombre, detalle: i.periodo, estado: i.estado })),
      ...doc.hitos.filter(h => h.fecha_limite && h.estado !== 'Cumplido').map(h => ({ cuando: h.fecha_limite, que: h.nombre, detalle: h.periodo, estado: h.estado })),
    ].sort((a, b) => a.cuando.localeCompare(b.cuando)).slice(0, 6);
    const porFacturar = ents.filter(x => x.e.estado === 'Aceptado' && !x.e.factura.trim().startsWith('E')).length;
    const sinPago = ents.filter(x => x.e.estado === 'Facturado' && !x.e.pagado).length;
    return { total: ents.length, aceptados, comprometido, pagado, proximos, hoy, porFacturar, sinPago, recibido, ejecutado, sinPartida, gastado, monetario, hitosOk, hitosTotal: itemsHito.length };
  }, [doc]);

  if (error && !doc) return (
    <div className="p-6 md:p-8 max-w-3xl">
      <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-3">
        <AlertTriangle className="w-4 h-4" /> {error}
        <button onClick={cargar} className="ml-auto underline">Reintentar</button>
      </div>
    </div>
  );
  if (!doc || !res) return <div className="min-h-[60vh] flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-emerald-600" /></div>;

  const p = doc.proyecto;

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start gap-4 mb-6">
        <div className="w-11 h-11 rounded-xl bg-emerald-50 flex items-center justify-center flex-shrink-0"><ClipboardList className="w-6 h-6 text-emerald-700" /></div>
        <div className="flex-1 min-w-[16rem]">
          <h1 className="text-2xl font-bold text-gray-900">Innovasuyu · {p.codigo || 'EINCUS-1-P-233-26'}</h1>
          <p className="text-sm text-gray-600">{p.nombre || 'Seguimiento de la ejecución del proyecto'}</p>
          {resp && <p className="text-xs text-gray-400 mt-1">Última actualización: {new Date(resp.version).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' })}{resp.updated_by ? ` · ${resp.updated_by}` : ''}</p>}
        </div>
        <div className="flex gap-2">
          {!editando ? (<>
            <button onClick={cargar} className="px-3 py-2 rounded-xl border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"><RefreshCw className="w-4 h-4" /> Recargar</button>
            <button onClick={() => { setEditando(true); setAviso(null); }} className="px-3 py-2 rounded-xl bg-emerald-700 text-white text-sm hover:bg-emerald-800 flex items-center gap-2"><Pencil className="w-4 h-4" /> Editar</button>
          </>) : (<>
            <button onClick={cancelar} disabled={guardando} className="px-3 py-2 rounded-xl border border-gray-300 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2"><X className="w-4 h-4" /> Cancelar</button>
            <button onClick={guardar} disabled={guardando} className="px-3 py-2 rounded-xl bg-emerald-700 text-white text-sm hover:bg-emerald-800 disabled:opacity-60 flex items-center gap-2">{guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Guardar</button>
          </>)}
        </div>
      </div>

      {error && <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</div>}
      {aviso && <div className="mb-4 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">{aviso}</div>}
      {noExiste && !editando && (
        <div className="mb-6 text-sm text-gray-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          Este proyecto aún no tiene seguimiento. Pulsa <strong>Editar</strong> para registrar sus datos, órdenes, hitos e informes.
        </div>
      )}

      {/* Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-6">
        <Tarjeta icono={Flag} titulo="Entregables de hitos" valor={`${res.hitosOk} de ${res.hitosTotal}`}>
          <Barra v={res.hitosOk} t={res.hitosTotal} />
          <p className="text-xs text-gray-500 mt-1">Órdenes: {res.aceptados} de {res.total} entregables aceptados</p>
        </Tarjeta>
        <Tarjeta icono={Landmark} titulo="RNR recibido" valor={soles(res.recibido)}>
          <Barra v={res.recibido} t={p.rnr ?? 0} />
          <p className="text-xs text-gray-500 mt-1">de {soles(p.rnr)}</p>
        </Tarjeta>
        <Tarjeta icono={Wallet} titulo="Ejecutado" valor={soles(res.gastado)}>
          <Barra v={res.gastado} t={res.monetario} />
          <p className="text-xs text-gray-500 mt-1">de {soles(res.monetario)} en efectivo{res.sinPago ? ` · ${res.sinPago} factura${res.sinPago === 1 ? '' : 's'} sin pago registrado` : ''}</p>
        </Tarjeta>
        <Tarjeta icono={Building} titulo="Comprometido en órdenes" valor={soles(res.comprometido)}>
          <p className="text-xs text-gray-500 mt-1">Presupuesto total {soles(p.monto_total)}</p>
        </Tarjeta>
      </div>

      <div className="bg-white border border-gray-200 rounded-2xl p-4 md:p-5 mb-6">
        <h2 className="font-semibold text-gray-900 flex items-center gap-2 mb-3"><CalendarClock className="w-5 h-5 text-emerald-700" /> Próximos vencimientos</h2>
        {res.proximos.length === 0 ? <p className="text-sm text-gray-500">No hay vencimientos pendientes registrados.</p> : (
          <ul className="divide-y divide-gray-100">
            {res.proximos.map((x, i) => {
              const atrasado = x.cuando < res.hoy;
              return (
                <li key={i} className="py-2 flex flex-wrap items-center gap-3 text-sm">
                  <span className={`w-24 font-medium ${atrasado ? 'text-red-700' : 'text-gray-900'}`}>{fecha(x.cuando)}</span>
                  <span className="font-medium text-gray-900">{x.que}</span>
                  <span className="text-gray-500 flex-1 min-w-[10rem] truncate">{x.detalle}</span>
                  {atrasado && <span className="text-xs text-red-700">Vencido</span>}
                  <Chip v={x.estado} />
                </li>
              );
            })}
          </ul>
        )}
        {res.porFacturar > 0 && <p className="text-xs text-gray-500 mt-2">{res.porFacturar} entregable{res.porFacturar === 1 ? '' : 's'} aceptado{res.porFacturar === 1 ? '' : 's'} con factura por emitir.</p>}
      </div>

      {/* Pestañas */}
      <div className="flex flex-wrap gap-1 border-b border-gray-200 mb-5">
        {([['hitos', 'Hitos'], ['fondo', 'Fondo y presupuesto'], ['ordenes', 'Órdenes y pagos'], ['informes', 'Informes (ITF)'], ['proyecto', 'Datos del proyecto']] as const).map(([id, l]) => (
          <button key={id} onClick={() => setTab(id)} className={`px-3 md:px-4 py-2 text-sm whitespace-nowrap border-b-2 ${tab === id ? 'border-emerald-700 text-emerald-800 font-semibold' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>{l}</button>
        ))}
      </div>

      {tab === 'fondo' && (
        <div className="space-y-5">
          <Panel titulo="Desembolsos">
            <Tabla cols={['Desembolso', 'RNR', 'Aporte monetario', 'Aporte no monetario', 'Previsto', 'Recibido', 'Estado', 'Nota', '']}>
              {doc.desembolsos.map((x, i) => {
                const u = (fn: (t: Desembolso) => void) => upd(d => fn(d.desembolsos[i]));
                return editando ? (
                  <tr key={x.id} className="border-b border-gray-100 align-top">
                    <td className={ce}><T v={x.nombre} on={v => u(t => { t.nombre = v; })} /></td>
                    <td className={ce}><N v={x.rnr} on={v => u(t => { t.rnr = v; })} /></td>
                    <td className={ce}><N v={x.monetario} on={v => u(t => { t.monetario = v; })} /></td>
                    <td className={ce}><N v={x.no_monetario} on={v => u(t => { t.no_monetario = v; })} /></td>
                    <td className={ce}><D v={x.fecha_prevista} on={v => u(t => { t.fecha_prevista = v; })} /></td>
                    <td className={ce}><D v={x.fecha_recibida} on={v => u(t => { t.fecha_recibida = v; if (v) t.estado = 'Recibido'; })} /></td>
                    <td className={ce}><S v={x.estado} ops={ESTADOS_DES} on={v => u(t => { t.estado = v; })} /></td>
                    <td className={ce}><T v={x.nota} on={v => u(t => { t.nota = v; })} /></td>
                    <td className="py-1"><Quitar on={() => upd(d => { d.desembolsos.splice(i, 1); })} /></td>
                  </tr>
                ) : (
                  <tr key={x.id} className="border-b border-gray-100 align-top">
                    <td className={cl + ' font-medium text-gray-900'}>{x.nombre}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(x.rnr)}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(x.monetario)}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(x.no_monetario)}</td>
                    <td className={cl + ' whitespace-nowrap'}>{fecha(x.fecha_prevista)}</td>
                    <td className={cl + ' whitespace-nowrap'}>{fecha(x.fecha_recibida)}</td>
                    <td className={cl}><Chip v={x.estado} /></td>
                    <td className={cl + ' text-xs text-gray-600'}>{x.nota}</td><td />
                  </tr>
                );
              })}
            </Tabla>
            {editando && <Agregar l="Desembolso" on={() => upd(d => { d.desembolsos.push({ id: uid(), nombre: `Desembolso ${d.desembolsos.length + 1}`, rnr: null, monetario: null, no_monetario: null, fecha_prevista: '', fecha_recibida: '', estado: 'Pendiente', nota: '' }); })} />}
          </Panel>

          <Panel titulo="Presupuesto por partida">
            <p className="text-xs text-gray-500 mb-2">Ejecutado = entregables pagados de las órdenes de esa partida más los gastos directos. El saldo es sobre el efectivo (RNR y aporte monetario).</p>
            <Tabla cols={['Partida', 'Concepto', 'RNR', 'Monetario', 'No monetario', 'Total', 'Ejecutado', 'Saldo', 'Nota', '']}>
              {doc.rubros.map((x, i) => {
                const u = (fn: (t: Rubro) => void) => upd(d => fn(d.rubros[i]));
                const efectivo = (x.rnr ?? 0) + (x.monetario ?? 0);
                const ej = res.ejecutado[x.id] ?? 0;
                const saldo = efectivo - ej;
                return editando ? (
                  <tr key={x.id} className="border-b border-gray-100 align-top">
                    <td className={ce}><T v={x.partida} on={v => u(t => { t.partida = v; })} /></td>
                    <td className={ce + ' min-w-[14rem]'}><T v={x.concepto} on={v => u(t => { t.concepto = v; })} /></td>
                    <td className={ce}><N v={x.rnr} on={v => u(t => { t.rnr = v; })} /></td>
                    <td className={ce}><N v={x.monetario} on={v => u(t => { t.monetario = v; })} /></td>
                    <td className={ce}><N v={x.no_monetario} on={v => u(t => { t.no_monetario = v; })} /></td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(efectivo + (x.no_monetario ?? 0))}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(ej)}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(saldo)}</td>
                    <td className={ce}><T v={x.nota} on={v => u(t => { t.nota = v; })} /></td>
                    <td className="py-1"><Quitar on={() => { if (confirm(`¿Quitar la partida "${x.concepto}"?`)) upd(d => { d.rubros.splice(i, 1); }); }} /></td>
                  </tr>
                ) : (
                  <tr key={x.id} className="border-b border-gray-100 align-top">
                    <td className={cl + ' text-gray-600'}>{x.partida}</td>
                    <td className={cl + ' font-medium text-gray-900'}>{x.concepto}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(x.rnr)}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(x.monetario)}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(x.no_monetario)}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(efectivo + (x.no_monetario ?? 0))}</td>
                    <td className={cl + ' whitespace-nowrap'}>{soles(ej)}</td>
                    <td className={cl + ` whitespace-nowrap ${saldo < -0.01 ? 'text-red-700 font-medium' : ''}`}>{soles(saldo)}</td>
                    <td className={cl + ' text-xs text-gray-600'}>{x.nota}</td><td />
                  </tr>
                );
              })}
              {doc.rubros.length > 0 && (
                <tr className="font-semibold text-gray-900">
                  <td className={cl}>Total</td><td />
                  {(['rnr', 'monetario', 'no_monetario'] as const).map(k => <td key={k} className={cl + ' whitespace-nowrap'}>{soles(doc.rubros.reduce((s, x) => s + (x[k] ?? 0), 0))}</td>)}
                  <td className={cl + ' whitespace-nowrap'}>{soles(doc.rubros.reduce((s, x) => s + (x.rnr ?? 0) + (x.monetario ?? 0) + (x.no_monetario ?? 0), 0))}</td>
                  <td className={cl + ' whitespace-nowrap'}>{soles(res.gastado)}</td>
                  <td className={cl + ' whitespace-nowrap'}>{soles(res.monetario - res.gastado)}</td><td /><td />
                </tr>
              )}
            </Tabla>
            {res.sinPartida > 0 && <p className="text-xs text-amber-800 mt-2">{soles(res.sinPartida)} ejecutados sin partida asignada: elige la partida en la orden o el gasto.</p>}
            {editando && <Agregar l="Partida" on={() => upd(d => { d.rubros.push({ id: uid(), partida: '', concepto: '', rnr: null, monetario: null, no_monetario: null, nota: '' }); })} />}
          </Panel>

          <Panel titulo="Gastos directos">
            <p className="text-xs text-gray-500 mb-2">Lo que no va por orden de servicio: honorarios, viáticos, notaría, materiales. Los pagos de órdenes se registran en “Órdenes y pagos”.</p>
            {doc.gastos.length === 0 ? <p className="text-sm text-gray-500">No hay gastos directos registrados.</p> : (
              <Tabla cols={['Fecha', 'Partida', 'Concepto', 'Comprobante', 'Monto', 'Nota', '']}>
                {doc.gastos.map((x, i) => {
                  const u = (fn: (t: Gasto) => void) => upd(d => fn(d.gastos[i]));
                  return editando ? (
                    <tr key={x.id} className="border-b border-gray-100 align-top">
                      <td className={ce}><D v={x.fecha} on={v => u(t => { t.fecha = v; })} /></td>
                      <td className={ce}><SelRubro rubros={doc.rubros} v={x.rubro_id} on={v => u(t => { t.rubro_id = v; })} /></td>
                      <td className={ce}><T v={x.concepto} on={v => u(t => { t.concepto = v; })} /></td>
                      <td className={ce}><T v={x.comprobante} on={v => u(t => { t.comprobante = v; })} /></td>
                      <td className={ce}><N v={x.monto} on={v => u(t => { t.monto = v; })} /></td>
                      <td className={ce}><T v={x.nota} on={v => u(t => { t.nota = v; })} /></td>
                      <td className="py-1"><Quitar on={() => upd(d => { d.gastos.splice(i, 1); })} /></td>
                    </tr>
                  ) : (
                    <tr key={x.id} className="border-b border-gray-100 align-top">
                      <td className={cl + ' whitespace-nowrap'}>{fecha(x.fecha)}</td>
                      <td className={cl}>{doc.rubros.find(k => k.id === x.rubro_id)?.concepto ?? 'Sin partida'}</td>
                      <td className={cl + ' font-medium text-gray-900'}>{x.concepto}</td>
                      <td className={cl}>{x.comprobante || '—'}</td>
                      <td className={cl + ' whitespace-nowrap'}>{soles(x.monto)}</td>
                      <td className={cl + ' text-xs text-gray-600'}>{x.nota}</td><td />
                    </tr>
                  );
                })}
              </Tabla>
            )}
            {editando && <Agregar l="Gasto" on={() => upd(d => { d.gastos.push({ id: uid(), fecha: hoyISO(), rubro_id: '', concepto: '', comprobante: '', monto: null, nota: '' }); })} />}
          </Panel>
        </div>
      )}

      {tab === 'ordenes' && (
        <div className="space-y-5">
          {doc.ordenes.length === 0 && !editando && <p className="text-sm text-gray-500">No hay órdenes registradas.</p>}
          {doc.ordenes.map((o, oi) => {
            const pagadoOS = o.entregables.reduce((s, e) => s + (e.pagado ? (e.monto ?? 0) : 0), 0);
            return (
              <div key={o.id} className="bg-white border border-gray-200 rounded-2xl p-4 md:p-5">
                {editando ? (
                  <div className="grid grid-cols-2 md:grid-cols-6 gap-2 mb-3">
                    <Campo l="Código"><T v={o.codigo} on={v => upd(d => { d.ordenes[oi].codigo = v; })} /></Campo>
                    <Campo l="Tipo"><S v={o.tipo} ops={['Servicio', 'Bien']} on={v => upd(d => { d.ordenes[oi].tipo = v; })} /></Campo>
                    <Campo l="Servicio o bien" c="col-span-2"><T v={o.servicio} on={v => upd(d => { d.ordenes[oi].servicio = v; })} /></Campo>
                    <Campo l="Proveedor" c="col-span-2"><T v={o.proveedor} on={v => upd(d => { d.ordenes[oi].proveedor = v; })} /></Campo>
                    <Campo l="Monto (S/)"><N v={o.monto} on={v => upd(d => { d.ordenes[oi].monto = v; })} /></Campo>
                    <Campo l="Fecha de la orden"><D v={o.fecha} on={v => upd(d => { d.ordenes[oi].fecha = v; })} /></Campo>
                    <Campo l="Plazo (días)"><N v={o.plazo_dias} on={v => upd(d => { d.ordenes[oi].plazo_dias = v; })} /></Campo>
                    <Campo l="Partida del presupuesto" c="col-span-2 md:col-span-3"><SelRubro rubros={doc.rubros} v={o.rubro_id ?? ''} on={v => upd(d => { d.ordenes[oi].rubro_id = v; })} /></Campo>
                    <Campo l="Nota" c="col-span-2 md:col-span-6"><T v={o.nota} on={v => upd(d => { d.ordenes[oi].nota = v; })} /></Campo>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mb-3">
                    <h3 className="font-semibold text-gray-900">{o.codigo} · {o.servicio}</h3>
                    <span className="text-sm text-gray-600">{o.proveedor || 'Proveedor por definir'}</span>
                    <span className="text-sm text-gray-600">{soles(o.monto)}{o.fecha ? ` · desde ${fecha(o.fecha)}` : ''}{o.plazo_dias ? ` · ${o.plazo_dias} días` : ''}</span>
                    <span className="text-sm text-emerald-800 ml-auto">Pagado {soles(pagadoOS)}</span>
                    {o.nota && <p className="w-full text-xs text-gray-500">{o.nota}</p>}
                  </div>
                )}

                {(o.entregables.length > 0 || editando) && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm min-w-[64rem]">
                      <thead><tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                        {['Entregable', '%', 'Monto', 'Día', 'Vence', 'Recibido', 'Conformidad CTO', 'Conformidad CGP', 'Factura', 'Fecha factura', 'Pagado', 'Estado', 'Nota', ''].map(h => <th key={h} className="py-2 pr-2 font-medium">{h}</th>)}
                      </tr></thead>
                      <tbody>
                        {o.entregables.map((e, ei) => {
                          const u = (fn: (x: EntregableOS) => void) => upd(d => fn(d.ordenes[oi].entregables[ei]));
                          const v = vence(o, e);
                          const atrasado = !!v && !hecho(e.estado) && !e.recibido && v < res.hoy;
                          return editando ? (
                            <tr key={e.id} className="border-b border-gray-100 align-top">
                              <td className="py-1 pr-1 w-20"><T v={e.nombre} on={x => u(t => { t.nombre = x; })} /></td>
                              <td className="py-1 pr-1 w-16"><N v={e.pct == null ? null : Math.round(e.pct * 100)} on={x => u(t => { t.pct = x == null ? null : x / 100; })} /></td>
                              <td className="py-1 pr-1 w-24"><N v={e.monto} on={x => u(t => { t.monto = x; })} /></td>
                              <td className="py-1 pr-1 w-16"><N v={e.dia} on={x => u(t => { t.dia = x; })} /></td>
                              <td className="py-1 pr-1 text-gray-500 whitespace-nowrap">{fecha(v)}</td>
                              <td className="py-1 pr-1 w-32"><D v={e.recibido} on={x => u(t => { t.recibido = x; })} /></td>
                              <td className="py-1 pr-1 w-36"><T v={e.conf_cto} ph="Acepta · 12/12" on={x => u(t => { t.conf_cto = x; })} /></td>
                              <td className="py-1 pr-1 w-36"><T v={e.conf_cgp} ph="Firmó · 16/12" on={x => u(t => { t.conf_cgp = x; })} /></td>
                              <td className="py-1 pr-1 w-24"><T v={e.factura} on={x => u(t => { t.factura = x; })} /></td>
                              <td className="py-1 pr-1 w-32"><D v={e.fecha_factura} on={x => u(t => { t.fecha_factura = x; })} /></td>
                              <td className="py-1 pr-1 w-32"><D v={e.pagado} on={x => u(t => { t.pagado = x; })} /></td>
                              <td className="py-1 pr-1 w-28"><S v={e.estado} ops={ESTADOS_ENT} on={x => u(t => { t.estado = x; })} /></td>
                              <td className="py-1 pr-1 min-w-[12rem]"><T v={e.nota} on={x => u(t => { t.nota = x; })} /></td>
                              <td className="py-1"><button title="Quitar entregable" onClick={() => upd(d => { d.ordenes[oi].entregables.splice(ei, 1); })} className="p-1 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button></td>
                            </tr>
                          ) : (
                            <tr key={e.id} className="border-b border-gray-100 align-top">
                              <td className="py-2 pr-2 font-medium text-gray-900">{e.nombre}</td>
                              <td className="py-2 pr-2">{e.pct == null ? '—' : `${Math.round(e.pct * 100)} %`}</td>
                              <td className="py-2 pr-2 whitespace-nowrap">{soles(e.monto)}</td>
                              <td className="py-2 pr-2">{e.dia ?? '—'}</td>
                              <td className={`py-2 pr-2 whitespace-nowrap ${atrasado ? 'text-red-700 font-medium' : ''}`}>{fecha(v)}</td>
                              <td className="py-2 pr-2 whitespace-nowrap">{fecha(e.recibido)}</td>
                              <td className="py-2 pr-2">{e.conf_cto || '—'}</td>
                              <td className="py-2 pr-2">{e.conf_cgp || '—'}</td>
                              <td className="py-2 pr-2 whitespace-nowrap">{e.factura || '—'}</td>
                              <td className="py-2 pr-2 whitespace-nowrap">{fecha(e.fecha_factura)}</td>
                              <td className="py-2 pr-2 whitespace-nowrap">{fecha(e.pagado)}</td>
                              <td className="py-2 pr-2"><Chip v={e.estado} /></td>
                              <td className="py-2 pr-2 text-xs text-gray-600">{e.nota}</td>
                              <td />
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {editando && (
                  <div className="flex gap-3 mt-3">
                    <button onClick={() => upd(d => { d.ordenes[oi].entregables.push(nuevoEnt()); })} className="text-sm text-emerald-800 flex items-center gap-1"><Plus className="w-4 h-4" /> Entregable</button>
                    <button onClick={() => { if (confirm(`¿Quitar la orden ${o.codigo} con sus entregables?`)) upd(d => { d.ordenes.splice(oi, 1); }); }} className="text-sm text-red-700 flex items-center gap-1 ml-auto"><Trash2 className="w-4 h-4" /> Quitar orden</button>
                  </div>
                )}
              </div>
            );
          })}
          {editando && <button onClick={() => upd(d => { d.ordenes.push({ id: uid(), codigo: 'OS-', tipo: 'Servicio', servicio: '', proveedor: '', monto: null, fecha: '', plazo_dias: null, carpeta: '', nota: '', entregables: [] }); })} className="px-3 py-2 rounded-xl border border-dashed border-emerald-400 text-sm text-emerald-800 flex items-center gap-2"><Plus className="w-4 h-4" /> Nueva orden de servicio o de compra</button>}
        </div>
      )}

      {tab === 'hitos' && (
        <div className="space-y-5">
          {doc.hitos.length === 0 && !editando && <p className="text-sm text-gray-500">No hay hitos registrados.</p>}
          {doc.hitos.map((h, hi) => {
            const cumplidos = h.entregables.filter(x => x.estado === 'Cumplido').length;
            return (
              <div key={h.id} className="bg-white border border-gray-200 rounded-2xl p-4 md:p-5">
                {editando ? (
                  <div className="grid grid-cols-2 md:grid-cols-6 gap-2 mb-3">
                    <Campo l="Hito"><T v={h.nombre} on={v => upd(d => { d.hitos[hi].nombre = v; })} /></Campo>
                    <Campo l="Periodo"><T v={h.periodo} on={v => upd(d => { d.hitos[hi].periodo = v; })} /></Campo>
                    <Campo l="Desembolso (%)"><N v={h.pct == null ? null : Math.round(h.pct * 100)} on={v => upd(d => { d.hitos[hi].pct = v == null ? null : v / 100; })} /></Campo>
                    <Campo l="Monto RNR (S/)"><N v={h.monto_rnr} on={v => upd(d => { d.hitos[hi].monto_rnr = v; })} /></Campo>
                    <Campo l="Fecha límite"><D v={h.fecha_limite} on={v => upd(d => { d.hitos[hi].fecha_limite = v; })} /></Campo>
                    <Campo l="Estado"><S v={h.estado} ops={ESTADOS_HITO} on={v => upd(d => { d.hitos[hi].estado = v; })} /></Campo>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mb-3">
                    <h3 className="font-semibold text-gray-900">{h.nombre} · {h.periodo}</h3>
                    <span className="text-sm text-gray-600">{h.pct == null ? '' : `${Math.round(h.pct * 100)} % del desembolso · `}{soles(h.monto_rnr)} RNR{h.fecha_limite ? ` · hasta ${fecha(h.fecha_limite)}` : ''}</span>
                    <span className="text-sm text-gray-600 ml-auto">{cumplidos} de {h.entregables.length} cumplidos</span>
                    <Chip v={h.estado} />
                  </div>
                )}
                {editando
                  ? <div className="mb-3"><Campo l="Indicadores del hito (CD-CH)"><T area v={h.indicadores ?? ''} on={v => upd(d => { d.hitos[hi].indicadores = v; })} /></Campo></div>
                  : h.indicadores && <p className="text-xs text-gray-600 whitespace-pre-line bg-gray-50 rounded-lg px-3 py-2 mb-3"><strong>Indicadores (CD-CH):</strong>{'\n'}{h.indicadores}</p>}
                <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[44rem]">
                  <thead><tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                    {['Entregable del hito', 'Estado', 'Fecha', 'Evidencia', 'Nota', ''].map(x => <th key={x} className="py-2 pr-2 font-medium">{x}</th>)}
                  </tr></thead>
                  <tbody>
                    {h.entregables.map((x, xi) => {
                      const u = (fn: (t: ItemHito) => void) => upd(d => fn(d.hitos[hi].entregables[xi]));
                      return editando ? (
                        <tr key={x.id} className="border-b border-gray-100 align-top">
                          <td className="py-1 pr-1"><T v={x.nombre} on={v => u(t => { t.nombre = v; })} /></td>
                          <td className="py-1 pr-1 w-32"><S v={x.estado} ops={ESTADOS_HITO} on={v => u(t => { t.estado = v; })} /></td>
                          <td className="py-1 pr-1 w-36"><D v={x.fecha} on={v => u(t => { t.fecha = v; })} /></td>
                          <td className="py-1 pr-1"><T v={x.evidencia} on={v => u(t => { t.evidencia = v; })} /></td>
                          <td className="py-1 pr-1"><T v={x.nota} on={v => u(t => { t.nota = v; })} /></td>
                          <td className="py-1"><button title="Quitar" onClick={() => upd(d => { d.hitos[hi].entregables.splice(xi, 1); })} className="p-1 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button></td>
                        </tr>
                      ) : (
                        <tr key={x.id} className="border-b border-gray-100 align-top">
                          <td className="py-2 pr-2 font-medium text-gray-900">{x.nombre}</td>
                          <td className="py-2 pr-2"><Chip v={x.estado} /></td>
                          <td className="py-2 pr-2 whitespace-nowrap">{fecha(x.fecha)}</td>
                          <td className="py-2 pr-2 text-gray-600">{x.evidencia || '—'}</td>
                          <td className="py-2 pr-2 text-xs text-gray-600">{x.nota}</td>
                          <td />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
                {editando && (
                  <div className="flex gap-3 mt-3">
                    <button onClick={() => upd(d => { d.hitos[hi].entregables.push({ id: uid(), nombre: '', estado: 'Pendiente', fecha: '', evidencia: '', nota: '' }); })} className="text-sm text-emerald-800 flex items-center gap-1"><Plus className="w-4 h-4" /> Entregable del hito</button>
                    <button onClick={() => { if (confirm(`¿Quitar ${h.nombre}?`)) upd(d => { d.hitos.splice(hi, 1); }); }} className="text-sm text-red-700 flex items-center gap-1 ml-auto"><Trash2 className="w-4 h-4" /> Quitar hito</button>
                  </div>
                )}
              </div>
            );
          })}
          {editando && <button onClick={() => upd(d => { d.hitos.push({ id: uid(), nombre: `Hito ${d.hitos.length + 1}`, periodo: '', pct: null, monto_rnr: null, fecha_limite: '', estado: 'Pendiente', entregables: [] }); })} className="px-3 py-2 rounded-xl border border-dashed border-emerald-400 text-sm text-emerald-800 flex items-center gap-2"><Plus className="w-4 h-4" /> Nuevo hito</button>}
        </div>
      )}

      {tab === 'informes' && (
        <div className="bg-white border border-gray-200 rounded-2xl p-4 md:p-5">
          <div className="overflow-x-auto"><table className="w-full text-sm min-w-[48rem]">
            <thead><tr className="text-left text-xs text-gray-500 border-b border-gray-200">
              {['Informe', 'Periodo', 'Fecha límite', 'Fecha de envío', 'Estado', 'Nota', ''].map(x => <th key={x} className="py-2 pr-2 font-medium">{x}</th>)}
            </tr></thead>
            <tbody>
              {doc.informes.map((x, i) => {
                const u = (fn: (t: Informe) => void) => upd(d => fn(d.informes[i]));
                return editando ? (
                  <tr key={x.id} className="border-b border-gray-100 align-top">
                    <td className="py-1 pr-1"><T v={x.nombre} on={v => u(t => { t.nombre = v; })} /></td>
                    <td className="py-1 pr-1 w-32"><T v={x.periodo} on={v => u(t => { t.periodo = v; })} /></td>
                    <td className="py-1 pr-1 w-36"><D v={x.fecha_limite} on={v => u(t => { t.fecha_limite = v; })} /></td>
                    <td className="py-1 pr-1 w-36"><D v={x.fecha_envio} on={v => u(t => { t.fecha_envio = v; })} /></td>
                    <td className="py-1 pr-1 w-36"><S v={x.estado} ops={ESTADOS_INF} on={v => u(t => { t.estado = v; })} /></td>
                    <td className="py-1 pr-1"><T v={x.nota} on={v => u(t => { t.nota = v; })} /></td>
                    <td className="py-1"><button title="Quitar" onClick={() => upd(d => { d.informes.splice(i, 1); })} className="p-1 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button></td>
                  </tr>
                ) : (
                  <tr key={x.id} className="border-b border-gray-100 align-top">
                    <td className="py-2 pr-2 font-medium text-gray-900 flex items-center gap-2"><FileText className="w-4 h-4 text-gray-400" /> {x.nombre}</td>
                    <td className="py-2 pr-2">{x.periodo}</td>
                    <td className="py-2 pr-2 whitespace-nowrap">{fecha(x.fecha_limite)}</td>
                    <td className="py-2 pr-2 whitespace-nowrap">{fecha(x.fecha_envio)}</td>
                    <td className="py-2 pr-2"><Chip v={x.estado} /></td>
                    <td className="py-2 pr-2 text-xs text-gray-600">{x.nota}</td>
                    <td />
                  </tr>
                );
              })}
            </tbody>
          </table></div>
          {doc.informes.length === 0 && !editando && <p className="text-sm text-gray-500 mt-2">No hay informes registrados.</p>}
          {editando && <button onClick={() => upd(d => { d.informes.push({ id: uid(), nombre: '', periodo: '', fecha_limite: '', fecha_envio: '', estado: 'Pendiente', nota: '' }); })} className="mt-3 text-sm text-emerald-800 flex items-center gap-1"><Plus className="w-4 h-4" /> Informe</button>}
        </div>
      )}

      {tab === 'proyecto' && (
        <div className="bg-white border border-gray-200 rounded-2xl p-4 md:p-5">
          {editando ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Campo l="Código"><T v={p.codigo} on={v => upd(d => { d.proyecto.codigo = v; })} /></Campo>
              <Campo l="Nombre del proyecto" c="md:col-span-2"><T v={p.nombre} on={v => upd(d => { d.proyecto.nombre = v; })} /></Campo>
              <Campo l="Contrato"><T v={p.contrato} on={v => upd(d => { d.proyecto.contrato = v; })} /></Campo>
              <Campo l="Entidad"><T v={p.entidad} on={v => upd(d => { d.proyecto.entidad = v; })} /></Campo>
              <Campo l="Financiador"><T v={p.financiador} on={v => upd(d => { d.proyecto.financiador = v; })} /></Campo>
              <Campo l="Monto total (S/)"><N v={p.monto_total} on={v => upd(d => { d.proyecto.monto_total = v; })} /></Campo>
              <Campo l="RNR (S/)"><N v={p.rnr} on={v => upd(d => { d.proyecto.rnr = v; })} /></Campo>
              <Campo l="Cofinanciamiento (S/)"><N v={p.cofinanciamiento} on={v => upd(d => { d.proyecto.cofinanciamiento = v; })} /></Campo>
              <Campo l="Inicio"><D v={p.inicio} on={v => upd(d => { d.proyecto.inicio = v; })} /></Campo>
              <Campo l="Fin"><D v={p.fin} on={v => upd(d => { d.proyecto.fin = v; })} /></Campo>
              <Campo l="Nota" c="md:col-span-3"><T area v={p.nota} on={v => upd(d => { d.proyecto.nota = v; })} /></Campo>
            </div>
          ) : (
            <dl className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-3 text-sm">
              {([['Código', p.codigo], ['Contrato', p.contrato], ['Entidad', p.entidad], ['Financiador', p.financiador],
                ['Monto total', soles(p.monto_total)], ['RNR', soles(p.rnr)], ['Cofinanciamiento', soles(p.cofinanciamiento)],
                ['Inicio', fecha(p.inicio)], ['Fin', fecha(p.fin)]] as const).map(([k, v]) => (
                <div key={k}><dt className="text-xs text-gray-500">{k}</dt><dd className="text-gray-900">{v || '—'}</dd></div>
              ))}
              <div className="md:col-span-3"><dt className="text-xs text-gray-500">Proyecto</dt><dd className="text-gray-900">{p.nombre || '—'}</dd></div>
              {p.nota && <div className="md:col-span-3"><dt className="text-xs text-gray-500">Nota</dt><dd className="text-gray-700 whitespace-pre-line">{p.nota}</dd></div>}
            </dl>
          )}
        </div>
      )}
    </div>
  );
}

function Tarjeta({ icono: I, titulo, valor, children }: { icono: typeof Wallet; titulo: string; valor: string; children?: React.ReactNode }) {
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-4">
      <div className="flex items-center gap-2 text-xs text-gray-500"><I className="w-4 h-4 text-emerald-700" /> {titulo}</div>
      <div className="text-xl font-bold text-gray-900 mt-1">{valor}</div>
      {children}
    </div>
  );
}
function Campo({ l, c, children }: { l: string; c?: string; children: React.ReactNode }) {
  return <label className={`block ${c ?? ''}`}><span className="block text-xs text-gray-500 mb-1">{l}</span>{children}</label>;
}

const cl = 'py-2 pr-3';
const ce = 'py-1 pr-1 min-w-[7rem]';
function Barra({ v, t }: { v: number; t: number }) {
  const pct = t > 0 ? Math.min(100, (v / t) * 100) : 0;
  return <div className="h-2 bg-gray-100 rounded-full mt-2 overflow-hidden"><div className="h-full bg-emerald-600" style={{ width: `${pct}%` }} /></div>;
}
function Panel({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <div className="bg-white border border-gray-200 rounded-2xl p-4 md:p-5"><h3 className="font-semibold text-gray-900 mb-2">{titulo}</h3>{children}</div>;
}
function Tabla({ cols, children }: { cols: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[60rem]">
        <thead><tr className="text-left text-xs text-gray-500 border-b border-gray-200">{cols.map((c, i) => <th key={i} className="py-2 pr-3 font-medium">{c}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
function Quitar({ on }: { on: () => void }) {
  return <button title="Quitar" onClick={on} className="p-1 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>;
}
function Agregar({ l, on }: { l: string; on: () => void }) {
  return <button onClick={on} className="mt-3 text-sm text-emerald-800 flex items-center gap-1"><Plus className="w-4 h-4" /> {l}</button>;
}
function SelRubro({ rubros, v, on }: { rubros: Rubro[]; v: string; on: (s: string) => void }) {
  return (
    <select className={base} value={v} onChange={e => on(e.target.value)}>
      <option value="">Sin partida</option>
      {rubros.map(r => <option key={r.id} value={r.id}>{r.concepto || r.partida}</option>)}
    </select>
  );
}
