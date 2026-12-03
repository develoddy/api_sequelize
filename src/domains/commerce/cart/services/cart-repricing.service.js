import { Op } from 'sequelize';

import { Discount } from '../../../../models/Discount.js';
import { DiscountProduct } from '../../../../models/DiscountProduct.js';
import { DiscountCategorie } from '../../../../models/DiscountCategorie.js';

import {
    resolveCommercialCampaign,
    calculateCommercialPrice
} from './commercial-pricing.service.js';

export const loadCommercialCampaigns = async (
    now = Date.now()
) => {
    return Discount.findAll({
        where: {
            type_campaign: {
                [Op.in]: [1, 2]
            },
            start_date_num: {
                [Op.lte]: now
            },
            end_date_num: {
                [Op.gte]: now
            }
        },
        include: [
            { model: DiscountProduct },
            { model: DiscountCategorie }
        ],
        order: [['id', 'ASC']]
    });
};

export const buildCommercialCartPricing = (
    cart,
    campaigns,
    now = Date.now()
) => {
    // Preserve existing coupons without stacking discounts.
    if (cart.code_cupon) {
        return null;
    }

    if (!cart.product) {
        throw new Error('Cart product unavailable');
    }

    const campaign = resolveCommercialCampaign(
        cart.product,
        campaigns,
        now
    );

    const pricing = calculateCommercialPrice(
        cart.product.price_usd,
        cart.cantidad,
        campaign
    );

    return {
        type_discount: campaign
            ? Number(campaign.type_discount)
            : null,
        discount: campaign
            ? Number(campaign.discount)
            : 0,
        code_discount: campaign
            ? String(campaign.id)
            : null,
        type_campaign: campaign
            ? Number(campaign.type_campaign)
            : null,
        price_unitario: pricing.unitPrice.toFixed(2),
        subtotal: pricing.lineTotal.toFixed(2),
        total: pricing.lineTotal.toFixed(2)
    };
};


/**
 * Persist commercial pricing only when the original
 * cart snapshot still matches the database record.
 */
export const persistCommercialCartPricing = async (
    cart,
    campaigns,
    ownerScope,
    now = Date.now()
) => {
    const snapshot = cart.toJSON();

    if (
        !ownerScope ||
        !['userId', 'guest_id'].some(
            field =>
                ownerScope[field] != null &&
                snapshot[field] != null &&
                String(snapshot[field]) === String(ownerScope[field])
        )
    ) {
        throw new Error('Invalid cart ownership scope');
    }


    const pricing = buildCommercialCartPricing(
        snapshot,
        campaigns,
        now
    );

    if (!pricing) {
        return { status: 'preserved' };
    }

    const changed = Object.entries(pricing).some(
        ([field, value]) => {
            const previous = snapshot[field];

            if (previous == null || value == null) {
                return previous !== value;
            }

            return String(previous) !== String(value);
        }
    );

    if (!changed) {
        return { status: 'unchanged' };
    }

    const where = {
        ...ownerScope,
        id: snapshot.id,
        productId: snapshot.productId,
        variedadId: snapshot.variedadId,
        cantidad: snapshot.cantidad,
        code_cupon: snapshot.code_cupon,
        code_discount: snapshot.code_discount,
        type_campaign: snapshot.type_campaign,
        type_discount: snapshot.type_discount,
        discount: snapshot.discount,
        price_unitario: snapshot.price_unitario,
        subtotal: snapshot.subtotal,
        total: snapshot.total,
        updatedAt: snapshot.updatedAt
    };

    const [affectedRows] = await cart.constructor.update(
        pricing,
        { where }
    );

    if (affectedRows !== 1) {
        return { status: 'conflict' };
    }

    return {
        status: 'updated',
        pricing
    };
};
