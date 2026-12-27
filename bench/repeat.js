'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const result = {synthetic:true, emptyGallery:true, confirmed:0, drafts:0, selfChecks:0, delivered:0, rated:0};
let stage = 'setup';
async function run() {
    const {createWorkspace} = require('../trial/design');
    const {createProjects} = require('../trial/projects');
    const parent = fs.realpathSync(os.tmpdir());
    const root = fs.mkdtempSync(path.join(parent,'synthetic-repeat-'));
    const owner = path.join(root,'one'), other = path.join(root,'two');
    const open = dir => createWorkspace(dir,{synthetic:true,refs:{findReferences:async () => []}});
    const brief = i => `做张校园开放日海报，学校是示例学校，5月${i}日 09:30，地点：东门，参与方式：现场签到`;
    const snapshot = (store,id) => {
        const project = store.get(id);
        assert.equal(path.dirname(project.dir),owner);
        return {project,files:['海报.svg','编辑.html'].map(name=>fs.readFileSync(path.join(project.dir,name)))};
    };
    let a,b;
    try {
        stage = 'workspace';
        a = open(owner);
        let store = createProjects(owner);
        const ids = [];
        for (let i=1;i<=20;i++) {
            // Most frequently used A has low scores. Only high ratings should affect suggestions.
            const style = i<=11 ? 'A' : i<=17 ? 'B' : 'C';
            const score = style==='A' ? 3 : style==='B' ? 4 : 5;
            stage = 'brief';
            assert.match(await a.talk(i===1 ? brief(i) : `重新，${brief(i)}`),/文案建议/);
            stage = 'confirm';
            const choices = await a.talk('确认');
            assert.match(choices,/A、B 或 C/);
            result.confirmed++;
            stage = 'draft';
            assert.match(await a.talk(style),/本机草稿/);
            const rows = store.list();
            assert.equal(rows.length,i);
            const {id} = rows[0];
            assert.ok(!ids.includes(id));
            ids.push(id);
            const draft = store.get(id);
            assert.equal(draft.status,'draft');
            assert.equal(draft.data.style,style);
            assert.ok(draft.data.time.includes(`5月${i}日`));
            result.drafts++;
            stage = 'selfCheck';
            assert.match(await a.talk('自检'),/自检未发现/);
            result.selfChecks++;
            stage = 'delivery';
            const delivery = await a.talk('确认交付');
            assert.ok(delivery.includes('自动自检通过') && delivery.includes('本机已交付'));
            assert.equal(store.get(id).status,'delivered');
            result.delivered++;
            stage = 'rating';
            assert.match(await a.talk(`打${score}分，版式清晰`),/已记录评价/);
            const item = store.get(id);
            assert.equal(item.status,'rated');
            assert.equal(item.rating,score);
            assert.ok(item.comment.includes('版式清晰'));
            result.rated++;
        }
        const first = snapshot(store,ids[0]);
        stage = 'restart';
        await a.close();
        a = open(owner);
        store = createProjects(owner);
        const history = await a.talk('历史项目');
        assert.ok(ids.every(id=>history.includes(id)));
        assert.equal(store.preferences().style,'B');
        result.history = ids.length;
        result.highScorePreference = true;
        stage = 'isolation';
        b = open(other);
        const isolated = createProjects(other);
        assert.equal(isolated.get(ids[0]),null);
        assert.deepEqual(isolated.preferences(),{});
        assert.match(await b.talk('历史项目'),/暂无本机项目/);
        const denial = await b.talk(`复用项目 ${ids[0]}`);
        assert.ok(denial.includes('未找到') && !denial.includes(first.project.data.school));
        assert.equal(isolated.list().length,0);
        result.crossUserDenied = true;
        stage = 'reuse';
        assert.match(await a.talk(`复用项目 ${ids[0]}`),/原件保留/);
        await a.talk('修改标题：一起走进校园');
        assert.match(await a.talk('确认'),/(?:上次|当前风格)为 A/);
        assert.match(await a.talk('沿用原风格'),/本机草稿/);
        assert.match(await a.talk('确认交付'),/本机已交付/);
        const rows = store.list();
        assert.equal(rows.length,21);
        const copy = store.get(rows[0].id);
        assert.notEqual(copy.dir,first.project.dir);
        assert.equal(copy.status,'delivered');
        assert.equal(copy.data.title,'一起走进校园');
        assert.equal(copy.data.time,first.project.data.time);
        assert.equal(copy.data.style,first.project.data.style);
        assert.deepEqual(snapshot(store,ids[0]),first);
        result.reusedAfterRestart = result.originalUnchanged = true;
        stage = 'sameSessionSuggestion';
        const summary = store.preferences().summary;
        assert.ok(summary.includes('高分') && summary.includes('B'));
        assert.match(await a.talk(`重新，${brief(22)}`),/文案建议/);
        assert.ok((await a.talk('确认')).includes(summary));
        result.sameSessionSuggestion = true;
        stage = 'newBrief';
        await a.close();
        a = open(owner);
        assert.match(await a.talk(brief(22)),/文案建议/);
        stage = 'suggestion';
        const suggestion = await a.talk('确认');
        assert.ok(suggestion.includes(summary));
        result.suggestedHighScoreStyle = true;
        stage = 'forget';
        const before = rows.map(row => snapshot(store,row.id));
        assert.match(await a.talk('忘记评分'),/确认忘记评分/);
        assert.equal(store.list().filter(row => row.status==='rated').length,20);
        assert.match(await a.talk('确认忘记评分'),/已清除 20/);
        await a.close();
        a = open(owner);
        store = createProjects(owner);
        assert.deepEqual(store.preferences(),{});
        assert.equal(store.list().length,21);
        rows.forEach(({id},index) => {
            const expected = before[index];
            Object.assign(expected.project,{status:'delivered',rating:null,comment:''});
            assert.deepEqual(snapshot(store,id),expected);
        });
        assert.match(await a.talk(brief(23)),/文案建议/);
        const cleared = await a.talk('确认');
        assert.ok(cleared.includes('A、B 或 C') && !cleared.includes(summary));
        result.ratingsForgotten = 20;
        result.artifactsRetained = rows.length;
    } finally {
        try { await Promise.all([a?.close(),b?.close()]); }
        finally {
            assert.equal(path.dirname(root),parent);
            assert.match(path.basename(root),/^synthetic-repeat-[a-zA-Z0-9]{6}$/);
            assert.equal(fs.realpathSync(root),root);
            fs.rmSync(root,{recursive:true});
        }
    }
}
run().then(() => console.log(JSON.stringify({...result,ok:true})), () => {
    process.exitCode = 1;
    console.log(JSON.stringify({...result,ok:false,stage}));
});
