import {
    loadCommercialCampaigns,
    persistCommercialCartPricing
} from '../services/cart-repricing.service.js';

import { Op } from 'sequelize';
import { sequelize } from '../../../../database/database.js';
// MODELS
import { Categorie } from "../../../../models/Categorie.js";
import { Discount } from "../../../../models/Discount.js";
import { Product } from "../../../../models/Product.js";
import { Variedad } from "../../../../models/Variedad.js";
import { File } from "../../../../models/File.js";
import { Guest } from "../../../../models/Guest.js";
import { CartCache } from "../../../../models/CartCache.js";
// RESOURCES
import CartResource from "../resources/cart.js";


export const register = async (req, res) => {
    try {

        let data = req.body;

        // VALIDAR QUE EL GUEST EXISTA
        const guestId = req.guestId;
        
        let guestExists = await Guest.findOne({
            where: {
                id: guestId,
            }
        });
        // Depuración: Verificar si guestExists tiene un valor
        
        if (!guestExists) {
            
            res.status(400).json({
                message: 400,
                message_text: "El invitado (guest) no existe o la sesión ha expirado. Por favor, recarga la página o inicia una nueva sesión."
            });
            return;
        }

        // PRIMERO VAMOS A VALIDAR SI EL PRODUCTO EXISTE EN EL CARRITO DE COMPRA
        if (data.variedad) {
            let valid_cart = await CartCache.findOne({
                where: {
                    guest_id: req.guestId,
                    variedadId: data.variedad,
                    productId: data.product,
                }
            });
            if (valid_cart) {
                res.status(200).json({
                    message: 403,
                    message_text: "El producto con esta variedad ya se encuentra en su carrito de compra",
                });
                return;
            }
        } else {
            // AQUÍ SERÍA PRODUCTO DE INVENTARIO UNITARIO
            let valid_cart = await CartCache.findOne({
                where: {
                    guest_id: req.guestId,
                    productId: data.product,
                }
            });
            if (valid_cart) {
                res.status(200).json({
                    message: 403,
                    message_text: "Este producto ya se encuentra en su carrito de compra",
                });
                return;
            }
        }

        // SEGUNDO VAMOS A VALIDAR SI EL STOCK ESTÁ DISPONIBLE
        if (data.variedad) {

            if( data.variedad == 'multiple' ) {
                return;
            }

            let valid_variedad = await Variedad.findOne({
                where: {
                    id: data.variedad,
                }
            });
            if (valid_variedad.stock < data.cantidad) {
                res.status(200).json({
                    message: 403,
                    message_text: "V El stock no está disponible en este momento.",
                });
                return;
            }
        } else {
            // AQUÍ SERÍA PRODUCTO DE INVENTARIO UNITARIO
            let valid_product = await Product.findOne({
                where: {
                    id: data.product,
                }
            });

            if (valid_product.stock < data.cantidad) {
                res.status(200).json({
                    message: 403,
                    message_text: "P IU El stock no está disponible en este momento.",
                });
                return;
            }
        }

        // Determinar type_campaign (igual que en carts.controller.js)
        let type_campaign = null;
        if (data.code_cupon) {
            type_campaign = 3; // Cupón
        } else if (data.type_campaign) {
            type_campaign = data.type_campaign;
        } else if (data.code_discount) {
            const discount = await Discount.findByPk(data.code_discount);
            type_campaign = discount ? discount.type_campaign : null;
        }

        // Insertar en la tabla Cart
        let newCart = await CartCache.create({
            guest_id: req.guestId,
            user_status: "Guest",
            productId: data.product,
            variedadId: data.variedad,
            type_discount: data.type_discount,
            discount: data.discount,
            cantidad: data.cantidad,
            code_cupon: data.code_cupon,
            code_discount: data.code_discount,
            type_campaign: type_campaign,
            price_unitario: data.price_unitario,
            subtotal: data.subtotal,
            total: data.total
        });        

        // Obtener el carrito con las asociaciones
        let newCartWithAssociations = await CartCache.findByPk(newCart.id, {
            include: [
                { model: Variedad, include: { model: File }  },
                { model: Product, include: { model: Categorie } }
            ]
        });

        // Verificar y calcular type_campaign si no existe
        let cartObj = newCartWithAssociations.toJSON();
        if (!cartObj.type_campaign && cartObj.code_discount) {
            const discount = await Discount.findByPk(cartObj.code_discount);
            if (discount) {
                cartObj.type_campaign = discount.type_campaign;
                await newCartWithAssociations.update({ type_campaign: discount.type_campaign });
            }
        }

        res.status(200).json({
            cart: CartResource.cart_list(cartObj),
            message_text: "La cesta de compra ha sido registrado satisfactoriamente",
        });
    } catch (error) {
        res.status(500).send({
            message: "debug: CartController register: OCURRIÓ UN PROBLEMA"
        });
        
    }
}

