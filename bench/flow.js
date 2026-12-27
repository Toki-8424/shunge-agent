'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {isDeepStrictEqual} = require('node:util');
const result = {synthetic:true};
let stage = 'setup';
async function run() {
    const {createWorkspace} = require('../trial/design');
    const {createProjects} = require('../trial/projects');
    const library = require('../trial/references');
    const parent = fs.realpathSync(os.tmpdir());
    const root = fs.mkdtempSync(path.join(parent,'synthetic-flow-'));
    let workspace, first;
    try {
        const refs = {...library, async findReferences(query, options) {
            assert.equal(options.synthetic,true);
            assert.equal(options.online,false);
            const items = await library.findReferences(query,options);
            if (query.query?.includes('建筑')) first ??= items[0];
            return items;
        }};
        workspace = createWorkspace(root,{synthetic:true,refs});
        const projects = createProjects(root);
        const talk = workspace.talk;
        stage = 'search';
        const search = await talk('库里搜建筑');
        assert.ok(first && search.includes(`1. ${first.label}`));
        result.search = true;
        stage = 'selection';
        assert.ok((await talk('选第1张')).includes(`已选第1张「${first.label}」`));
        const preview = library.referencePreview(first,{synthetic:true});
        assert.ok(preview.analysis && preview.palette?.length === 4);
        result.selection = true;
        stage = 'brief';
        await talk('做张校园开放日海报，学校是示例学校，5月8日 09:30，地点：东门，参与方式：现场签到');
        stage = 'confirm';
        assert.ok((await talk('确认')).includes('按选中参考出稿'));
        stage = 'draft';
        await talk('按选中参考出稿');
        const rows = projects.list();
        assert.equal(rows.length,1);
        function verify(status) {
            const project = projects.get(rows[0].id);
            assert.equal(project.status,status);
            assert.equal(project.data.referenceId, first.id);
            assert.deepEqual(project.data.referenceAnalysis,preview.analysis);
            assert.deepEqual(project.data.palette,preview.palette);
            return project;
        }
        const {data,dir} = verify('draft');
        result.draft = true;
        stage = 'fields';
        const checks = {kind:data.kind==='event',school:data.school==='示例学校',time:/5月8日\s*0?9[:：]30/.test(data.time),place:data.platform==='东门',action:data.action==='现场签到',topic:[data.topic,data.title].some(v=>v?.includes('校园开放日'))};
        result.fields = checks;
        assert.ok(Object.values(checks).every(Boolean));
        stage = 'get';
        assert.equal(path.dirname(dir),root);
        const entry = fs.readFileSync(path.join(dir,'同步画布.html'),'utf8');
        const url = new URL(entry.match(/href="([^"]+)"/)[1]);
        assert.ok(url.protocol==='http:' && url.hostname==='127.0.0.1' && url.port && !url.username && !url.password);
        const options = {redirect:'error',signal:AbortSignal.timeout(5000)};
        const get = await fetch(url,options);
        result.get = get.status;
        assert.equal(get.status,200);
        assert.ok((await get.text()).includes('<svg'));
        stage = 'post';
        const title = '走进美丽校园';
        assert.notEqual(data.title,title);
        const {referenceAnalysis,speaker,audience,...brief} = data;
        const post = await fetch(url,{...options,method:'POST',headers:{Origin:url.origin,'Content-Type':'application/json','If-Match':'1'},body:JSON.stringify({...brief,title})});
        result.post = post.status;
        assert.equal(post.status,200);
        assert.deepEqual(await post.json(),{ok:true,revision:2});
        stage = 'saved';
        const saved = verify('draft');
        assert.equal(saved.data.title,title);
        result.titleUpdated = true;
        stage = 'delivery';
        assert.ok((await talk('确认交付')).includes('本机已交付'));
        const delivered = verify('delivered');
        assert.ok(isDeepStrictEqual(saved.data,delivered.data));
        assert.ok(fs.readFileSync(path.join(dir,'海报.svg'),'utf8').includes(title));
        result.status = delivered.status;
        result.compositionPreserved = result.palettePreserved = true;
    } finally {
        try { await workspace?.close(); }
        finally {
            assert.equal(path.dirname(root),parent);
            assert.match(path.basename(root),/^synthetic-flow-[a-zA-Z0-9]{6}$/);
            assert.equal(fs.realpathSync(root),root);
            fs.rmSync(root,{recursive:true});
        }
    }
}
run().then(() => console.log(JSON.stringify({...result,ok:true})), () => {
    process.exitCode = 1;
    console.log(JSON.stringify({...result,ok:false,stage}));
});
