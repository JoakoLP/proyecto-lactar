"use client";

import { useEffect, useMemo, useState } from 'react';
import CobranzaTable from '@/components/cobranzas/CobranzaTable';
import ValidarCobranzaForm from '@/components/cobranzas/ValidarCobranzaForm';
import SummaryCard, { formatCurrency } from '@/components/ui/SummaryCard';
import { ClockIcon, CheckIcon, WalletIcon, CashIcon, CloseIcon } from '@/components/ui/Icons';
import { createCobranza, getCatalogosCobranza, getCobranzas, validateCobranza } from '@/services/cobranzas';

function today() {
    const date = new Date();
    const offset = date.getTimezoneOffset();
    return new Date(date.getTime() - offset * 60 * 1000).toISOString().slice(0, 10);
}

export default function CobranzasPage() {
    const [collections, setCollections] = useState([]);
    const [clients, setClients] = useState([]);
    const [paymentMethods, setPaymentMethods] = useState([]);
    const [users, setUsers] = useState([]);
    const [filter, setFilter] = useState('Todos');
    const [selectedCollection, setSelectedCollection] = useState(null);
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [importedFileName, setImportedFileName] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [isCatalogLoading, setIsCatalogLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [catalogError, setCatalogError] = useState('');
    const [formError, setFormError] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);
    const [newCollection, setNewCollection] = useState({
        idCliente: '',
        numeroFactura: '',
        montoInformado: '',
        fecha: today(),
        idMedioPago: '',
        idUsuario: '',
        observaciones: '',
    });

    useEffect(() => {
        const controller = new AbortController();

        getCobranzas({ signal: controller.signal })
            .then(setCollections)
            .catch((error) => {
                if (error.name !== 'AbortError') setLoadError(error.message);
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsLoading(false);
            });

        getCatalogosCobranza({ signal: controller.signal })
            .then((catalogos) => {
                setClients(catalogos.clientes);
                setPaymentMethods(catalogos.mediosPago);
                setUsers(catalogos.usuarios);
            })
            .catch((error) => {
                if (error.name !== 'AbortError') setCatalogError(error.message);
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsCatalogLoading(false);
            });

        return () => controller.abort();
    }, [refreshKey]);

    const filteredCollections = useMemo(() => collections.filter((collection) => filter === 'Todos' || collection.estado === filter), [collections, filter]);
    const pendingCount = collections.filter((collection) => collection.estado === 'Pendiente de validación').length;
    const validatedCount = collections.filter((collection) => collection.estado === 'Validada').length;
    const favorCount = collections.filter((collection) => collection.estado === 'Con saldo a favor').length;
    const totalPending = collections.filter((collection) => collection.estado === 'Pendiente de validación').reduce((total, collection) => total + collection.montoInformado, 0);
    const totalFavor = collections.reduce((total, collection) => total + collection.saldoAFavor, 0);
    const outstandingBalance = selectedCollection?.saldoPendiente || 0;

    const saveValidation = async (collection) => {
        const updated = await validateCobranza(collection.id, collection.montoValidado);
        setCollections(await getCobranzas());
        setSelectedCollection(null);
    };

    const retryLoad = () => {
        setIsLoading(true);
        setIsCatalogLoading(true);
        setLoadError('');
        setCatalogError('');
        setRefreshKey((key) => key + 1);
    };

    const handleCreateCollection = async (event) => {
        event.preventDefault();
        setFormError('');
        setIsSaving(true);

        try {
            await createCobranza(newCollection);
            setCollections(await getCobranzas());
            setIsCreateOpen(false);
            setNewCollection({
                idCliente: '',
                numeroFactura: '',
                montoInformado: '',
                fecha: today(),
                idMedioPago: '',
                idUsuario: '',
                observaciones: '',
            });
        } catch (error) {
            setFormError(error.message || 'No se pudo registrar la cobranza.');
        } finally {
            setIsSaving(false);
        }
    };

    const handleImport = (event) => {
        const file = event.target.files?.[0];
        if (file) {
            setImportedFileName(file.name);
        }
        event.target.value = '';
    };

    return (
        <div className="space-y-6">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h2 className="text-2xl font-bold tracking-tight text-slate-950">Cobranzas</h2>
                    <p className="mt-1 text-sm text-slate-500">Revisión y conciliación de pagos informados.</p>
                </div>
                <div className="flex flex-wrap gap-3">
                    <label className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-within:ring-4 focus-within:ring-blue-100">
                        <input aria-label="Importar cobros desde Excel" type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleImport} />
                        Importar Excel
                    </label>
                    <button type="button" onClick={() => { setFormError(''); setIsCreateOpen(true); }} className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">+ Nueva cobranza</button>
                </div>
            </header>

            {loadError && (
                <div role="alert" className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between">
                    <span>No se pudieron cargar las cobranzas: {loadError}</span>
                    <button type="button" onClick={retryLoad} className="font-bold underline">Reintentar</button>
                </div>
            )}
            {catalogError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">No se pudieron cargar los datos para registrar cobranzas: {catalogError}</div>}

            {importedFileName && (
                <div aria-live="polite" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                    Archivo importado: <span className="font-semibold">{importedFileName}</span>
                </div>
            )}

            <div className="grid border-y border-slate-200 bg-white sm:grid-cols-4">
                <SummaryCard label="Pendientes" value={pendingCount} detail="por validar" icon={<ClockIcon />} color="amber" />
                <SummaryCard label="Validadas" value={validatedCount} detail={validatedCount === 1 ? "validada" : "validadas"} icon={<CheckIcon />} color="green" />
                <SummaryCard label="Saldo a favor" value={favorCount} detail={favorCount === 1 ? "caso" : "casos"} icon={<WalletIcon />} color="violet" />
                <SummaryCard label="Monto pendiente" value={formatCurrency(totalPending)} detail="informado" icon={<CashIcon />} color="blue" />
            </div>

            {favorCount > 0 && (
                <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-800">
                    Hay <span className="font-bold">{favorCount}</span> cobranza(s) con saldo a favor por un total de <span className="font-bold">{formatCurrency(totalFavor)}</span>.
                </div>
            )}

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-4 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
                    <div><h3 className="font-bold text-slate-950">Validación de cobranzas</h3><p className="mt-1 text-xs text-slate-500">{filteredCollections.length} resultados visibles</p></div>
                    <label className="block">
                        <span className="sr-only">Filtrar cobranzas por estado</span>
                        <select aria-label="Filtrar cobranzas por estado" value={filter} onChange={(event) => setFilter(event.target.value)} className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"><option>Todos</option><option>Pendiente de validación</option><option>Validada</option><option>Parcial</option><option>Con saldo a favor</option><option>No identificada</option><option>Rechazada</option><option>Anulada</option></select>
                    </label>
                </div>
                {isLoading ? <div className="px-6 py-16 text-center text-sm text-slate-500">Cargando cobranzas...</div> : <CobranzaTable collections={filteredCollections} onValidate={setSelectedCollection} />}
            </section>

            {selectedCollection && <div className="fixed inset-0 z-30 flex justify-end bg-slate-950/30 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="cobranza-form-title"><aside className="h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-2xl"><ValidarCobranzaForm collection={selectedCollection} outstandingBalance={outstandingBalance} onCancel={() => setSelectedCollection(null)} onSave={saveValidation} /></aside></div>}

            {isCreateOpen && (
                <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="new-cobranza-title">
                    <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
                        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                            <div>
                                <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Registro</p>
                                <h3 id="new-cobranza-title" className="mt-1 text-xl font-bold text-slate-950">Nueva cobranza</h3>
                            </div>
                            <button type="button" onClick={() => setIsCreateOpen(false)} className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200" aria-label="Cerrar formulario"><CloseIcon /></button>
                        </div>

                        <form onSubmit={handleCreateCollection} className="mt-5 space-y-4" noValidate>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label htmlFor="clienteCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Cliente</span>
                                    <select id="clienteCobranza" value={newCollection.idCliente} onChange={(event) => setNewCollection((current) => ({ ...current, idCliente: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" required disabled={isCatalogLoading || clients.length === 0}>
                                        <option value="">Seleccionar cliente</option>
                                        {clients.map((client) => <option key={client.idCliente} value={client.idCliente}>{client.razonSocial}</option>)}
                                    </select>
                                </label>
                                <label htmlFor="facturaCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Factura asociada (opcional)</span>
                                    <input id="facturaCobranza" value={newCollection.numeroFactura} onChange={(event) => setNewCollection((current) => ({ ...current, numeroFactura: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" placeholder="Número exacto de factura" />
                                </label>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2">
                                <label htmlFor="montoCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Monto</span>
                                    <input id="montoCobranza" type="number" min="0.01" step="0.01" value={newCollection.montoInformado} onChange={(event) => setNewCollection((current) => ({ ...current, montoInformado: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" placeholder="150000" required />
                                </label>
                                <label htmlFor="fechaCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Fecha</span>
                                    <input id="fechaCobranza" type="date" value={newCollection.fecha} onChange={(event) => setNewCollection((current) => ({ ...current, fecha: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" required />
                                </label>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2">
                                <label htmlFor="medioCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Medio de pago</span>
                                    <select id="medioCobranza" value={newCollection.idMedioPago} onChange={(event) => setNewCollection((current) => ({ ...current, idMedioPago: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" required disabled={isCatalogLoading || paymentMethods.length === 0}>
                                        <option value="">Seleccionar medio de pago</option>
                                        {paymentMethods.map((method) => <option key={method.idMedioPago} value={method.idMedioPago}>{method.nombre}</option>)}
                                    </select>
                                </label>
                                <label htmlFor="usuarioCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Usuario registrante</span>
                                    <select id="usuarioCobranza" value={newCollection.idUsuario} onChange={(event) => setNewCollection((current) => ({ ...current, idUsuario: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" required disabled={isCatalogLoading || users.length === 0}>
                                        <option value="">Seleccionar usuario</option>
                                        {users.map((user) => <option key={user.idUsuario} value={user.idUsuario}>{user.nombre} {user.apellido}</option>)}
                                    </select>
                                </label>
                            </div>

                            {users.length === 0 && !isCatalogLoading && !catalogError && (
                                <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">No hay usuarios activos en la base. Para registrar una cobranza, primero debe existir un usuario activo; no se asignará uno ficticio.</p>
                            )}
                            {formError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{formError}</p>}

                            <label htmlFor="observacionesCobranza" className="block text-sm font-semibold text-slate-700">
                                <span className="mb-2 block">Observaciones</span>
                                <textarea id="observacionesCobranza" value={newCollection.observaciones} onChange={(event) => setNewCollection((current) => ({ ...current, observaciones: event.target.value }))} rows={4} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" placeholder="Detalle del pago, referencia, comentarios del vendedor..." />
                            </label>

                            <div className="flex gap-3 border-t border-slate-200 pt-4">
                                <button type="button" onClick={() => setIsCreateOpen(false)} disabled={isSaving} className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:opacity-50">Cancelar</button>
                                <button type="submit" disabled={isSaving || isCatalogLoading || Boolean(catalogError) || !clients.length || !paymentMethods.length || !users.length} className="flex-1 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-50">{isSaving ? 'Guardando...' : 'Guardar cobranza'}</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}