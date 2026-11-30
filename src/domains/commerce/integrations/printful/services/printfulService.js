import { isPrintfulOrderMutationEnabled } from './printfulOrderPolicy.service.js';
import axios from 'axios';

const PRINTFUL_API_TOKEN = process.env.PRINTFUL_API_TOKEN; 

const printfulApi = axios.create({
    baseURL: 'https://api.printful.com',
    headers: {
        'Authorization': `Bearer ${PRINTFUL_API_TOKEN}`
    }
});

export const getPrintfulShippingRatesService = async (payload) => {
    try {
        const response = await printfulApi.post('/shipping/rates', payload);
        return response.data.result;
    } catch (error) {
        console.error('Error fetching Printful Shipping Rates:', error);
        throw new Error('Error fetching Printful Shipping Rates');
    }
};

// Cache simple para size guides (24 horas)
const sizeGuideCache = new Map();
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 horas en milisegundos

/**
 * SIZE GUIDES: Obtiene las guías de tallas de un producto específico de Printful (con cache)
 * @param {number} productId - ID del producto en Printful
 * @param {string} unit - Unidad de medida (inches,cm o ambas separadas por coma)
 * @returns {Object} Size guide data con available_sizes y size_tables
 */
export const getPrintfulSizeGuideService = async (syncProductId, unit = 'inches,cm') => {
    const cacheKey = `${syncProductId}-${unit}`;
    
    // Verificar cache
    const cached = sizeGuideCache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp) < CACHE_TTL) {
        console.log(`📋 Guía de tallas desde cache para producto ${syncProductId}`);
        return cached.data;
    }

    try {
        console.log(`🔍 Consultando producto sync ${syncProductId} en tienda Printful...`);
        
        // Obtener el producto desde la tienda
        const syncProductResponse = await printfulApi.get(`/store/products/${syncProductId}`);
        
        if (!syncProductResponse.data?.result?.sync_variants || syncProductResponse.data.result.sync_variants.length === 0) {
            console.warn(`⚠️ No se encontraron variantes para el producto ${syncProductId}`);
            return null;
        }

        // Obtener el product_id del catálogo desde la primera variante
        const firstVariant = syncProductResponse.data.result.sync_variants[0];
        const catalogProductId = firstVariant.product?.product_id;
        
        if (!catalogProductId) {
            console.warn(`⚠️ No se pudo obtener el product_id del catálogo para ${syncProductId}`);
            return null;
        }
        
        console.log(`✅ Product ID del catálogo obtenido: ${catalogProductId}`);
        
        // Ahora obtener las guías de tallas usando el product_id del catálogo
        console.log(`📏 Obteniendo size guides para product_id: ${catalogProductId}`);
        const response = await printfulApi.get(`/products/${catalogProductId}/sizes?unit=${unit}`);
        
        if (!response.data || !response.data.result) {
            console.warn(`⚠️ No se encontraron guías de tallas para producto ${catalogProductId}`);
            // Cachear también los resultados null por un tiempo más corto
            sizeGuideCache.set(cacheKey, {
                data: null,
                timestamp: Date.now()
            });
            return null;
        }

        const sizeGuide = response.data.result;
        
        // Guardar en cache
        sizeGuideCache.set(cacheKey, {
            data: sizeGuide,
            timestamp: Date.now()
        });
        
        console.log(`✅ Guía de tallas obtenida y cacheada: ${sizeGuide.available_sizes?.length || 0} tallas, ${sizeGuide.size_tables?.length || 0} tablas`);
        
        return sizeGuide;
        
    } catch (error) {
        // Log detallado del error
        console.error(`❌ Error obteniendo guías de tallas para sync_product ${syncProductId}:`);
        console.error(`   Status: ${error.response?.status}`);
        console.error(`   Message: ${error.message}`);
        
        // Si es error 404, el producto no existe en la tienda
        if (error.response?.status === 404) {
            console.log(`ℹ️ Producto sync ${syncProductId} no encontrado en la tienda (404)`);
            console.log(`   Verifica que el producto exista en tu tienda de Printful`);
            // Cachear el resultado null para evitar llamadas repetidas
            sizeGuideCache.set(cacheKey, {
                data: null,
                timestamp: Date.now()
            });
            return null;
        }
        
        // En caso de error, devolver null en lugar de lanzar excepción
        // para que no rompa el flujo principal del producto
        return null;
    }
};

/** 
 * STORE: SE OBTIENE TODOS LOS PRODUCTOS DE LA TIENDA LUJANDEV (con paginación robusta)
 * - Retry logic: 3 intentos por página
 * - Rate limiting: 300ms entre requests
 * - Validación de duplicados
 * - Protección contra bucle infinito
 */
