"use client";

import CobranzaStatusBadge from './CobranzaStatusBadge';

export default function CobranzaTable({ collections, onView }) {
    if (!collections.length) {
        return <div className="px-6 py-16 text-center text-sm text-slate-500">No se encontraron cobranzas con esos filtros.</div>;
    }

    return (
        <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] uppercase tracking-[0.12em] text-slate-500">
                    <tr>
                        <th className="px-6 py-4 font-bold">Código</th>
                        <th className="px-6 py-4 font-bold">Fecha</th>
                        <th className="px-6 py-4 font-bold">Cliente / factura</th>
                        <th className="px-6 py-4 font-bold">Medio</th>
                        <th className="px-6 py-4 text-right font-bold">Informado / validado</th>
                        <th className="px-6 py-4 font-bold">Estado</th>
                        <th className="px-6 py-4 text-right font-bold">Detalle</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                    {collections.map((collection) => (
                        <tr key={collection.id} className="transition-colors hover:bg-blue-50/40">
                            <td className="whitespace-nowrap px-6 py-4 font-mono text-xs font-semibold text-slate-700">{collection.codigo}</td>
                            <td className="whitespace-nowrap px-6 py-4 text-slate-600"><time dateTime={collection.fecha}>{formatCollectionDate(collection.fecha)}</time></td>
                            <td className="px-6 py-4">
                                <p className="font-bold text-slate-900">{collection.cliente}</p>
                                <p className="mt-1 text-xs text-slate-500">{collection.numeroFactura || 'Sin factura asociada'}</p>
                            </td>
                            <td className="px-6 py-4 text-slate-600">{collection.medioPago}</td>
                            <td className="px-6 py-4 text-right">
                                <p className="font-semibold text-slate-900">{formatCurrency(collection.montoInformado)}</p>
                                <p className="mt-1 text-xs text-slate-500">{collection.montoValidado === null ? 'Sin validar' : formatCurrency(collection.montoValidado)}</p>
                            </td>
                            <td className="px-6 py-4">
                                <div className="flex flex-col items-start gap-1">
                                    <CobranzaStatusBadge status={collection.estado} />
                                    {collection.saldoAFavor > 0 && (
                                        <span className="text-[11px] font-semibold text-violet-700">A favor: {formatCurrency(collection.saldoAFavor)}</span>
                                    )}
                                </div>
                            </td>
                            <td className="whitespace-nowrap px-6 py-4 text-right">
                                <button type="button" onClick={() => onView(collection)} className="rounded-lg px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-100">
                                    Ver detalle
                                </button>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export function formatCurrency(value) {
    return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 }).format(value);
}

export function formatCollectionDate(value) {
    if (!value) return '-';
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('es-AR').format(date);
}

export function normalizeSearchText(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}
