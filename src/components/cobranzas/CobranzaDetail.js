"use client";

import { useState } from 'react';
import { formatCollectionDate } from '@/components/cobranzas/CobranzaTable';
import CobranzaStatusBadge from '@/components/cobranzas/CobranzaStatusBadge';
import { formatCurrency } from '@/components/ui/SummaryCard';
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
    const [showMoreActions, setShowMoreActions] = useState(false);
    const canReject = canManage && ['No identificada', 'Pendiente de validación'].includes(collection.estado);
    const canAnnul = canManage && !['Anulada', 'Rechazada'].includes(collection.estado);
    const hasMoreActions = canReject || canAnnul;

    const startAction = (nextAction) => {
        setAction(nextAction);
        setReason('');
        setError('');
        setShowMoreActions(false);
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
            setShowMoreActions(false);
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
                    <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 transition hover:bg-white hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200" aria-label="Cerrar detalle">
                        <span aria-hidden="true">×</span>
                    </button>
                </header>

                <div className="space-y-6 p-6">
                    <section aria-labelledby="cobranza-montos-title">
                        <h4 id="cobranza-montos-title" className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Resumen de montos</h4>
                        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <AmountDetail label="Monto informado" value={formatCurrency(collection.montoInformado)} tone="blue" />
                            <AmountDetail
                                label="Monto validado"
                                value={collection.montoValidado === null ? 'Pendiente' : formatCurrency(collection.montoValidado)}
                                tone={collection.montoValidado === null ? 'amber' : 'green'}
                            />
                            <AmountDetail label="Total de factura" value={collection.totalFactura ? formatCurrency(collection.totalFactura) : 'Sin factura'} tone="slate" />
                            <AmountDetail
                                label="Saldo pendiente"
                                value={collection.idVenta ? formatCurrency(collection.saldoPendiente) : 'Sin factura'}
                                tone={!collection.idVenta ? 'slate' : collection.saldoPendiente > 0 ? 'amber' : 'green'}
                            />
                        </dl>
                    </section>

                    <section aria-labelledby="cobranza-datos-title">
                        <h4 id="cobranza-datos-title" className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-slate-500">Datos de la cobranza</h4>
                        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <Detail label="Fecha" value={formatCollectionDate(collection.fecha)} />
                            <div className="rounded-xl border border-slate-200 bg-white p-3">
                                <dt className="text-xs font-medium text-slate-500">Estado</dt>
                                <dd className="mt-2"><CobranzaStatusBadge status={collection.estado} /></dd>
                            </div>
                            <Detail label="Medio de pago" value={collection.medioPago} />
                            {collection.condicionComercial && <Detail label="Condición comercial" value={collection.condicionComercial} />}
                        </dl>
                    </section>

                    <section className={`grid gap-3 ${collection.motivoGestion ? 'sm:grid-cols-2' : ''}`}>
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                            <h4 className="text-xs font-bold uppercase tracking-[0.1em] text-slate-500">Observaciones</h4>
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">{collection.observaciones || 'Sin observaciones'}</p>
                        </div>
                        {collection.motivoGestion && (
                            <div className={`rounded-xl border p-4 ${collection.estado === 'Anulada' || collection.estado === 'Rechazada' ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-slate-50/70'}`}>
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
                        <form onSubmit={submitAction} className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                            <h4 className="text-sm font-bold text-amber-950">
                                {action === 'identificar' ? 'Asociar factura' : action === 'rechazar' ? 'Rechazar cobranza' : 'Anular cobranza'}
                            </h4>
                            {action === 'rechazar' && (
                                <p className="text-sm leading-5 text-amber-900">Se usa para descartar un pago informado que todavía no fue conciliado; no modifica el saldo del cliente.</p>
                            )}
                            {action === 'anular' && (
                                <p className="text-sm leading-5 text-amber-900">Deja sin efecto una cobranza registrada. Si ya fue validada, también revierte el monto aplicado al saldo del cliente.</p>
                            )}
                            {action === 'identificar' ? (
                                <label htmlFor="facturaIdentificacion" className="block text-sm font-medium text-slate-700">
                                    Factura pendiente
                                    <select id="facturaIdentificacion" value={invoiceId} onChange={(event) => setInvoiceId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 focus:border-blue-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-100">
                                        <option value="">{isInvoiceLoading ? 'Cargando facturas…' : 'Seleccionar factura'}</option>
                                        {invoices.map((invoice) => <option key={invoice.idVenta} value={invoice.idVenta}>{invoice.numeroFactura} · Pendiente {formatCurrency(invoice.saldoPendiente)}</option>)}
                                    </select>
                                    {invoiceError && <span role="alert" className="mt-2 block text-xs text-red-700">{invoiceError}</span>}
                                </label>
                            ) : (
                                <label htmlFor="motivoGestionCobranza" className="block text-sm font-medium text-slate-700">
                                    Motivo
                                    <textarea id="motivoGestionCobranza" maxLength={200} required rows={3} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 focus:border-blue-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-100" />
                                </label>
                            )}
                            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                            <div className="flex flex-wrap justify-end gap-2 border-t border-amber-200 pt-3">
                                <button type="button" onClick={() => setAction('')} disabled={isSaving} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:opacity-60">Cancelar</button>
                                <button type="submit" disabled={isSaving || (action === 'identificar' && (isInvoiceLoading || invoices.length === 0))} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-60">{isSaving ? 'Guardando…' : 'Confirmar'}</button>
                            </div>
                        </form>
                    )}

                    {error && !action && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
                </div>

                <footer className="border-t border-slate-200 bg-slate-50 px-6 py-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200">Cerrar</button>
                        <div className="flex flex-wrap justify-end gap-2">
                            {canManage && collection.estado === 'Pendiente de validación' && collection.idVenta && !action && (
                                <button type="button" onClick={onValidate} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">Validar</button>
                            )}
                            {canManage && collection.estado === 'No identificada' && !action && (
                                <button type="button" onClick={() => startAction('identificar')} className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">Asociar factura</button>
                            )}
                            {hasMoreActions && !action && (
                                <button type="button" onClick={() => setShowMoreActions((isOpen) => !isOpen)} aria-expanded={showMoreActions} aria-controls="cobranza-more-actions" className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200">
                                    {showMoreActions ? 'Ocultar acciones' : 'Más acciones'}
                                </button>
                            )}
                        </div>
                    </div>
                    {showMoreActions && !action && (
                        <section id="cobranza-more-actions" className="mt-4 border-t border-slate-200 pt-4" aria-label="Acciones adicionales de cobranza">
                            <p className="text-xs leading-5 text-slate-600">Rechazar descarta un pago aún no conciliado. Anular deja sin efecto una cobranza registrada y, si estaba validada, revierte el monto aplicado al saldo del cliente.</p>
                            <div className="mt-3 flex flex-wrap justify-end gap-2">
                                {canReject && (
                                    <button type="button" onClick={() => startAction('rechazar')} className="rounded-lg border border-rose-300 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-100">Rechazar cobranza</button>
                                )}
                                {canAnnul && (
                                    <button type="button" onClick={() => startAction('anular')} className="rounded-lg bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200">Anular cobranza</button>
                                )}
                            </div>
                        </section>
                    )}
                </footer>
            </section>
        </div>
    );
}

function Detail({ label, value }) {
    return <div className="rounded-xl border border-slate-200 bg-white p-3">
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

