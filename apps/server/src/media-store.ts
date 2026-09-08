import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, extname, relative, resolve } from "node:path";
import { randomUUID } from "node:crypto";

export type StoredMedia = {
    id: string;
    url: string;
    mimeType: string;
    bytes: number;
};

const MIME_EXTENSION: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/avif": "avif",
};

const EXTENSION_MIME: Record<string, string> = Object.fromEntries(Object.entries(MIME_EXTENSION).map(([mimeType, extension]) => [extension, mimeType]));

export class LocalMediaStore {
    readonly directory: string;
    readonly maxImageBytes: number;

    constructor(directory: string, maxImageBytes: number) {
        this.directory = resolve(directory);
        this.maxImageBytes = maxImageBytes;
    }

    async initialize() {
        await mkdir(this.directory, { recursive: true });
    }

    async saveDataUrl(dataUrl: string): Promise<StoredMedia> {
        const { buffer, mimeType } = decodeImageDataUrl(dataUrl, this.maxImageBytes);
        return this.writeBuffer(buffer, mimeType);
    }

    async saveImageSource(source: string): Promise<StoredMedia> {
        if (/^data:image\//i.test(source)) return this.saveDataUrl(source);
        if (!/^https?:\/\//i.test(source)) throw new Error("模型返回的图片地址无效");
        const response = await fetch(source);
        if (!response.ok) throw new Error(`无法下载模型图片（${response.status}）`);
        const contentLength = Number(response.headers.get("content-length") || 0);
        if (contentLength > this.maxImageBytes) throw new Error("模型返回图片超过服务器大小限制");
        const buffer = Buffer.from(await response.arrayBuffer());
        if (!buffer.length || buffer.length > this.maxImageBytes) throw new Error("模型返回图片超过服务器大小限制");
        const mimeType = normalizeMimeType(response.headers.get("content-type"), source);
        return this.writeBuffer(buffer, mimeType);
    }

    async readDataUrl(id: string) {
        const filePath = this.filePath(id);
        const buffer = await readFile(filePath);
        const mimeType = mimeTypeForId(id);
        return `data:${mimeType};base64,${buffer.toString("base64")}`;
    }

    async open(id: string) {
        const filePath = this.filePath(id);
        const details = await stat(filePath);
        return { filePath, mimeType: mimeTypeForId(id), bytes: details.size };
    }

    async remove(ids: string[]) {
        await Promise.all(
            [...new Set(ids)].map(async (id) => {
                const filePath = this.filePath(id);
                await rm(filePath, { force: true });
            }),
        );
    }

    private async writeBuffer(buffer: Buffer, mimeType: string): Promise<StoredMedia> {
        if (!buffer.length || buffer.length > this.maxImageBytes) throw new Error("图片大小超出服务器限制");
        const extension = MIME_EXTENSION[mimeType] || "png";
        const id = `${randomUUID()}.${extension}`;
        const destination = this.filePath(id);
        const temporary = `${destination}.${randomUUID()}.tmp`;
        await writeFile(temporary, buffer, { flag: "wx" });
        await rename(temporary, destination);
        return { id, url: `/api/media/${encodeURIComponent(id)}`, mimeType, bytes: buffer.length };
    }

    private filePath(id: string) {
        const fileName = validateMediaId(id);
        const candidate = resolve(this.directory, fileName);
        const relation = relative(this.directory, candidate);
        if (relation.startsWith("..") || relation === "" || /^(?:[\\/]|[A-Za-z]:)/.test(relation)) throw new Error("图片标识无效");
        return candidate;
    }
}

export function validateMediaId(value: string) {
    const id = basename(String(value || "").trim());
    if (!/^[a-f0-9-]{36}\.(jpg|png|webp|gif|avif)$/i.test(id)) throw new Error("图片标识无效");
    return id;
}

function decodeImageDataUrl(value: string, maximumBytes: number) {
    const match = String(value || "").match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\r\n]+)$/i);
    if (!match) throw new Error("仅支持 base64 图片输入");
    const mimeType = normalizeMimeType(match[1]);
    const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
    if (!buffer.length || buffer.length > maximumBytes) throw new Error("图片大小超出服务器限制");
    return { buffer, mimeType };
}

function normalizeMimeType(value: string | null | undefined, source = "") {
    const mimeType = String(value || "")
        .split(";", 1)[0]
        .trim()
        .toLowerCase();
    if (MIME_EXTENSION[mimeType]) return mimeType;
    const extension = extname(source).slice(1).toLowerCase();
    return EXTENSION_MIME[extension] || "image/png";
}

function mimeTypeForId(id: string) {
    return EXTENSION_MIME[extname(id).slice(1).toLowerCase()] || "application/octet-stream";
}