export const list = async (req, res) => {
    try {

        const isGuest = req.guestId;

        if ( isGuest) {
            
            // Buscar productos en  carrito de compras del usuario
            let carts = await CartCache.findAll({
                where: {
                    guest_id: req.guestId
                },
                include: [
                    { model: Variedad, include: { model: File } },
                    { model: Product, include: { model: Categorie } }
                ]
            });

            // Mapeando los resultados y calculando type_campaign si no existe
            const now = Date.now();
            const campaigns = carts.length
                ? await loadCommercialCampaigns(now)
                : [];

            const CARTS = (await Promise.all(
                carts.map(async (cart) => {
                    const result = await persistCommercialCartPricing(
                        cart,
                        campaigns,
                        { guest_id: req.guestId },
                        now
                    );

                    if (
                        result.status === 'updated' ||
                        result.status === 'conflict'
                    ) {
                        const current = await cart.constructor.findOne({
                            where: {
                                id: cart.id,
                                guest_id: req.guestId
                            },
                            include: [
                                { model: Variedad, include: { model: File } },
                                { model: Product, include: { model: Categorie } }
                            ]
                        });

                        return current
                            ? CartResource.cart_list(current.toJSON())
                            : null;
                    }

                    return CartResource.cart_list(cart.toJSON());
                })
            )).filter(Boolean);

            // Enviando la respuesta.
            res.status(200).json({
                carts: CARTS,
            });

        } else {
            // Si no hay usuario autenticado, devolver un carrito vacío o el carrito desde el frontend
            res.status(200).json({ carts: [] });
        }
    } catch (error) {
        console.log(error);
        res.status(500).send({
            message: "debug: CartController list OCURRIÓ UN PROBLEMA " + error
        });
    }
}

export const removeAll = async (req, res) => {
    try {
        // Obtenemos el user_id desde los parámetros de la solicitud
        const isGuest = req.guestId;


        // Buscamos todos los productos del carrito del usuario
        let carts = await CartCache.findAll({
            where: {
                guest_id: req.guestId
            }
        });

        // Si no hay productos en el carrito, enviamos una respuesta 404
        if (carts.length === 0) {
            return res.status(404).json({
                message: "No se encontraron productos en el carrito para el usuario especificado."
            });
        }

        // Eliminamos todos los productos del carrito del usuario
        await CartCache.destroy({
            where: {
                guest_id: req.guestId
            }
        });

        // Respondemos con un mensaje de éxito
        res.status(200).json({
            message_text: "Todos los productos del carrito han sido eliminados correctamente."
        });

    } catch (error) {
        res.status(500).send({
            message: "debug: CartController removeAll OCURRIÓ UN PROBLEMA"
        });
    }
}

export const remove = async (req, res) => {
    try {

        let _id = req.params.id;
        //let isGuest = req.params.isGuest;
        let cart = await CartCache.findOne({ where: { id: _id, guest_id: req.guestId } });
        if (cart) {
            //await CartCache.destroy();
            // Eliminar el carrito específico pasando la condición `where` en el método destroy
            await CartCache.destroy({ where: { id: _id, guest_id: req.guestId } });
            res.status(200).json({
                message_text: "El carrito de cache ha sido eliminado correctamente",
            });
        } else {
            res.status(404).json({
                message: "Cesta no encontrado."
            });
        }
    } catch (error) {
        res.status(500).send({
            message: "debug: CartController delete OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}

export const update = async (req, res) => {
    try {
        const data = req.body || {};
        const cartId = Number(data._id);

        if (!Number.isSafeInteger(cartId) || cartId <= 0) {
            return res.status(400).json({
                message: "Invalid cart identifier"
            });
        }

        // Verify ownership before accessing inventory.
        const ownedCart = await CartCache.findOne({
            where: {
                id: cartId,
                guest_id: req.guestId
            }
        });

        if (!ownedCart) {
            return res.status(404).json({
                message: "Cesta no encontrada."
            });
        }

        const quantity = Number(
            data.cantidad ?? ownedCart.cantidad
        );

        if (!Number.isSafeInteger(quantity) || quantity <= 0) {
            return res.status(400).json({
                message: "Invalid quantity"
            });
        }

        // Use persisted product identity, not client input.
        const inventory = ownedCart.variedadId
            ? await Variedad.findByPk(ownedCart.variedadId)
            : await Product.findByPk(ownedCart.productId);

        if (!inventory) {
            return res.status(404).json({
                message: "Producto no encontrado."
            });
        }

        if (inventory.stock < quantity) {
            return res.status(200).json({
                message: 403,
                message_text: "Lo sentimos, ha excedido la cantidad máxima disponible en el stock."
            });
        }

        const allowedFields = [
            'cantidad',
            'type_discount',
            'discount',
            'code_cupon',
            'code_discount',
            'type_campaign',
            'price_unitario',
            'subtotal',
            'total'
        ];

        const updates = Object.fromEntries(
            allowedFields
                .filter(field => Object.hasOwn(data, field))
                .map(field => [field, data[field]])
        );

        const [affectedRows] = await CartCache.update(updates, {
            where: { id: data._id, guest_id: req.guestId }
        });

        if (affectedRows === 0) {
            return res.status(404).json({
                message: "Cesta no encontrada."
            });
        }

        // Volver a buscar el carrito actualizado con las asociaciones necesarias
        let newCart = await CartCache.findOne({
            where: { id: data._id, guest_id: req.guestId },
            include: [
                { model: Variedad },
                {
                    model: Product,
                    include: [{ model: Categorie }]
                }
            ]
        });

        res.status(200).json({
            cart: CartResource.cart_list(newCart),
            message_text: "La cesta se actualizó con éxito!",
        });
    } catch (error) {
        res.status(500).send({
            message: "debug: CartController OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}

