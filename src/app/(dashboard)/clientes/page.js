"use client";

import { useEffect, useMemo, useState } from 'react';
import ClienteForm from '@/components/clientes/ClienteForm';
import ClienteTable from '@/components/clientes/ClienteTable';
import { normalizeSearchText } from '@/components/cobranzas/CobranzaTable';
import SummaryCard, { formatCurrency } from '@/components/ui/SummaryCard';
import { PlusIcon, SearchIcon, UsersIcon, CheckIcon, AlertIcon, WalletIcon, CloseIcon } from '@/components/ui/Icons';
import { createCliente, deactivateCliente, getClientes, reactivateCliente, updateCliente } from '@/services/clientes';
import { getCurrentUser } from '@/services/auth';
import { ROLES } from '@/utils/permissions';

export default function ClientesPage() {
    const [clients, setClients] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [canManageClients, setCanManageClients] = useState(false);
    const [permissionError, setPermissionError] = useState('');
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState('Todos');
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingClient, setEditingClient] = useState(null);
    const [clientToToggle, setClientToToggle] = useState(null);
    const [statusError, setStatusError] = useState('');
    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        getClientes({ signal: controller.signal })
            .then(setClients)
            .catch((error) => {
                if (!controller.signal.aborted) {
                    setLoadError(error.message || 'No se pudieron cargar los clientes.');
                }
            })
            .finally(() => {
                if (!controller.signal.aborted) setIsLoading(false);
            });
        getCurrentUser({ signal: controller.signal })
            .then((user) => setCanManageClients(user.rol === ROLES.ADMIN))
            .catch((error) => {
                if (error.name !== 'AbortError') setPermissionError(error.message);
            });
        return () => controller.abort();
    }, []);

    const loadClients = async () => {
        setIsLoading(true);
        setLoadError('');
        try {
            setClients(await getClientes());
        } catch (error) {
            setLoadError(error.message || 'No se pudieron cargar los clientes.');
        } finally {
            setIsLoading(false);
        }
    };

    const filteredClients = useMemo(() => {
        const normalizedSearch = normalizeSearchText(search);
        const normalizedCuitSearch = normalizedSearch.replace(/-/g, '');
        return clients.filter((client) => {
            const matchesSearch = !normalizedSearch
                || normalizeSearchText(client.razonSocial).includes(normalizedSearch)
                || (normalizedCuitSearch && client.cuit.includes(normalizedCuitSearch));
            return matchesSearch && (filter === 'Todos' || client.estado === filter);
        });
    }, [clients, search, filter]);

    const openCreate = () => { setEditingClient(null); setIsFormOpen(true); };
    const openEdit = (client) => { setEditingClient(client); setIsFormOpen(true); };
    const requestStatusChange = (client) => {
        setStatusError('');
        setClientToToggle(client || null);
    };

    const confirmStatusChange = async () => {
        if (!clientToToggle) return;
        const isDeactivating = clientToToggle.estado === 'Activo';
        setIsUpdatingStatus(true);
        setStatusError('');
        try {
            if (isDeactivating) {
                await deactivateCliente(clientToToggle.id);
                setClients((current) => current.map((client) => client.id === clientToToggle.id
                    ? { ...client, estado: 'Inactivo' }
                    : client));
            } else {
                const updatedClient = await reactivateCliente(clientToToggle.id);
                setClients((current) => current.map((client) => client.id === updatedClient.id
                    ? updatedClient
                    : client));
            }
            if (editingClient && editingClient.id === clientToToggle.id) setIsFormOpen(false);
            setClientToToggle(null);
        } catch (error) {
            setStatusError(error.message || (isDeactivating ? 'No se pudo desactivar el cliente.' : 'No se pudo reactivar el cliente.'));
        } finally {
            setIsUpdatingStatus(false);
        }
    };

    const saveClient = async (client) => {
        const savedClient = client.id
            ? await updateCliente(client)
            : await createCliente(client);
        if (client.id) {
            setClients((current) => current.map((item) => item.id === savedClient.id ? savedClient : item));
        } else {
            setClients((current) => [...current, savedClient]);
        }
        setIsFormOpen(false);
    };

    const activeCount = clients.filter((client) => client.estado === 'Activo').length;
    const withBalance = clients.filter((client) => client.saldo < 0).length;
    const positiveBalance = clients.filter((client) => client.saldo > 0).reduce((total, client) => total + client.saldo, 0);

    return (
        <div className="space-y-6">
            <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                    <h2 className="text-2xl font-bold tracking-tight text-slate-950">Clientes</h2>
                    <p className="mt-1 text-sm text-slate-500">Altas, datos de contacto y saldos.</p>
                </div>
                {canManageClients && <button onClick={openCreate} disabled={isLoading || Boolean(loadError)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60">
                    <PlusIcon /> Nuevo cliente
                </button>}
            </header>

            {permissionError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">No se pudieron verificar los permisos de edición: {permissionError}</p>}
            <div className="grid overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm sm:grid-cols-2 xl:grid-cols-4">
                <SummaryCard label="Registrados" value={clients.length} detail="clientes" icon={<UsersIcon />} color="blue" />
                <SummaryCard label="Activos" value={activeCount} detail="clientes" icon={<CheckIcon />} color="green" />
                <SummaryCard label="Con deuda" value={withBalance} detail="para revisar" icon={<AlertIcon />} color="amber" />
                <SummaryCard label="Saldo a favor" value={formatCurrency(positiveBalance)} detail="disponible" icon={<WalletIcon />} color="violet" />
            </div>

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-4 border-b border-slate-200 p-5 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                        <h3 className="font-bold text-slate-950">Directorio de clientes</h3>
                        <p className="mt-1 text-xs text-slate-500">{filteredClients.length} resultados visibles</p>
                    </div>
                    <div className="flex flex-col gap-3 sm:flex-row">
                        <label className="relative block">
                            <span className="sr-only">Buscar cliente</span>
                            <SearchIcon />
                            <input aria-label="Buscar cliente" value={search} onChange={(event) => setSearch(event.target.value)} className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100 sm:w-64" placeholder="Buscar por nombre o CUIT" />
                        </label>
                        <label className="block">
                            <span className="sr-only">Filtrar clientes por estado</span>
                            <select aria-label="Filtrar clientes por estado" value={filter} onChange={(event) => setFilter(event.target.value)} className="h-10 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100">
                                <option>Todos</option>
                                <option>Activo</option>
                                <option>Inactivo</option>
                            </select>
                        </label>
                    </div>
                </div>
                {loadError ? (
                    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert">
                        <p className="text-sm font-medium text-red-700">{loadError}</p>
                        <button type="button" onClick={() => loadClients()} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200">Reintentar</button>
                    </div>
                ) : isLoading ? (
                    <p className="px-6 py-16 text-center text-sm text-slate-500" role="status">Cargando clientes...</p>
                ) : (
                    <ClienteTable clients={filteredClients} onEdit={openEdit} onToggleStatus={requestStatusChange} canManage={canManageClients} />
                )}
            </section>

            {isFormOpen && (
                <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="cliente-form-title">
                    <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
                        <ClienteForm client={editingClient} clients={clients} onCancel={() => setIsFormOpen(false)} onSave={saveClient} />
                    </div>
                </div>
            )}

            {clientToToggle && (
                <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="toggle-client-title">
                    <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <p className={`text-xs font-bold uppercase tracking-[0.16em] ${clientToToggle.estado === 'Activo' ? 'text-red-600' : 'text-emerald-600'}`}>Confirmación</p>
                                <h3 id="toggle-client-title" className="mt-2 text-xl font-bold text-slate-950">
                                    {clientToToggle.estado === 'Activo' ? 'Desactivar cliente' : 'Reactivar cliente'}
                                </h3>
                            </div>
                            <button type="button" onClick={() => setClientToToggle(null)} disabled={isUpdatingStatus} className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:opacity-50" aria-label="Cerrar confirmación"><CloseIcon /></button>
                        </div>

                        <p className="mt-4 text-sm leading-6 text-slate-600">
                            {clientToToggle.estado === 'Activo'
                                ? <>¿Seguro que querés desactivar a <span className="font-bold text-slate-900">{clientToToggle.razonSocial}</span>? Quedará inactivo y no podrá recibir nuevas cobranzas hasta reactivarlo.</>
                                : <>¿Seguro que querés reactivar a <span className="font-bold text-slate-900">{clientToToggle.razonSocial}</span>? Volverá a figurar como cliente activo.</>}
                        </p>

                        {statusError && <p role="alert" aria-live="assertive" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700">{statusError}</p>}

                        <div className="mt-6 flex gap-3">
                            <button type="button" onClick={() => setClientToToggle(null)} disabled={isUpdatingStatus} className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:cursor-not-allowed disabled:opacity-50">Cancelar</button>
                            <button
                                type="button"
                                onClick={confirmStatusChange}
                                disabled={isUpdatingStatus}
                                className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition focus-visible:outline-none focus-visible:ring-4 disabled:cursor-wait disabled:opacity-60 ${
                                    clientToToggle.estado === 'Activo'
                                        ? 'bg-red-600 shadow-red-600/20 hover:bg-red-700 focus-visible:ring-red-200'
                                        : 'bg-emerald-600 shadow-emerald-600/20 hover:bg-emerald-700 focus-visible:ring-emerald-200'
                                }`}
                            >
                                {isUpdatingStatus
                                    ? (clientToToggle.estado === 'Activo' ? 'Desactivando...' : 'Reactivando...')
                                    : (clientToToggle.estado === 'Activo' ? 'Desactivar' : 'Reactivar')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}