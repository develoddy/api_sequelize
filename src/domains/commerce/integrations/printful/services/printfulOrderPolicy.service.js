export function isPrintfulOrderMutationEnabled() {
    return process.env.NODE_ENV === 'production'
        ? process.env.PRINTFUL_ORDER_CREATION_ENABLED !== 'false'
        : process.env.PRINTFUL_ORDER_CREATION_ENABLED === 'true';
}
