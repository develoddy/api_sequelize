/**
 * Commercial pricing rules for Cart and CartCache.
 * Pure calculations without database side effects.
 */

export const isCampaignApplicable = (product, campaign, now = Date.now()) => {
    if (!product || !campaign) return false;

    const start = Number(campaign.start_date_num);
    const end = Number(campaign.end_date_num);

    if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        now < start ||
        now > end
    ) {
        return false;
    }

    const segment = Number(campaign.type_segment);

    if (segment === 1) {
        return (campaign.discounts_products || []).some(
            item => Number(item.productId) === Number(product.id)
        );
    }

    if (segment === 2) {
        return (campaign.discounts_categories || []).some(
            item => Number(item.categoryId) === Number(product.categoryId)
        );
    }

    return false;
};

export const resolveCommercialCampaign = (
    product,
    campaigns = [],
    now = Date.now()
) => {
    const applicable = campaigns.filter(
        campaign => isCampaignApplicable(product, campaign, now)
    );

    return applicable.find(
        campaign => Number(campaign.type_campaign) === 2
    ) || applicable.find(
        campaign => Number(campaign.type_campaign) === 1
    ) || null;
};

export const calculateCommercialPrice = (
    basePrice,
    quantity,
    campaign = null
) => {
    const base = Number(basePrice);
    const qty = Number(quantity);

    if (
        basePrice === null ||
        basePrice === undefined ||
        basePrice === '' ||
        !Number.isFinite(base) ||
        base < 0 ||
        !Number.isInteger(qty) ||
        qty < 1
    ) {
        throw new Error('Invalid commercial pricing input');
    }

    let unitPrice = base;

    if (campaign) {
        const value = Number(campaign.discount);
        const type = Number(campaign.type_discount);

        if (!Number.isFinite(value) || value < 0) {
            throw new Error('Invalid commercial discount');
        }

        if (type === 1) {
            if (value > 100) {
                throw new Error('Invalid percentage discount');
            }

            unitPrice = base - (base * value / 100);
        } else if (type === 2) {
            unitPrice = Math.max(0, base - value);
        } else {
            throw new Error('Unsupported discount type');
        }
    }

    const unitCents = Math.round(
        (unitPrice + Number.EPSILON) * 100
    );

    return {
        unitPrice: unitCents / 100,
        lineTotal: (unitCents * qty) / 100
    };
};
