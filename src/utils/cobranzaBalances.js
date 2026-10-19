export const settledCobranzaStatuses = ['Validada', 'Parcial', 'Con saldo a favor'];

export function addCobranzaBalances(collections) {
    const collectionsBySale = new Map();

    for (const collection of collections) {
        if (collection.idVenta === null) continue;
        const saleCollections = collectionsBySale.get(collection.idVenta) || [];
        saleCollections.push(collection);
        collectionsBySale.set(collection.idVenta, saleCollections);
    }

    const balancesById = new Map();
    for (const saleCollections of collectionsBySale.values()) {
        const totalFactura = Number(saleCollections[0].venta?.total || 0);
        const settledCollections = saleCollections
            .filter((collection) => settledCobranzaStatuses.includes(collection.estado?.nombre))
            .sort((left, right) => left.idCobranza - right.idCobranza);
        const settledTotal = settledCollections.reduce(
            (total, collection) => total + Number(collection.montoValidado || 0),
            0
        );

        let paidBefore = 0;
        for (const collection of settledCollections) {
            const amount = Number(collection.montoValidado || 0);
            const favorBefore = Math.max(0, paidBefore - totalFactura);
            const favorAfter = Math.max(0, paidBefore + amount - totalFactura);
            balancesById.set(collection.idCobranza, {
                saldoAFavor: favorAfter - favorBefore,
            });
            paidBefore += amount;
        }

        for (const collection of saleCollections) {
            const isSettled = settledCobranzaStatuses.includes(collection.estado?.nombre);
            const validatedAmount = isSettled ? Number(collection.montoValidado || 0) : 0;
            balancesById.set(collection.idCobranza, {
                ...balancesById.get(collection.idCobranza),
                saldoPendiente: Math.max(0, totalFactura - settledTotal + validatedAmount),
            });
        }
    }

    return collections.map((collection) => ({
        ...collection,
        saldoPendiente: balancesById.get(collection.idCobranza)?.saldoPendiente
            ?? Number(collection.venta?.total || 0),
        saldoAFavor: balancesById.get(collection.idCobranza)?.saldoAFavor ?? 0,
    }));
}
