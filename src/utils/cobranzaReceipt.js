export const RECEIPT_BUCKET = 'cobranza-comprobantes';
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

const RECEIPT_TYPES = new Map([
    ['application/pdf', { extension: 'pdf', signature: [0x25, 0x50, 0x44, 0x46, 0x2d] }],
    ['image/jpeg', { extension: 'jpg', signature: [0xff, 0xd8, 0xff] }],
    ['image/png', { extension: 'png', signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
]);

export async function validateCobranzaReceipt(file) {
    if (!file || file.size <= 0 || file.size > MAX_RECEIPT_BYTES || !RECEIPT_TYPES.has(file.type)) {
        return { error: 'El comprobante debe ser PDF, JPG o PNG y no superar los 5 MB.' };
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const { extension, signature } = RECEIPT_TYPES.get(file.type);
    if (!signature.every((byte, index) => bytes[index] === byte)) {
        return { error: 'El contenido del comprobante no coincide con su formato declarado.' };
    }

    return { extension };
}
