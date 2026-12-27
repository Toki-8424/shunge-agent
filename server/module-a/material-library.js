'use strict';

/**
 * A8 material-library · 物料库只读服务（V4 详设 §8.1/§3.7，叶子模块）。
 *
 * 职责：读取并校验 `data/material-library/library.json`，按分类检索，供 F2.2
 * （M6 第四步场景数据源）与前端只读浏览页（#56/#57）。**只读叶子**：仅 node:fs，
 * 零 LLM 依赖、零业务 import；编辑 = 直接改文件包（mtime 热载，零重启）。
 *
 * 热载（§8.1）：首次访问读文件 → 校验 → 缓存；此后每次访问 statSync.mtimeMs 比对，
 * 变化即重载（"直接编辑 library.json + 保存即生效"的实现）。缺失/损坏 →
 * WBE_LIBRARY_INVALID（缓存保持空；修复文件后下次访问自动恢复）。
 *
 * 校验（§3.7）：顶层/分类/条目结构、categories 非空；失败 → WBE_LIBRARY_INVALID
 * （message 带首个违规路径）；条目级缺字段宽容（缺 sizeText 等显示为空串）。
 */

const fs = require('node:fs');
const path = require('node:path');

/** library.json 固定文件名（§3.7）。 */
const LIBRARY_FILENAME = 'library.json';

/**
 * 构造业务错误对象（C1 契约形状）。
 * @param {string} code WBE_XXX
 * @param {string} message 人类可读中文
 * @param {object=} detail 附带明细
 * @returns {Error & { code: string, detail: object }}
 */
function wbeError(code, message, detail) {
    const err = new Error(message);
    /** @type {any} */ (err).code = code;
    /** @type {any} */ (err).detail = detail === undefined ? {} : detail;
    return /** @type {Error & { code: string, detail: object }} */ (err);
}

/**
 * 创建物料库服务（A8，只读叶子）。
 * @param {{ libraryDir: string }} params 数据包目录（data/material-library/）
 * @returns {{ listCategories, getCategory, search, reload, registerRoutes }}
 * @throws {TypeError} libraryDir 缺失（装配错误）
 */
