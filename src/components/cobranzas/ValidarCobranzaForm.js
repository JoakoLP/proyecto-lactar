"use client";

import { useState } from 'react';

export default function ValidarCobranzaForm({ collection, outstandingBalance, onCancel, onSave, onUpload }) {
    const [amount, setAmount] = useState(String(collection.montoValidado ?? collection.montoInformado));
    const [error, setError] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [receipt, setReceipt] = useState(null);
    const [hasReceipt, setHasReceipt] = useState(collection.tieneComprobante);

    const handleSubmit = async (event) => {
        event.preventDefault();
        const validatedAmount = Number(amount);

        if (!Number.isFinite(validatedAmount) || validatedAmount <= 0) {
            setError('Ingresá un monto validado mayor a cero.');
            return;
        }

        setIsSaving(true);
        try {
            if (receipt && !hasReceipt) {
                await onUpload(collection.id, receipt);
                setHasReceipt(true);
                setReceipt(null);
            }
            await onSave({ ...collection, montoValidado: validatedAmount });
        } catch (saveError) {
            setError(saveError.message || 'No se pudo validar la cobranza.');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Conciliación</p>
                    <h3 id="cobranza-form-title" className="mt-1 text-xl font-bold text-slate-950">Validar cobranza</h3>
                    <p className="mt-1 text-sm text-slate-500">{collection.numeroFactura || 'Sin factura asociada'} · {collection.cliente}</p>
                </div>
                <button type="button" onClick={onCancel} disabled={isSaving} className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:cursor-not-allowed disabled:opacity-50" aria-label="Cerrar formulario"><CloseIcon /></button>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm">
                <div>
                    <dt className="text-xs text-slate-500">Monto informado</dt>
                    <dd className="mt-1 font-bold text-slate-900">{formatCurrency(collection.montoInformado)}</dd>
                </div>
                <div>
                    <dt className="text-xs text-slate-500">Saldo pendiente antes de validar</dt>
                    <dd className="mt-1 font-bold text-slate-900">{formatCurrency(outstandingBalance)}</dd>
                </div>
            </dl>

            <label htmlFor="montoValidado" className="block text-sm font-semibold text-slate-700">
                <span className="mb-2 block tracking-[0.01em]">Monto validado <span className="text-red-500">*</span></span>
                <input id="montoValidado" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value); setError(''); }} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition focus:border-blue-500 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-100 placeholder:text-slate-400" autoFocus aria-required="true" />
            </label>

            <div className="rounded-xl border border-slate-200 p-4">
                {hasReceipt ? (
                    <p className="text-sm text-emerald-700">Hay un comprobante adjunto a esta cobranza.</p>
                ) : (
                    <label htmlFor="comprobanteValidacion" className="block text-sm font-semibold text-slate-700">
                        <span className="mb-2 block">Adjuntar comprobante (opcional)</span>
                        <input id="comprobanteValidacion" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setReceipt(event.target.files?.[0] || null)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-blue-700" />
                        <span className="mt-1 block text-xs font-normal text-slate-500">PDF, JPG o PNG · máximo 5 MB</span>
                    </label>
                )}
            </div>

            <p className="text-xs leading-5 text-slate-500">Se calcula el estado y el saldo a favor al guardar, considerando todos los pagos conciliados de esta factura.</p>
            {error && <p role="alert" aria-live="assertive" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{error}</p>}

            <div className="flex gap-3 border-t border-slate-200 pt-4">
                <button type="button" onClick={onCancel} disabled={isSaving} className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:cursor-not-allowed disabled:opacity-50">Cancelar</button>
                <button type="submit" disabled={isSaving} className="flex-1 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:cursor-wait disabled:opacity-60">{isSaving ? 'Guardando...' : 'Guardar validación'}</button>
            </div>
        </form>
    );
}

function formatCurrency(value) { return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(value); }
function CloseIcon() { return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18 18 6M6 6l12 12" /></svg>; }