export const getPrintfulProductsService = async () => {
  const MAX_RETRIES = 3;
  const RETRY_DELAY = 2000; // 2 segundos
  const MAX_PAGES = 100; // Protección contra bucle infinito
  const RATE_LIMIT_DELAY = 300; // 300ms entre requests

  try {
    let allProducts = [];
    let offset = 0;
    const limit = 20; // Printful devuelve máximo 20 productos por página
    let pageCount = 0;

    console.log('📥 [PAGINATION] Iniciando obtención de productos desde Printful...');

    while (pageCount < MAX_PAGES) {
      let retries = 0;
      let success = false;
      let response;

      // RETRY LOGIC PARA CADA PÁGINA
      while (retries < MAX_RETRIES && !success) {
        try {
          console.log(`  📄 [PAGE ${pageCount + 1}] Obteniendo (offset: ${offset}, limit: ${limit}, intento: ${retries + 1}/${MAX_RETRIES})`);
          
          response = await printfulApi.get(`/store/products?offset=${offset}&limit=${limit}`);
          
          // Validar respuesta
          if (!response || !response.data || !response.data.result) {
            throw new Error('Respuesta inválida de Printful API');
          }
          
          success = true;
          
        } catch (error) {
          retries++;
          console.error(`  ❌ [PAGE ${pageCount + 1}] Error, intento ${retries}/${MAX_RETRIES}:`, error.message);
          
          if (retries >= MAX_RETRIES) {
            throw new Error(`Failed to fetch page ${pageCount + 1} after ${MAX_RETRIES} retries: ${error.message}`);
          }
          
          // Esperar antes de reintentar (con backoff exponencial)
          const backoffDelay = RETRY_DELAY * retries;
          console.log(`  ⏳ [PAGE ${pageCount + 1}] Esperando ${backoffDelay}ms antes de reintentar...`);
          await new Promise(resolve => setTimeout(resolve, backoffDelay));
        }
      }

      const products = response.data.result;
      const paging = response.data.paging;

      // Validar información de paginación
      if (!paging || typeof paging.total !== 'number') {
        console.warn('⚠️ [PAGINATION] Información de paginación inválida, finalizando...');
        break;
      }

      allProducts = allProducts.concat(products);
      pageCount++;

      console.log(`  ✅ [PAGE ${pageCount}] Cargada: ${products.length} productos | Total acumulado: ${allProducts.length}/${paging.total}`);

      // Condición de salida
      if (paging.total <= offset + limit || products.length === 0) {
        console.log('🏁 [PAGINATION] Todas las páginas obtenidas');
        break;
      }

      offset += limit;

      // Rate limiting: esperar entre páginas para no exceder límites de API
      if (pageCount < MAX_PAGES && products.length > 0) {
        console.log(`  ⏸️ [RATE LIMIT] Esperando ${RATE_LIMIT_DELAY}ms...`);
        await new Promise(resolve => setTimeout(resolve, RATE_LIMIT_DELAY));
      }
    }

    if (pageCount >= MAX_PAGES) {
      console.warn(`⚠️ [PAGINATION] Se alcanzó el límite máximo de páginas (${MAX_PAGES})`);
    }

    // Validar y eliminar productos duplicados (protección adicional)
    const uniqueProducts = Array.from(
      new Map(allProducts.map(p => [p.id, p])).values()
    );

    if (uniqueProducts.length !== allProducts.length) {
      console.warn(`⚠️ [DUPLICATES] Se detectaron y eliminaron ${allProducts.length - uniqueProducts.length} productos duplicados`);
    }

    console.log(`✅ [PAGINATION] Total productos únicos obtenidos: ${uniqueProducts.length}`);
    return uniqueProducts;

  } catch (error) {
    console.error('❌ [PAGINATION] Error crítico:', error);
    throw new Error(`Failed to fetch Printful products: ${error.message}`);
  }
};

/** STORE: SE OBTIENE EL DETALLE DEL PRODUCTO SELECCIONADO */
export const getPrintfulProductDetail = async ( productId ) => {
    try {
        const response = await axios.get(`https://api.printful.com/store/products/${productId}`, {
            headers: {
                'Authorization': `Bearer ${PRINTFUL_API_TOKEN}`
            }
        });
        return response.data.result;
    } catch (error) {
        console.error('DEBUG getProductPrintful: Error al obtener la lista de productos de Printful:', error);
        throw new Error('Error al obtener la lista de productos de Printful');
    }
};

