"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import CobranzaTable, { formatCollectionDate, formatCurrency as formatCobranzaCurrency, normalizeSearchText } from '@/components/cobranzas/CobranzaTable';
import CobranzaDetail from '@/components/cobranzas/CobranzaDetail';
import ValidarCobranzaForm from '@/components/cobranzas/ValidarCobranzaForm';
import SummaryCard, { formatCurrency } from '@/components/ui/SummaryCard';
import { ClockIcon, CheckIcon, WalletIcon, CashIcon, CloseIcon, SearchIcon } from '@/components/ui/Icons';
import {
    createCobranza,
    getCatalogosCobranza,
    getCobranzas,
    getFacturasPendientes,
    manageCobranza,
    uploadCobranzaReceipt,
    validateCobranza,
} from '@/services/cobranzas';
import { getCurrentUser } from '@/services/auth';
import { ROLES } from '@/utils/permissions';

function today() {
    const date = new Date();
    const offset = date.getTimezoneOffset();
    return new Date(date.getTime() - offset * 60 * 1000).toISOString().slice(0, 10);
}

export default function CobranzasPage() {
    const [collections, setCollections] = useState([]);
    const [clients, setClients] = useState([]);
    const [paymentMethods, setPaymentMethods] = useState([]);
    const [canValidate, setCanValidate] = useState(false);
    const [filter, setFilter] = useState('Todos');
    const [search, setSearch] = useState('');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [selectedCollection, setSelectedCollection] = useState(null);
    const [selectedDetail, setSelectedDetail] = useState(null);
    const [pendingInvoices, setPendingInvoices] = useState([]);
    const [isInvoiceLoading, setIsInvoiceLoading] = useState(false);
    const [invoiceError, setInvoiceError] = useState('');
    const invoiceRequestRef = useRef(null);
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [isCatalogLoading, setIsCatalogLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [loadError, setLoadError] = useState('');
    const [catalogError, setCatalogError] = useState('');
    const [permissionError, setPermissionError] = useState('');
    const [formError, setFormError] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);
    const [newCollection, setNewCollection] = useState({
        idCliente: '',
        idVenta: '',
        montoInformado: '',
        fecha: today(),
        idMedioPago: '',
        comprobante: null,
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
            })
            .catch((error) => {
                if (error.name !== 'AbortError') setCatalogError(error.message);
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsCatalogLoading(false);
            });

        getCurrentUser({ signal: controller.signal })
            .then((user) => setCanValidate(user.rol === ROLES.ADMIN))
            .catch((error) => {
                if (error.name !== 'AbortError') setPermissionError(error.message);
            });

        return () => controller.abort();
    }, [refreshKey]);

    useEffect(() => () => invoiceRequestRef.current?.abort(), []);

    const loadPendingInvoices = (idCliente) => {
        invoiceRequestRef.current?.abort();
        if (!idCliente) {
            setPendingInvoices([]);
            setInvoiceError('');
            setIsInvoiceLoading(false);
            return;
        }

        const controller = new AbortController();
        invoiceRequestRef.current = controller;
        setIsInvoiceLoading(true);
        setInvoiceError('');
        getFacturasPendientes(idCliente, { signal: controller.signal })
            .then(setPendingInvoices)
            .catch((error) => {
                if (error.name !== 'AbortError') setInvoiceError(error.message);
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsInvoiceLoading(false);
            });
    };

    const filteredCollections = useMemo(() => {
        const normalizedSearch = normalizeSearchText(search);
        return collections.filter((collection) => {
            const matchesSearch = !normalizedSearch || [
                collection.codigo,
                collection.id,
                collection.cliente,
                collection.numeroFactura,
                collection.fecha,
                formatCollectionDate(collection.fecha),
            ].some((value) => normalizeSearchText(value).includes(normalizedSearch));
            const matchesStatus = filter === 'Todos' || collection.estado === filter;
            const matchesFrom = !dateFrom || collection.fecha >= dateFrom;
            const matchesTo = !dateTo || collection.fecha <= dateTo;
            return matchesSearch && matchesStatus && matchesFrom && matchesTo;
        });
    }, [collections, dateFrom, dateTo, filter, search]);
    const pendingCount = collections.filter((collection) => collection.estado === 'Pendiente de validación').length;
    const validatedCount = collections.filter((collection) => collection.estado === 'Validada').length;
    const favorCount = collections.filter((collection) => collection.estado === 'Con saldo a favor').length;
    const totalPending = collections.filter((collection) => collection.estado === 'Pendiente de validación').reduce((total, collection) => total + collection.montoInformado, 0);
    const totalFavor = collections.reduce((total, collection) => total + collection.saldoAFavor, 0);
    const outstandingBalance = selectedCollection?.saldoPendiente || 0;
    const selectedClient = clients.find((client) => String(client.idCliente) === String(newCollection.idCliente));

    const saveValidation = async (collection) => {
        await validateCobranza(collection.id, {
            montoValidado: collection.montoValidado,
        });
        setCollections(await getCobranzas());
        setSelectedCollection(null);
    };

    const attachReceipt = async (idCobranza, file) => {
        await uploadCobranzaReceipt(idCobranza, file);
        setCollections((current) => current.map((item) => item.id === idCobranza
            ? { ...item, tieneComprobante: true }
            : item));
        setSelectedCollection((current) => current && current.id === idCobranza
            ? { ...current, tieneComprobante: true }
            : current);
    };

    const openCollectionDetail = (collection) => {
        setSelectedDetail(collection);
        loadPendingInvoices(collection.estado === 'No identificada' ? collection.idCliente : '');
    };

    const manageSelectedCollection = async (action) => {
        if (!selectedDetail) return;
        await manageCobranza(selectedDetail.id, action);
        setCollections(await getCobranzas());
        setSelectedDetail(null);
        setPendingInvoices([]);
    };

    const retryLoad = () => {
        setIsLoading(true);
        setIsCatalogLoading(true);
        setLoadError('');
        setCatalogError('');
        setPermissionError('');
        setCanValidate(false);
        setRefreshKey((key) => key + 1);
    };

    const resetCreateModalState = () => {
        invoiceRequestRef.current?.abort();
        setFormError('');
        setPendingInvoices([]);
        setInvoiceError('');
        setIsInvoiceLoading(false);
        setNewCollection({
            idCliente: '',
            idVenta: '',
            montoInformado: '',
            fecha: today(),
            idMedioPago: '',
            comprobante: null,
            observaciones: '',
        });
    };

    const openCreateModal = () => {
        resetCreateModalState();
        setIsCreateOpen(true);
    };

    const closeCreateModal = () => {
        if (isSaving) return;
        setIsCreateOpen(false);
        resetCreateModalState();
    };

    const handleCreateCollection = async (event) => {
        event.preventDefault();
        setFormError('');
        setIsSaving(true);

        try {
            await createCobranza(newCollection);
            setCollections(await getCobranzas());
            setIsCreateOpen(false);
            resetCreateModalState();
        } catch (error) {
            setFormError(error.message || 'No se pudo registrar la cobranza.');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="space-y-6">
            <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h2 className="text-2xl font-bold tracking-tight text-slate-950">Cobranzas</h2>
                    <p className="mt-1 text-sm text-slate-500">Revisión y conciliación de pagos informados.</p>
                </div>
                <div className="flex flex-wrap gap-3">
                    <button type="button" onClick={openCreateModal} className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">+ Nueva cobranza</button>
                </div>
            </header>

            {loadError && (
                <div role="alert" className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between">
                    <span>No se pudieron cargar las cobranzas: {loadError}</span>
                    <button type="button" onClick={retryLoad} className="font-bold underline">Reintentar</button>
                </div>
            )}
            {catalogError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">No se pudieron cargar los datos para registrar cobranzas: {catalogError}</div>}
            {permissionError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">No se pudieron verificar los permisos de conciliación: {permissionError}</div>}

            {!isLoading && !loadError && (
                <div className="grid overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm sm:grid-cols-2 xl:grid-cols-4">
                    <SummaryCard label="Pendientes" value={pendingCount} detail="por validar" icon={<ClockIcon />} color="amber" />
                    <SummaryCard label="Validadas" value={validatedCount} detail={validatedCount === 1 ? "validada" : "validadas"} icon={<CheckIcon />} color="green" />
                    <SummaryCard label="Saldo a favor" value={favorCount} detail={favorCount === 1 ? "caso" : "casos"} icon={<WalletIcon />} color="violet" />
                    <SummaryCard label="Monto pendiente" value={formatCurrency(totalPending)} detail="informado" icon={<CashIcon />} color="blue" />
                </div>
            )}

            {!loadError && favorCount > 0 && (
                <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-800">
                    Hay <span className="font-bold">{favorCount}</span> cobranza(s) con saldo a favor por un total de <span className="font-bold">{formatCobranzaCurrency(totalFavor)}</span>.
                </div>
            )}

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-4 border-b border-slate-200 p-5 lg:flex-row lg:items-center lg:justify-between">
                    <div><h3 className="font-bold text-slate-950">Listado de cobranzas</h3>{!loadError && <p className="mt-1 text-xs text-slate-500">{filteredCollections.length} resultados visibles</p>}</div>
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                        <label className="relative block">
                            <span className="sr-only">Buscar por código, cliente o factura</span>
                            <SearchIcon />
                            <input type="search" aria-label="Buscar cobranzas por código, cliente o factura" value={search} onChange={(event) => setSearch(event.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100 sm:w-64" placeholder="Código, cliente o factura" />
                        </label>
                        <label className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-500 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
                            <span>Desde</span>
                            <input type="date" aria-label="Fecha desde" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="bg-transparent text-sm font-normal text-slate-700 outline-none" />
                        </label>
                        <label className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-500 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100">
                            <span>Hasta</span>
                            <input type="date" aria-label="Fecha hasta" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="bg-transparent text-sm font-normal text-slate-700 outline-none" />
                        </label>
                        <label className="block">
                            <span className="sr-only">Filtrar cobranzas por estado</span>
                            <select aria-label="Filtrar cobranzas por estado" value={filter} onChange={(event) => setFilter(event.target.value)} className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"><option>Todos</option><option>Pendiente de validación</option><option>Validada</option><option>Parcial</option><option>Con saldo a favor</option><option>No identificada</option><option>Rechazada</option><option>Anulada</option></select>
                        </label>
                        {(search || dateFrom || dateTo || filter !== 'Todos') && (
                            <button type="button" onClick={() => { setSearch(''); setDateFrom(''); setDateTo(''); setFilter('Todos'); }} className="h-10 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200">
                                Limpiar filtros
                            </button>
                        )}
                    </div>
                </div>
                {isLoading
                    ? <div className="px-6 py-16 text-center text-sm text-slate-500">Cargando cobranzas...</div>
                    : loadError
                        ? <div className="px-6 py-16 text-center text-sm text-slate-500">No es posible mostrar el listado hasta resolver el error de carga.</div>
                        : <CobranzaTable collections={filteredCollections} onView={openCollectionDetail} />}
            </section>

            {selectedCollection && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="cobranza-form-title"><div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"><ValidarCobranzaForm collection={selectedCollection} outstandingBalance={outstandingBalance} onCancel={() => setSelectedCollection(null)} onSave={saveValidation} onUpload={attachReceipt} /></div></div>}

            {selectedDetail && (
                <CobranzaDetail
                    collection={selectedDetail}
                    canManage={canValidate}
                    invoices={pendingInvoices}
                    isInvoiceLoading={isInvoiceLoading}
                    invoiceError={invoiceError}
                    onClose={() => setSelectedDetail(null)}
                    onValidate={() => { setSelectedCollection(selectedDetail); setSelectedDetail(null); }}
                    onManage={manageSelectedCollection}
                />
            )}

            {isCreateOpen && (
                <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="new-cobranza-title">
                    <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
                        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
                            <div>
                                <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-600">Registro</p>
                                <h3 id="new-cobranza-title" className="mt-1 text-xl font-bold text-slate-950">Nueva cobranza</h3>
                                <p className="mt-1 text-sm text-slate-500">Los campos marcados con * son obligatorios.</p>
                            </div>
                            <button type="button" onClick={closeCreateModal} disabled={isSaving} className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:opacity-50" aria-label="Cerrar formulario"><CloseIcon /></button>
                        </div>

                        <form onSubmit={handleCreateCollection} className="mt-5 space-y-4" noValidate>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label htmlFor="clienteCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Cliente <span className="text-red-500">*</span></span>
                                    <select id="clienteCobranza" value={newCollection.idCliente} onChange={(event) => { setNewCollection((current) => ({ ...current, idCliente: event.target.value, idVenta: '' })); loadPendingInvoices(event.target.value); }} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" required disabled={isCatalogLoading || clients.length === 0}>
                                        <option value="">Seleccionar cliente</option>
                                        {clients.map((client) => <option key={client.idCliente} value={client.idCliente}>{client.razonSocial}</option>)}
                                    </select>
                                    {selectedClient?.condicionComercial && <span className="mt-2 block text-xs font-normal text-slate-500">Condición comercial: {selectedClient.condicionComercial}</span>}
                                </label>
                                <label htmlFor="facturaCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Factura asociada (opcional)</span>
                                    <select id="facturaCobranza" value={newCollection.idVenta} onChange={(event) => setNewCollection((current) => ({ ...current, idVenta: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" disabled={!newCollection.idCliente || isInvoiceLoading}>
                                        <option value="">Sin factura asociada</option>
                                        {pendingInvoices.map((invoice) => <option key={invoice.idVenta} value={invoice.idVenta}>{invoice.numeroFactura} · Pendiente {formatCobranzaCurrency(invoice.saldoPendiente)}</option>)}
                                    </select>
                                    {isInvoiceLoading && <span className="mt-2 block text-xs font-normal text-slate-500">Buscando facturas pendientes...</span>}
                                    {invoiceError && <span role="alert" className="mt-2 block text-xs font-normal text-red-700">{invoiceError}</span>}
                                    {!isInvoiceLoading && newCollection.idCliente && !invoiceError && pendingInvoices.length === 0 && <span className="mt-2 block text-xs font-normal text-slate-500">No hay facturas pendientes; se registrará como no identificada.</span>}
                                </label>
                            </div>

                            <div className="grid gap-4 sm:grid-cols-2">
                                <label htmlFor="montoCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Monto <span className="text-red-500">*</span></span>
                                    <input id="montoCobranza" type="number" min="0.01" step="0.01" value={newCollection.montoInformado} onChange={(event) => setNewCollection((current) => ({ ...current, montoInformado: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" placeholder="150000" required />
                                </label>
                                <label htmlFor="fechaCobranza" className="block text-sm font-semibold text-slate-700">
                                    <span className="mb-2 block">Fecha <span className="text-red-500">*</span></span>
                                    <input id="fechaCobranza" type="date" value={newCollection.fecha} onChange={(event) => setNewCollection((current) => ({ ...current, fecha: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" required />
                                </label>
                            </div>

                            <label htmlFor="comprobanteCobranza" className="block text-sm font-semibold text-slate-700">
                                <span className="mb-2 block">Comprobante (opcional)</span>
                                <input id="comprobanteCobranza" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setNewCollection((current) => ({ ...current, comprobante: event.target.files?.[0] || null }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-blue-700" />
                                <span className="mt-1 block text-xs font-normal text-slate-500">PDF, JPG o PNG · máximo 5 MB</span>
                            </label>

                            <div className="grid gap-4 sm:grid-cols-2">
                                <label htmlFor="medioCobranza" className="block text-sm font-semibold text-slate-700 sm:col-span-2">
                                    <span className="mb-2 block">Medio de pago <span className="text-red-500">*</span></span>
                                    <select id="medioCobranza" value={newCollection.idMedioPago} onChange={(event) => setNewCollection((current) => ({ ...current, idMedioPago: event.target.value }))} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" required disabled={isCatalogLoading || paymentMethods.length === 0}>
                                        <option value="">Seleccionar medio de pago</option>
                                        {paymentMethods.map((method) => <option key={method.idMedioPago} value={method.idMedioPago}>{method.nombre}</option>)}
                                    </select>
                                </label>
                            </div>

                            <label htmlFor="observacionesCobranza" className="block text-sm font-semibold text-slate-700">
                                <span className="mb-2 block">Observaciones</span>
                                <textarea id="observacionesCobranza" maxLength={200} value={newCollection.observaciones} onChange={(event) => setNewCollection((current) => ({ ...current, observaciones: event.target.value }))} rows={4} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus-visible:ring-4 focus-visible:ring-blue-100" placeholder="Detalle del pago, referencia, comentarios del vendedor..." />
                            </label>

                            {formError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{formError}</p>}

                            <div className="flex gap-3 border-t border-slate-200 pt-4">
                                <button type="button" onClick={closeCreateModal} disabled={isSaving} className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:opacity-50">Cancelar</button>
                                <button type="submit" disabled={isSaving || isCatalogLoading || Boolean(catalogError) || !clients.length || !paymentMethods.length} className="flex-1 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-50">{isSaving ? 'Guardando...' : 'Guardar cobranza'}</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}