function createMaterialLibrary(params) {
    const p = params !== null && typeof params === 'object' ? params : {};
    const libraryDir = typeof p.libraryDir === 'string' ? p.libraryDir : null;
    if (!libraryDir) {
        throw new TypeError('createMaterialLibrary 需要 params.libraryDir（数据根未确定，请检查 main.js 装配）');
    }
    const libraryFile = path.join(libraryDir, LIBRARY_FILENAME);

    /** @type {object|null} 已校验缓存（null = 未载入/载入失败） */
    let cache = null;
    /** @type {number} 载入时 mtime（ms） */
    let cachedMtime = -1;

    /** 条目级结构宽容校验：返回归一条目（缺字段空串兜底；id 缺失以 序号 兜底）。 */
    function normalizeItem(raw, fallbackSeq) {
        const src = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        return {
            id: typeof src.id === 'string' && src.id !== '' ? src.id : `item-${fallbackSeq}`,
            seq: src.seq !== undefined && src.seq !== null ? String(src.seq) : '',
            name: typeof src.name === 'string' ? src.name : '',
            detail: typeof src.detail === 'string' ? src.detail : '',
            sizeText: typeof src.sizeText === 'string' ? src.sizeText : '',
            quantity: src.quantity !== undefined && src.quantity !== null ? String(src.quantity) : '',
            unit: typeof src.unit === 'string' ? src.unit : '',
            ratio: typeof src.ratio === 'string' ? src.ratio : undefined,
            orientation: typeof src.orientation === 'string' ? src.orientation : undefined,
            ratioAspect: typeof src.ratioAspect === 'string' ? src.ratioAspect : undefined,
            ratioNote: typeof src.ratioNote === 'string' ? src.ratioNote : undefined,
            inferredRatio: src.inferredRatio === true,
            craft: Array.isArray(src.craft) ? src.craft.filter((x) => typeof x === 'string') : undefined,
            inferredCraft: src.inferredCraft === true,
            designTags: Array.isArray(src.designTags) ? src.designTags.filter((x) => typeof x === 'string') : undefined,
            inferredDesign: src.inferredDesign === true,
            noDesign: src.noDesign === true,
        };
    }

    /**
     * 读 + 校验 library.json（WBE_LIBRARY_INVALID message 带首个违规路径）。
     * @returns {object} 已校验数据 { version, sourceFile, activity, categories }
     * @throws {{ code, message, detail }} WBE_LIBRARY_INVALID
     */
    function loadValidated() {
        let raw;
        try {
            raw = fs.readFileSync(libraryFile, 'utf8');
        } catch (err) {
            throw wbeError('WBE_LIBRARY_INVALID',
                `物料库数据包缺失或损坏：请检查 data/material-library/library.json（${err && err.message}）`);
        }
        let parsed = null;
        try {
            parsed = JSON.parse(raw);
        } catch (err) {
            throw wbeError('WBE_LIBRARY_INVALID',
                `物料库数据包缺失或损坏：library.json 不是合法 JSON（${err && err.message}）`);
        }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw wbeError('WBE_LIBRARY_INVALID', '物料库数据包缺失或损坏：library.json 顶层必须是对象');
        }
        if (!Array.isArray(parsed.categories) || parsed.categories.length === 0) {
            throw wbeError('WBE_LIBRARY_INVALID',
                '物料库数据包缺失或损坏：library.json.categories 必须是非空数组（首个违规路径：categories）');
        }
        const categories = [];
        for (let ci = 0; ci < parsed.categories.length; ci++) {
            const c = parsed.categories[ci];
            if (c === null || typeof c !== 'object' || Array.isArray(c) || typeof c.id !== 'string' || c.id === '') {
                throw wbeError('WBE_LIBRARY_INVALID',
                    `物料库数据包缺失或损坏：categories[${ci}] 缺少字符串 id（首个违规路径：categories[${ci}].id）`);
            }
            const itemsRaw = Array.isArray(c.items) ? c.items : [];
            const items = itemsRaw.map((it, ii) => normalizeItem(it, ii + 1));
            categories.push({
                id: c.id,
                name: typeof c.name === 'string' ? c.name : c.id,
                items,
            });
        }
        return {
            version: typeof parsed.version === 'number' ? parsed.version : 1,
            sourceFile: typeof parsed.sourceFile === 'string' ? parsed.sourceFile : '',
            activity: parsed.activity !== null && typeof parsed.activity === 'object' && !Array.isArray(parsed.activity)
                ? parsed.activity
                : { name: '', span: '' },
            categories,
        };
    }

    /** 热载守卫：mtime 变化即重载；载入失败缓存置空（修复后下次访问自动恢复）。 */
    function ensureFresh() {
        let mtime = -1;
        try {
            mtime = fs.statSync(libraryFile).mtimeMs;
        } catch {
            mtime = -1; // 文件缺失
        }
        if (cache !== null && mtime === cachedMtime) {
            return; // 缓存仍新鲜
        }
        cache = null;
        cachedMtime = -1;
        cache = loadValidated(); // 失败抛 WBE_LIBRARY_INVALID（cache 保持 null）
        cachedMtime = mtime;
    }

    /**
     * 分类目录（#56）：{activity, categories:[{id,name,itemCount,designCount}]}
     * （designCount = 非 noDesign 条目数；含 noDesign 分类照常列出——概览页标注计数）。
     * @returns {Promise<object>}
     */
    async function listCategories() {
        ensureFresh();
        return {
            activity: cache.activity,
            categories: cache.categories.map((c) => {
                const designCount = c.items.filter((it) => it.noDesign !== true).length;
                const noDesignCount = c.items.length - designCount;
                return {
                    id: c.id,
                    name: c.name,
                    itemCount: c.items.length,
                    designCount,
                    ...(noDesignCount > 0 ? { noDesignCount } : {}),
                };
            }),
        };
    }

    /**
     * 取分类全条目（#57；**含 noDesign**——物料库页全显，流程第四步由前端过滤）。
     * @param {unknown} categoryId 分类 id
     * @returns {Promise<{ category: object }>}
     * @throws WBE_LIBRARY_INVALID / WBE_API_ERROR{fields.categoryId}（id 非法）
     */
    async function getCategory(categoryId) {
        ensureFresh();
        if (typeof categoryId !== 'string' || categoryId === '') {
            throw wbeError('WBE_API_ERROR', '缺少 categoryId', { fields: { categoryId: '必填' } });
        }
        const hit = cache.categories.find((c) => c.id === categoryId);
        if (hit === undefined) {
            throw wbeError('WBE_API_ERROR', `分类不存在: ${categoryId}`, { fields: { categoryId: '不存在' } });
        }
        return { category: { id: hit.id, name: hit.name, items: hit.items } };
    }

    /**
     * 关键词检索（导出预留、**不设端点**——179 条规模前端内存过滤即可，§8.1）。
     * @param {unknown} keyword 关键词（name/detail/sizeText 子串，大小写不敏感）
     * @returns {Promise<Array<{ categoryId: string, item: object }>>}
     */
    async function search(keyword) {
        ensureFresh();
        const q = typeof keyword === 'string' ? keyword.trim().toLowerCase() : '';
        if (q === '') return [];
        const hits = [];
        for (const c of cache.categories) {
            for (const it of c.items) {
                const text = `${it.name}\n${it.detail}\n${it.sizeText}`.toLowerCase();
                if (text.includes(q)) {
                    hits.push({ categoryId: c.id, item: it });
                }
            }
        }
        return hits;
    }

    /** 强制重载（测试/维护辅助；下次访问重新读文件）。 */
    function reload() {
        cache = null;
        cachedMtime = -1;
    }

    /**
     * 注册端点（C1 装配契约）：#56 list / #57 get。
     * @param {{ post(path: string, handler: Function): object }} router
     * @returns {object} router
     */
    function registerRoutes(router) {
        // #56 POST /api/a/material-library/list {} → { activity, categories }
        router.post('/api/a/material-library/list', async () => listCategories());
        // #57 POST /api/a/material-library/get { categoryId } → { category }
        router.post('/api/a/material-library/get', async (ctx) => {
            const body = ctx && ctx.body !== null && typeof ctx.body === 'object' ? ctx.body : {};
            return getCategory(body.categoryId);
        });
        return router;
    }

    return {
        listCategories,
        getCategory,
        search,
        reload,
        registerRoutes,
    };
}

/**
 * 模块级路由注册（C1 装配契约入口，供 main.js 统一调用
 * `materialLibraryModule.registerRoutes(router, deps)`）：优先复用 deps.materialLibrary
 * （装配层已构造的服务实例——与 listCategories 缓存共享）；deps 未含实例时按
 * deps.paths.materialLibraryDir 现场构造（测试/渐进装配友好）。
 * @param {object} router C1 createRouter() 返回的 { get, post } 对象
 * @param {{ materialLibrary?: object, paths?: { materialLibraryDir?: string } }} [deps]
 * @returns {object} 已注册的 router
 */
function registerRoutes(router, deps) {
    const d = deps || {};
    const service = d.materialLibrary && typeof d.materialLibrary.registerRoutes === 'function'
        ? d.materialLibrary
        : createMaterialLibrary({ libraryDir: d.paths ? d.paths.materialLibraryDir : null });
    return service.registerRoutes(router);
}

module.exports = {
    createMaterialLibrary,
    registerRoutes,
    LIBRARY_FILENAME,
};
