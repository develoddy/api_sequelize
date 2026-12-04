import { Op } from 'sequelize';
import { Product } from '../../../../models/Product.js';
import { Categorie } from '../../../../models/Categorie.js';
import { Galeria } from '../../../../models/Galeria.js';
import { wishlistProductScope } from '../services/wishlist-visibility.service.js';

import {
    loadCommercialCampaigns,
    buildWishlistPricing
} from '../services/wishlist-pricing.service.js';

const MAX_PRODUCT_IDS = 100;

export const listGuest = async (req, res) => {
    try {
        const raw = req.query.productIds;

        if (raw === undefined || raw === '') {
            return res.status(200).json({
                wishlists: [],
                FlashSale: null,
                campaign_products: []
            });
        }

        if (typeof raw !== 'string' || raw.length > 1100) {
            return res.status(400).json({
                message: 'Invalid product IDs'
            });
        }

        const parts = raw.split(',');

        if (
            parts.length > MAX_PRODUCT_IDS ||
            parts.some(value => !/^[1-9][0-9]{0,9}$/.test(value))
        ) {
            return res.status(400).json({
                message: 'Invalid product IDs'
            });
        }

        const ids = [...new Set(parts.map(Number))];

        if (ids.some(id => !Number.isSafeInteger(id) || id > 2147483647)) {
            return res.status(400).json({
                message: 'Invalid product IDs'
            });
        }

        const products = await Product.findAll({
            where: {
                ...wishlistProductScope(),
                id: { [Op.in]: ids }
            },
            include: [
                { model: Categorie },
                { model: Galeria }
            ]
        });

        const now = Date.now();

        const campaigns = products.length
            ? await loadCommercialCampaigns(now)
            : [];

        const byId = new Map(
            products.map(product => [Number(product.id), product])
        );

        const wishlists = ids
            .filter(id => byId.has(id))
            .map(id => {
                const product = byId.get(id);

                const pricing = buildWishlistPricing(
                    product,
                    campaigns,
                    now
                );

                const imageUrl = filename => filename
                    ? process.env.URL_BACKEND +
                      '/api/products/uploads/product/' + filename
                    : null;

                const galleries = (product.galerias || []).map(item => ({
                    imagen: imageUrl(item.imagen)
                }));

                return {
                    _id: null,
                    user: null,
                    product: {
                        _id: product.id,
                        title: product.title,
                        slug: product.slug,
                        imagen: imageUrl(product.portada),
                        imagen_two: galleries.length
                            ? galleries[galleries.length - 1].imagen
                            : null,
                        ...pricing,
                        state: product.state
                    }
                };
            });

        return res.status(200).json({
            wishlists,
            FlashSale: null,
            campaign_products: []
        });

    } catch (error) {
        console.error('Wishlist guest list:', error.message);

        return res.status(500).json({
            message: 'Unable to load favorites'
        });
    }
};
