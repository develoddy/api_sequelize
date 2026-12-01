import sharp from 'sharp';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const WEBP_QUALITY = 85;
const MAX_DIMENSION = 1080;
const MAX_INPUT_PIXELS = 12000000;
const MAX_FILE_SIZE = 5 * 1024 * 1024;

const SUPPORTED_FORMATS = new Set([
    'jpeg',
    'png',
    'webp',
    'gif'
]);

export const optimizeCategoryImage = async (file) => {
    if (!file?.path) {
        throw new Error('Archivo de imagen no proporcionado');
    }

    if (file.size > MAX_FILE_SIZE) {
        throw new Error('La imagen supera el limite de 5 MiB');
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

    const filename = `${randomUUID()}-category.webp`;

    const outputPath = path.join(
        path.dirname(file.path),
        filename
    );

    const { data, info } = await image
        .rotate()
        .resize({
            width: MAX_DIMENSION,
            height: MAX_DIMENSION,
            fit: 'inside',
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
