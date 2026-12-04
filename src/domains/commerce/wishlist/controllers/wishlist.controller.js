import { Op } from 'sequelize';
import { sequelize } from '../../../../database/database.js';
// MODELS
import { Product } from "../../../../models/Product.js";
import { Wishlist } from "../../../../models/Wishlist.js";
import { Categorie } from "../../../../models/Categorie.js";
import { Variedad } from "../../../../models/Variedad.js";
import { File } from "../../../../models/File.js";
import { Review } from "../../../../models/Review.js";
import { User } from "../../../../models/User.js";
import { Galeria } from "../../../../models/Galeria.js";

import { Discount } from "../../../../models/Discount.js";
import { DiscountProduct } from "../../../../models/DiscountProduct.js";
import { DiscountCategorie } from "../../../../models/DiscountCategorie.js";
import { SaleDetail } from '../../../../models/SaleDetail.js';
import { Sale } from '../../../../models/Sale.js';
// RESOURCES
import WishlistResource from "../resources/wishlist.js";
import bcrypt from 'bcryptjs';
import { wishlistProductScope } from '../services/wishlist-visibility.service.js';

import {
    loadCommercialCampaigns,
    buildWishlistPricing
} from '../services/wishlist-pricing.service.js';



function getAuthenticatedUserId(req) {
    const userId = Number(req.user?.id);

    return Number.isSafeInteger(userId) && userId > 0
        ? userId
        : null;
}

export const list = async (req, res) => {
    try {

        const TIME_NOW = req.query.TIME_NOW;
        const user_id = getAuthenticatedUserId(req);

        if (user_id === null) {
            return res.status(401).json({
                message: "Unauthorized"
            });
        }
        let productIds = req.query.productIds ? req.query.productIds.split(",") : []; // Recibir los productIds desde la query string

        if (user_id) {
            // Si hay un usuario autenticado, busca en la wishlist del usuario
            let wishlist = await Wishlist.findAll({
                where: { userId: user_id },
                include: [
                    { model: Variedad, include: { model: File } },
                    {
                        model: Product,
                        required: true,
                        where: wishlistProductScope(),
                        include: [
                            { model: Categorie },
                            { model: Galeria }
                        ]
                    }
                ]
            });

            const now = Date.now();

            const campaigns = wishlist.length
                ? await loadCommercialCampaigns(now)
                : [];

            let wishlistWithDetails = await Promise.all(wishlist.map(async (item) => {
                try {
                    let product = item.product;
                    let variedades = await Variedad.findAll({ where: { productId: product.id } });
                    let reviews = await Review.findAll({ where: { productId: product.id } });

                    let count_review = reviews.length;
                    let avg_review = count_review > 0
                        ? Math.ceil(reviews.reduce((sum, review) => sum + review.cantidad, 0) / count_review)
                        : 0;

                    const pricing = buildWishlistPricing(
                        product,
                        campaigns,
                        now
                    );

                    const result = WishlistResource.product_list(
                        item,
                        product,
                        variedades,
                        avg_review,
                        count_review,
                        pricing.campaing_discount
                    );

                    return {
                        ...result,
                        product: {
                            ...result.product,
                            ...pricing
                        }
                    };

                } catch (error) {
                    console.error("Error fetching details for product", item.product.id, error);
                    return null; // O maneja el error según sea necesario
                }
            }));

            // Obtener ventas flash
            let FlashSale = await Discount.findOne({
                where: {
                    type_campaign: 2,
                    start_date_num: { [Op.lte]: TIME_NOW },
                    end_date_num: { [Op.gte]: TIME_NOW },
                },
                include: [
                    { model: DiscountProduct },
                ]
            });

            let ProductList = [];
            if (FlashSale) {
                for (const product of FlashSale.discounts_products) { // Corregir aquí

                    let ObjectT = await Product.findByPk(product.productId); // Corregir aquí

                    let variedades = await Variedad.findAll({ where: { productId: product.productId } });

                    ProductList.push(WishlistResource.product_list(ObjectT, variedades));
                }
            } else {
                FlashSale = null;
                ProductList = [];
            }

            // Filtrar resultados nulos
            wishlistWithDetails = wishlistWithDetails.filter(item => item !== null);

            // Enviar la respuesta
            res.status(200).json({
                wishlists: wishlistWithDetails,
                FlashSale: FlashSale,
                campaign_products: ProductList,
            });

        } else {
            // Si no hay usuario autenticado, devolver wishlist vacía
            res.status(200).json({
                wishlists: [],
                FlashSale: null,
                campaign_products: [],
            });
        }
    } catch (error) {
        console.log(error);
        res.status(500).send({
            message: "debug: WishlistController list OCURRIÓ UN PROBLEMA"
        });
    }
};

