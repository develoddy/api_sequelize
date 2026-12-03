import { sequelize } from "../../../../database/database.js";
import { Op } from 'sequelize';
import { Product } from "../../../../models/Product.js";
import { Categorie } from "../../../../models/Categorie.js";
import { Cupone } from "../../../../models/Cupone.js";
import { CuponeProduct } from "../../../../models/CuponeProduct.js";
import { CuponeCategorie } from "../../../../models/CuponeCategorie.js";
import fs from 'fs';
import path from "path";

export const register = async(req, res) => {
    try {
        const data = req.body;

        const existsCupone = await Cupone.findOne({ where: { code: data.code } });

        if (existsCupone) {
            return res.status(200).json({
                message: 403,
                message_text: "¡Failure! El codigo de cupon ya existe"
            });
        }

        // Primero, crea el cupón
        const cupone = await Cupone.create({
            code: data.code,
            type_discount: data.type_discount,
            discount: data.discount,
            type_count: data.type_count,
            num_use: data.num_use,
            type_segment: data.type_segment,
        });

        // Luego, asocia los productos con el cupón
        if (data.products && data.products.length > 0) {
            const products = await Promise.all(data.products.map(async (product) => {
                // Aquí deberías obtener el ID del producto de tu base de datos o donde lo almacenes
                // Supongamos que el ID del producto está en product._id
                const productId = product._id;
                // Crea una entrada en la tabla CuponeProduct para asociar el producto con el cupón
                await CuponeProduct.create({
                    cuponeId: cupone.id,
                    productId: productId
                });
                return product;
            }));
            // Agrega los productos asociados al cupón en el objeto cupone
            cupone.products = products;
        }

        // Asocia las categorías con el cupón
        if (data.categories && data.categories.length > 0) {
            const categories = await Promise.all(data.categories.map(async (category) => {
                // Obtener el ID de la categoría
                const categoryId = category._id;
                // Crea una entrada en la tabla CuponeCategorie para asociar la categoría con el cupón
                await CuponeCategorie.create({
                    cuponeId: cupone.id,
                    categoryId: categoryId
                });
                return category;
            }));
            // Agrega las categorías asociadas al cupón en el objeto cupone
            cupone.categories = categories;
        }

        //const cupone = await Cupone.create(data);

        res.status(200).json({
            message: 200,
            message_text: "¡Success! El cupon se registró correctamente",
            cupone: cupone,
        });
    } catch (error) {
        res.status(500).send({
            message: "debbug: CuponeController register - OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}

const normalizeAssociationIds = (items) => {
    if (!Array.isArray(items)) {
        throw new Error("Invalid association collection");
    }

    const ids = items.map(item => Number(item?._id));

    if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
        throw new Error("Invalid association identifier");
    }

    return [...new Set(ids)];
};

const syncCouponAssociations = async (
    Model,
    foreignKey,
    cuponeId,
    selectedIds,
    transaction
) => {
    const existing = await Model.findAll({
        where: { cuponeId },
        transaction
    });

    const selected = new Set(selectedIds);
    const retained = new Set();
    const removeIds = [];

    for (const association of existing) {
        const id = Number(association[foreignKey]);

        if (!selected.has(id) || retained.has(id)) {
            removeIds.push(association.id);
        } else {
            retained.add(id);
        }
    }

    if (removeIds.length) {
        await Model.destroy({
            where: {
                cuponeId,
                id: { [Op.in]: removeIds }
            },
            transaction
        });
    }

    const additions = selectedIds
        .filter(id => !retained.has(id))
        .map(id => ({
            cuponeId,
            [foreignKey]: id
        }));

    if (additions.length) {
        await Model.bulkCreate(additions, {
            transaction
        });
    }
};

export const update = async(req, res) => {
    try {
        const data = req.body;
        const cuponeId = Number(data._id);

        if (!Number.isSafeInteger(cuponeId) || cuponeId <= 0) {
            return res.status(200).json({
                message: 403,
                message_text: "Identificador de cupon no valido"
            });
        }

        const result = await sequelize.transaction(async transaction => {
            const cupone = await Cupone.findByPk(cuponeId, {
                transaction,
                lock: transaction.LOCK.UPDATE
            });

            if (!cupone) {
                return {
                    message: 403,
                    message_text: "El cupon no existe"
                };
            }

            const exists_cupone = await Cupone.findOne({
                where: {
                    code: data.code,
                    id: { [Op.ne]: cuponeId }
                },
                transaction
            });

            if (exists_cupone) {
                return {
                    message: 403,
                    message_text: "Ups! El codigo de cupon ya existe"
                };
            }

            const fields = [
                "code",
                "type_discount",
                "discount",
                "type_count",
                "num_use",
                "type_segment",
                "state"
            ];

            const values = {};

            for (const field of fields) {
                if (data[field] !== undefined) {
                    values[field] = data[field];
                }
            }

            const segment = Number(
                values.type_segment ?? cupone.type_segment
            );

            if (![1, 2].includes(segment)) {
                return {
                    message: 403,
                    message_text: "Segmentacion no valida"
                };
            }

            let productIds;
            let categoryIds;

            try {
                productIds = normalizeAssociationIds(data.products);
                categoryIds = normalizeAssociationIds(data.categories);
            } catch {
                return {
                    message: 403,
                    message_text: "Asociaciones del cupon no validas"
                };
            }

            if (segment === 1) categoryIds = [];
            if (segment === 2) productIds = [];

            if (
                (segment === 1 && !productIds.length) ||
                (segment === 2 && !categoryIds.length)
            ) {
                return {
                    message: 403,
                    message_text: "Selecciona al menos un elemento"
                };
            }

            if (productIds.length) {
                const count = await Product.count({
                    where: { id: { [Op.in]: productIds } },
                    transaction
                });

                if (count !== productIds.length) {
                    return {
                        message: 403,
                        message_text: "Hay productos que no existen"
                    };
                }
            }

            if (categoryIds.length) {
                const count = await Categorie.count({
                    where: { id: { [Op.in]: categoryIds } },
                    transaction
                });

                if (count !== categoryIds.length) {
                    return {
                        message: 403,
                        message_text: "Hay categorias que no existen"
                    };
                }
            }

            await cupone.update(values, { transaction });

            await syncCouponAssociations(
                CuponeProduct,
                "productId",
                cuponeId,
                productIds,
                transaction
            );

            await syncCouponAssociations(
                CuponeCategorie,
                "categoryId",
                cuponeId,
                categoryIds,
                transaction
            );

            const cupone_T = await Cupone.findByPk(cuponeId, {
                include: [CuponeProduct, CuponeCategorie],
                transaction
            });

            return {
                message: 200,
                message_text: "El cupon se actualizó correctamente",
                cupone: cupone_T
            };
        });

        return res.status(200).json(result);

    } catch (error) {
        console.log(error);

        return res.status(500).send({
            message: "CuponeController update - OCURRIÓ UN PROBLEMA"
        });
    }
}

export const remove = async(req, res) => {
    try {

        const cuponeId = req.query._id;

        // Primero, eliminamos los registros relacionados en CuponeProduct
        await CuponeProduct.destroy({
            where: {
                cuponeId: cuponeId
            }
        });

        // Luego, eliminamos los registros relacionados en CuponeCategorie
        await CuponeCategorie.destroy({
            where: {
                cuponeId: cuponeId
            }
        });

        // Finalmente, eliminamos el cupón en la tabla cupones
        const deletedCupone = await Cupone.destroy({
            where: {
                id: cuponeId
            }
        });

        if ( deletedCupone == 1 ) {
            res.status(200).json({
                message: "¡Success! El cupón se borró correctamente"
            });
        } else {
            res.status(404).json({
                message: "¡Ups! El cupón que intenta borrar no existe"
            });
        }

    } catch (error) {
        res.status(500).send({
            message: "debbug: CuponeController remove - OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}

export const list = async(req, res) => {
    try {

        const search = req.query.search || '';

        let cupones = await Cupone.findAll({
            where: {
                code: {
                    [Op.like]: `%${search}%`
                }
            },
            order: [
                ['createdAt', 'DESC']
            ]
        });


        res.status(200).json({
            message: 200,
            cupones: cupones,
        });
    } catch (error) {
        res.status(500).send({
            message: "debbug: CuponeController list - OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}

export const show =async(req, res) => {
    try {
        var cupone_id = req.query.cupone_id;

        let cupone = await Cupone.findOne({
            where: { id: cupone_id },
            include: [
                {
                    model: CuponeProduct
                },
                {
                    model: CuponeCategorie
                },
            ]
        });

        res.status(200).json({
            message: 200,
            cupon: cupone,
        });
    } catch (error) {
        res.status(500).send({
            message: "debbug: CuponeController show - OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}

export const config = async(req, res) => {
    try {
        let Products = await Product.findAll({
            where: { state: 2 },
        });

        let Categories = await Categorie.findAll({
            where: { state: 1 }
        });

        res.status(200).json({
            message: 200,
            products: Products,
            categories: Categories
        });
    } catch (error) {
        res.status(500).send({
            message: "debbug: CuponeController list - OCURRIÓ UN PROBLEMA"
        });
        console.log(error);
    }
}