/** CATALOG: SE OBTIENE EL DETALLE DEL PRODUCTO + VARIANTE */
export const getPrintfulCatalogProductDetail = async ( productId ) => {
    try {
        const response = await axios.get(`https://api.printful.com/products/${productId}`, {
            headers: {
                'Authorization': `Bearer ${PRINTFUL_API_TOKEN}`
            }
        });
        return response.data.result;
    } catch (error) {
        console.error('DEBUG getProductPrintful: Error al obtener la lista de productos de Printful:', error);
        throw new Error('Error al obtener la lista de productos de Printful');
    }
};

export const createPrintfulOrderService = async ( orderData ) => {

    // Prevent external order creation during local QA.
    if (!isPrintfulOrderMutationEnabled()) {
        const error = new Error(
            'Printful order creation disabled by environment policy'
        );
        error.code = 'PRINTFUL_ORDER_CREATION_DISABLED';
        throw error;
    }

    try {

        // 1. Obtener la estimación real de entrega desde Printful antes de crear la orden
        const shippingRatesRes = await printfulApi.post('/shipping/rates', {
            recipient: orderData.recipient,
            items: orderData.items,
            currency: "EUR",
            locale: "es_ES"
        });

        const selectedRate = shippingRatesRes.data.result[0];
        
        // ✅ FIX: Calcular fechas a partir de días (API solo devuelve days, no dates)
        const today = new Date();
        
        // Calcular minDeliveryDate
        const minDate = new Date(today);
        minDate.setDate(minDate.getDate() + (selectedRate.minDeliveryDays || 0));
        const minDeliveryDate = minDate.toISOString().split('T')[0]; // YYYY-MM-DD
        
        // Calcular maxDeliveryDate (usar maxDeliveryDays real, NO hardcodear)
        const maxDate = new Date(today);
        maxDate.setDate(maxDate.getDate() + (selectedRate.maxDeliveryDays || selectedRate.minDeliveryDays || 0));
        const maxDeliveryDate = maxDate.toISOString().split('T')[0]; // YYYY-MM-DD

        console.log('📅 [Printful Service] Delivery dates calculated:', {
            minDeliveryDays: selectedRate.minDeliveryDays,
            maxDeliveryDays: selectedRate.maxDeliveryDays,
            minDeliveryDate,
            maxDeliveryDate,
            shippingService: selectedRate.name
        });

        // 2. Crear pedido en modo borrador
        const createOrderRes = await printfulApi.post('/orders', orderData);
        const createdOrder = createOrderRes.data.result;

        // 3. Obtener detalles (opcional pero útil para dashboard_url, costos, etc.)
        const detailsRes = await printfulApi.get(`/orders/${createdOrder.id}`);
        const orderDetails = detailsRes.data.result;

        // 4. Devolver todos los datos necesarios al controller
        return {
            orderId: orderDetails.id,
            shippingServiceName: orderDetails.shipping_service_name,
            shippingCost: parseFloat(orderDetails.costs.shipping),
            minDeliveryDate,  // ✅ Correctamente calculado desde días
            maxDeliveryDate,  // ✅ Correctamente calculado desde días
            minDeliveryDays: selectedRate.minDeliveryDays, // 🆕 Incluir para referencia
            maxDeliveryDays: selectedRate.maxDeliveryDays, // 🆕 Incluir para referencia
            dashboardUrl: orderDetails.dashboard_url,
            raw: orderDetails
        };

    } catch ( error ) {
        if (error.response) {
            console.error('DEBUG createPrintfulOrder: Error al crear la orden en Printful:', error.response.data);
            throw new Error(`DEBUG createPrintfulOrder: ${error.response.data.error.message}`);
        } else if (error.request) {
            console.error('DEBUG createPrintfulOrder: No response received:', error.request);
            throw new Error('DEBUG createPrintfulOrder: No response received from Printful');
        } else {
            console.error('DEBUG createPrintfulOrder: Error al preparar la solicitud:', error.message);
            throw new Error('DEBUG createPrintfulOrder: Error al preparar la solicitud a Printful');
        }
    }
};

export const getPrintfulCategory = async ( categoryId ) => {
    try {
        const response = await axios.get(`https://api.printful.com/categories/${categoryId}`, {
            headers: {
                'Authorization': `Bearer ${PRINTFUL_API_TOKEN}`
            }
        });
        return response.data.result;

    } catch (error) {
        console.error('DEBUG getProductPrintful: Error al obtener la lista de productos de Printful:', error);
        throw new Error('Error al obtener la lista de productos de Printful');
    }
};