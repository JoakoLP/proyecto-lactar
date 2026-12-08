"use client";

import { useEffect, useState } from 'react';
import { formatCollectionDate, formatCurrency } from '@/components/cobranzas/CobranzaTable';
import CobranzaStatusBadge from '@/components/cobranzas/CobranzaStatusBadge';
import { CloseIcon } from '@/components/ui/Icons';
import { getCobranzaReceiptUrl } from '@/services/cobranzas';

export default function CobranzaDetail({
    collection,
    canManage,
    invoices,
    isInvoiceLoading,
    invoiceError,
    onClose,
    onValidate,
    onManage,
}) {
    const [action, setAction] = useState('');
    const [reason, setReason] = useState('');
    const [invoiceId, setInvoiceId] = useState('');
    const [error, setError] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [isOpeningReceipt, setIsOpeningReceipt] = useState(false);

    const canValidate = canManage && collection.estado === 'Pendiente de validación' && Boolean(collection.idVenta);
    const canIdentify = canManage && collection.estado === 'No identificada';
    const canReject = canManage && ['No identificada', 'Pendiente de validación'].includes(collection.estado);
    const canAnnul = canManage && !['Anulada', 'Rechazada'].includes(collection.estado);
    const hasActions = canValidate || canIdentify || canReject || canAnnul;

    useEffect(() => {
        const handleKeyDown = (event) => {
            if (event.key === 'Escape' && !isSaving) onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isSaving, onClose]);

    const startAction = (nextAction) => {
        setAction(nextAction);
        setReason('');
        setInvoiceId('');
        setError('');
    };

    const submitAction = async (event) => {
        event.preventDefault();
        const request = action === 'identificar'
            ? { accion: action, idVenta: Number(invoiceId) }
            : { accion: action, motivo: reason.trim() };
        if (action === 'identificar' && !invoiceId) {
            setError('Seleccioná una factura pendiente.');
            return;
        }
        if (action !== 'identificar' && !reason.trim()) {
            setError('El motivo es obligatorio.');
            return;
        }

        setIsSaving(true);
        setError('');
        try {
            await onManage(request);
            setAction('');
        } catch (saveError) {
            setError(saveError.message || 'No se pudo actualizar la cobranza.');
        } finally {
            setIsSaving(false);
        }
    };

    const openReceipt = async () => {
        setError('');
        setIsOpeningReceipt(true);
        try {
            const receiptWindow = window.open('about:blank', '_blank');
            if (!receiptWindow) {
                setError('El navegador bloqueó la ventana del comprobante. Permití ventanas emergentes e intentá otra vez.');
                return;
            }
            receiptWindow.opener = null;
            receiptWindow.location.href = await getCobranzaReceiptUrl(collection.id);
        } catch (openError) {
            setError(openError.message || 'No se pudo abrir el comprobante.');
        } finally {
            setIsOpeningReceipt(false);
        }
    };

    const isDestructiveAction = action === 'rechazar' || action === 'anular';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="cobranza-detail-title">
            <section className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
                <header className="flex items-start justify-between gap-4 border-b border-blue-100 bg-gradient-to-r from-blue-50 to-white px-6 py-5">
                    <div className="flex items-start gap-3">
                        <div className="rounded-xl bg-blue-700 p-3 text-white shadow-sm" aria-hidden="true">
                            <ReceiptIcon />
                        </div>
                        <div>
                            <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">Detalle de cobranza</p>
                            <h3 id="cobranza-detail-title" className="mt-1 text-xl font-bold text-slate-950">{collection.codigo}</h3>
                            <p className="mt-1 text-sm text-slate-600">{collection.cliente} <span className="text-slate-400">·</span> {collection.numeroFactura || 'Sin factura asociada'}</p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} disabled={isSaving} className="rounded-lg p-2 text-slate-400 transition hover:bg-white hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:cursor-not-allowed disabled:opacity-50" aria-label="Cerrar detalle">
                        <CloseIcon />
                    </button>
                </header>

                <div className="space-y-6 p-6">
                    <section aria-labelledby="cobranza-montos-title">
                        <h4 id="cobranza-montos-title" className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Resumen de montos</h4>
                        <dl className="grid gap-3 sm:grid-cols-3">
                            <AmountDetail label="Monto informado" value={formatCurrency(collection.montoInformado)} tone="blue" />
                            <AmountDetail
                                label="Monto validado"
                                value={collection.montoValidado === null ? 'Pendiente' : formatCurrency(collection.montoValidado)}
                                tone={collection.montoValidado === null ? 'amber' : 'green'}
                            />
                            <AmountDetail
                                label="Saldo pendiente"
                                value={collection.idVenta ? formatCurrency(collection.saldoPendiente) : 'Sin factura'}
                                tone={!collection.idVenta ? 'slate' : collection.saldoPendiente > 0 ? 'amber' : 'green'}
                            />
                        </dl>
                        {collection.saldoAFavor > 0 && (
                            <p className="mt-3 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm text-violet-900">
                                Esta cobranza generó un saldo a favor de <span className="font-bold">{formatCurrency(collection.saldoAFavor)}</span>.
                            </p>
                        )}
                    </section>

                    <section aria-labelledby="cobranza-datos-title">
                        <h4 id="cobranza-datos-title" className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Datos de la cobranza</h4>
                        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <Detail label="Fecha" value={formatCollectionDate(collection.fecha)} />
                            <div className="rounded-xl border border-slate-200 bg-white p-3">
                                <dt className="text-xs font-medium text-slate-500">Estado</dt>
                                <dd className="mt-2"><CobranzaStatusBadge status={collection.estado} /></dd>
                            </div>
                            <Detail label="Medio de pago" value={collection.medioPago} />
                            <Detail label="Registrada por" value={collection.registrante || 'Sin dato'} />
                            <Detail
                                label="Factura asociada"
                                value={collection.idVenta
                                    ? `${collection.numeroFactura} · Total ${formatCurrency(collection.totalFactura)}`
                                    : 'Sin factura asociada'}
                                className={collection.condicionComercial ? 'sm:col-span-2' : 'sm:col-span-2 lg:col-span-4'}
                            />
                            {collection.condicionComercial && (
                                <Detail label="Condición comercial del cliente" value={collection.condicionComercial} className="sm:col-span-2" />
                            )}
                        </dl>
                    </section>

                    <section className={`grid gap-3 ${collection.motivoGestion ? 'sm:grid-cols-2' : ''}`}>
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                            <h4 className="text-xs font-bold uppercase tracking-[0.1em] text-slate-500">Observaciones</h4>
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">{collection.observaciones || 'Sin observaciones'}</p>
                        </div>
                        {collection.motivoGestion && (
                            <div className={`rounded-xl border p-4 ${collection.estado === 'Anulada' || collection.estado === 'Rechazada' ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50/70'}`}>
                                <h4 className="text-xs font-bold uppercase tracking-[0.1em] text-slate-500">
                                    {collection.estado === 'Anulada' ? 'Motivo de anulación' : collection.estado === 'Rechazada' ? 'Motivo de rechazo' : 'Motivo de gestión'}
                                </h4>
                                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">{collection.motivoGestion}</p>
                            </div>
                        )}
                    </section>

                    {collection.tieneComprobante && canManage && (
                        <section className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <h4 className="text-sm font-bold text-blue-950">Comprobante adjunto</h4>
                                <p className="mt-1 text-xs text-blue-800">Archivo asociado a esta cobranza.</p>
                            </div>
                            <button type="button" onClick={openReceipt} disabled={isOpeningReceipt} className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-300 bg-white px-4 py-2.5 text-sm font-semibold text-blue-800 transition hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:cursor-wait disabled:opacity-60">
                                <ReceiptIcon />
                                {isOpeningReceipt ? 'Abriendo comprobante…' : 'Ver comprobante'}
                            </button>
                        </section>
                    )}

                    {action && (
                        <form onSubmit={submitAction} className={`space-y-3 rounded-xl border p-4 ${isDestructiveAction ? 'border-red-200 bg-red-50/70' : 'border-blue-200 bg-blue-50/60'}`} noValidate>
                            <h4 className={`text-sm font-bold ${isDestructiveAction ? 'text-red-950' : 'text-blue-950'}`}>
                                {action === 'identificar' ? 'Asociar factura pendiente' : action === 'rechazar' ? 'Rechazar cobranza' : 'Anular cobranza'}
                            </h4>
                            {action === 'rechazar' && (
                                <p className="text-sm leading-5 text-red-900">Descarta un pago informado que todavía no fue conciliado. No modifica el saldo del cliente.</p>
                            )}
                            {action === 'anular' && (
                                <p className="text-sm leading-5 text-red-900">Deja sin efecto una cobranza registrada. Si ya fue validada, también revierte el monto aplicado al saldo del cliente.</p>
                            )}
                            {action === 'identificar' ? (
                                <label htmlFor="facturaIdentificacion" className="block text-sm font-medium text-slate-700">
                                    Factura pendiente
                                    <select id="facturaIdentificacion" autoFocus value={invoiceId} onChange={(event) => { setInvoiceId(event.target.value); setError(''); }} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-100">
                                        <option value="">{isInvoiceLoading ? 'Cargando facturas…' : 'Seleccionar factura'}</option>
                                        {invoices.map((invoice) => <option key={invoice.idVenta} value={invoice.idVenta}>{invoice.numeroFactura} · Pendiente {formatCurrency(invoice.saldoPendiente)}</option>)}
                                    </select>
                                    {invoiceError && <span role="alert" className="mt-2 block text-xs text-red-700">{invoiceError}</span>}
                                    {!isInvoiceLoading && !invoiceError && invoices.length === 0 && (
                                        <span className="mt-2 block text-xs text-slate-600">Este cliente no tiene facturas con saldo pendiente.</span>
                                    )}
                                </label>
                            ) : (
                                <label htmlFor="motivoGestionCobranza" className="block text-sm font-medium text-slate-700">
                                    Motivo <span className="text-red-500">*</span>
                                    <textarea id="motivoGestionCobranza" autoFocus maxLength={200} required rows={3} value={reason} onChange={(event) => { setReason(event.target.value); setError(''); }} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-100" placeholder="Indicá el motivo de esta acción..." />
                                </label>
                            )}
                            {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
                            <div className={`flex flex-wrap justify-end gap-2 border-t pt-3 ${isDestructiveAction ? 'border-red-200' : 'border-blue-200'}`}>
                                <button type="button" onClick={() => setAction('')} disabled={isSaving} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:opacity-60">Cancelar</button>
                                <button
                                    type="submit"
                                    disabled={isSaving || (action === 'identificar' && (isInvoiceLoading || invoices.length === 0))}
                                    className={`rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm transition focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-60 ${
                                        isDestructiveAction
                                            ? 'bg-red-700 hover:bg-red-800 focus-visible:ring-red-200'
                                            : 'bg-blue-700 hover:bg-blue-800 focus-visible:ring-blue-200'
                                    }`}
                                >
                                    {isSaving
                                        ? 'Guardando…'
                                        : action === 'identificar'
                                            ? 'Asociar factura'
                                            : action === 'rechazar'
                                                ? 'Confirmar rechazo'
                                                : 'Confirmar anulación'}
                                </button>
                            </div>
                        </form>
                    )}

                    {error && !action && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
                </div>

                {hasActions && !action && (
                    <footer className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-wrap gap-2">
                            {canReject && (
                                <button type="button" onClick={() => startAction('rechazar')} className="rounded-lg border border-red-300 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-100">Rechazar</button>
                            )}
                            {canAnnul && (
                                <button type="button" onClick={() => startAction('anular')} className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-800 transition hover:bg-red-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-100">Anular</button>
                            )}
                        </div>
                        <div className="flex flex-wrap justify-end gap-2">
                            {canIdentify && (
                                <button type="button" onClick={() => startAction('identificar')} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">Asociar factura</button>
                            )}
                            {canValidate && (
                                <button type="button" onClick={onValidate} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">Validar cobranza</button>
                            )}
                        </div>
                    </footer>
                )}
            </section>
        </div>
    );
}

function Detail({ label, value, className = '' }) {
    return <div className={`rounded-xl border border-slate-200 bg-white p-3 ${className}`}>
        <dt className="text-xs font-medium text-slate-500">{label}</dt>
        <dd className="mt-1 break-words text-sm font-semibold text-slate-900">{value}</dd>
    </div>;
}

function AmountDetail({ label, value, tone }) {
    const tones = {
        blue: 'border-blue-100 bg-blue-50 text-blue-950',
        green: 'border-emerald-100 bg-emerald-50 text-emerald-950',
        amber: 'border-amber-100 bg-amber-50 text-amber-950',
        slate: 'border-slate-200 bg-slate-50 text-slate-900',
    };

    return (
        <div className={`rounded-xl border p-4 ${tones[tone]}`}>
            <dt className="text-xs font-medium opacity-75">{label}</dt>
            <dd className="mt-2 break-words text-lg font-bold">{value}</dd>
        </div>
    );
}

function ReceiptIcon() {
    return (
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M8 3.75h6l4 4v12.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15.5a1 1 0 0 1 1-1h1Zm5 0v4h4m-8 4h6m-6 3h6m-6 3h4" />
        </svg>
    );
}

