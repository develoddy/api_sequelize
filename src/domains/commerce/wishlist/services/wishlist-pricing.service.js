import {
    resolveCommercialCampaign,
    calculateCommercialPrice
} from '../../cart/services/commercial-pricing.service.js';

export {
    loadCommercialCampaigns
} from '../../cart/services/cart-repricing.service.js';

export const buildWishlistPricing = (
    product,
    campaigns = [],
    now = Date.now()
) => {
    const campaign = resolveCommercialCampaign(
        product,
        campaigns,
        now
    );

    const original = calculateCommercialPrice(
        product.price_usd,
        1
    );

    const final = calculateCommercialPrice(
        product.price_usd,
        1,
        campaign
    );

    return {
        price_eur: original.unitPrice,
        price_usd: original.unitPrice,
        price: original.unitPrice,
        original_price: original.unitPrice,
        final_price: final.unitPrice,
        currency: 'EUR',
        type_campaign: campaign
            ? Number(campaign.type_campaign)
            : null,
        campaing_discount: campaign
            ? {
                id: campaign.id,
                type_campaign: Number(campaign.type_campaign),
                type_discount: Number(campaign.type_discount),
                discount: Number(campaign.discount),
                start_date_num: campaign.start_date_num,
                end_date_num: campaign.end_date_num
            }
            : null
    };
};
