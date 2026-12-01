import sharp from 'sharp';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const WEBP_QUALITY = 85;
const MAX_INPUT_PIXELS = 12000000;

const MAX_WIDTH = Object.freeze({
    mobile: 1080,
    desktop: 1920
});

const SUPPORTED_FORMATS = new Set([
    'jpeg',
    'png',
    'webp',
    'gif'
]);

export const optimizeEditorialImage = async (file, variant) => {
    if (!file?.path) {
        throw new Error('Archivo de imagen no proporcionado');
    }

    if (!Object.hasOwn(MAX_WIDTH, variant)) {
        throw new Error('Variante editorial no valida');
    }

    const image = sharp(file.path, {
        limitInputPixels: MAX_INPUT_PIXELS,
        failOn: 'warning'
    });

    const metadata = await image.metadata();

    if (!SUPPORTED_FORMATS.has(metadata.format)) {
        throw new Error('Formato de imagen no admitido');
    }

    if ((metadata.pages || 1) > 1) {
        throw new Error('Las imagenes animadas no estan admitidas');
    }

    const filename = `${randomUUID()}-editorial-${variant}.webp`;
    const outputPath = path.join(
        path.dirname(file.path),
        filename
    );

    const { data, info } = await image
        .rotate()
        .resize({
            width: MAX_WIDTH[variant],
            withoutEnlargement: true
        })
        .webp({
            quality: WEBP_QUALITY
        })
        .toBuffer({
            resolveWithObject: true
        });

    await writeFile(outputPath, data, {
        flag: 'wx'
    });

    return {
        filename,
        path: outputPath,
        format: info.format,
        width: info.width,
        height: info.height,
        size: info.size
    };
};