export const register = async (req, res) => {
    try {

        const userId = getAuthenticatedUserId(req);

        if (userId === null) {
            return res.status(401).json({
                message: "Unauthorized"
            });
        }

        let data = req.body;

        const productId = Number(data?.product);

        if (
            !Number.isSafeInteger(productId) ||
            productId <= 0 ||
            productId > 2147483647
        ) {
            return res.status(400).json({
                message: "Invalid product ID"
            });
        }

        const availableProduct = await Product.findOne({
            where: {
                ...wishlistProductScope(),
                id: productId
            }
        });

        if (!availableProduct) {
            return res.status(404).json({
                message: "Product unavailable"
            });
        }

        const result = await sequelize.transaction(async transaction => {
            const owner = await User.findByPk(userId, {
                attributes: ['id'],
                transaction,
                lock: transaction.LOCK.UPDATE
            });

            if (!owner) {
                return { unauthorized: true };
            }

            const existing = await Wishlist.findOne({
                where: {
                    userId,
                    productId
                },
                transaction
            });

            if (existing) {
                return { duplicate: true };
            }

            const wishlist = await Wishlist.create({
                userId,
                productId,
                variedadId: data.variedad,
                type_discount: data.type_discount,
                discount: data.discount,
                cantidad: data.cantidad,
                code_cupon: data.code_cupon,
                code_discount: data.code_discount,
                price_unitario: data.price_unitario,
                subtotal: data.subtotal,
                total: data.total
            }, { transaction });

            return { wishlist };
        });

        if (result.unauthorized) {
            return res.status(401).json({
                message: "Unauthorized"
            });
        }

        if (result.duplicate) {
            return res.status(200).json({
                message: 403,
                message_text: "El producto ya se encuentra en sus favoritos"
            });
        }

        const newWishlist = result.wishlist;

        // Obtener los favoritos con las asociaciones
        let newWishlistWithAssociations = await Wishlist.findByPk(newWishlist.id, {
            include: [
                { model: Variedad, include: { model: File }  },
                { model: Product, include: [{ model: Categorie }, { model: Galeria }] }
            ]
        });

        // Convertir los detalles de la wishlist en un formato adecuado
        let product = newWishlistWithAssociations.product;
        let variedades = await Variedad.findAll({ where: { productId: product.id } });
        let reviews = await Review.findAll({ where: { productId: product.id } });

        let count_review = reviews.length;
        let avg_review = count_review > 0
            ? Math.ceil(reviews.reduce((sum, review) => sum + review.cantidad, 0) / count_review)
            : 0;

        // Aquí puedes añadir lógica para los descuentos de campaña si es necesario
        let campaingDiscount = null;

        // Crear la respuesta final usando tu recurso `Wishlist`
        let wishlistWithDetails = WishlistResource.product_list(
            newWishlistWithAssociations,
            product,
            variedades,
            avg_review,
            count_review,
            campaingDiscount
        );

        res.status(200).json({
            wishlist: wishlistWithDetails,//WishlistResource.product_list(newWishlistWithAssociations.toJSON()),
            message_text: "El producto ha sido añadido a sus favoritos",
        });

    } catch (error) {
        res.status(500).send({
            message: "debug: WishlistController register: OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}

export const remove = async (req, res) => {
    try {

        const userId = getAuthenticatedUserId(req);

        if (userId === null) {
            return res.status(401).json({
                message: "Unauthorized"
            });
        }

        const _id = Number(req.params.id);

        if (!Number.isSafeInteger(_id) || _id <= 0) {
            return res.status(400).json({
                message: "Invalid wishlist ID"
            });
        }

        let wishlist = await Wishlist.findOne({
            where: {
                id: _id,
                userId: userId
            }
        });
        if (wishlist) {
            await wishlist.destroy();
            res.status(200).json({
                message_text: "La lista de deseos ha sido eliminado correctamente",
            });
        } else {
            res.status(404).json({
                message: "Lista de deseos no encontrado"
            });
        }
    } catch (error) {
        res.status(500).send({
            message: "debug: WishlistController delete OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}
