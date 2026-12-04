const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const src=readFileSync(require('node:path').join(__dirname,'../bittertle-art-factory.user.js'),'utf8');
const body=src.slice(src.indexOf('  const browserArchiveSelection=new Set();'),src.indexOf('  function deleteReference(id){'));
function fixture(allow=true){
 let records=[{id:'ref-a',title:'A',updatedAt:'1'},{id:'ref-b',title:'B',updatedAt:'1'}],calls=[],prompts=[],dropped=[];
 const c={view:{},referenceBusy:false,localFolderOperation:false,referenceMeta:()=>'',esc:s=>String(s),button:(_,t)=>t,shadow:{querySelectorAll:()=>[],querySelector:()=>null},getStoredReferences:()=>records,commitReferenceAndStudio:r=>{calls.push(r.map(x=>x.id));records=r;},confirm:t=>{prompts.push(t);return typeof allow==='function'?allow(records):allow;},dropStudioReferenceUi:id=>dropped.push(id),referenceDraft:null,referencePreview:null,referenceDirty:false,referenceMessage:'',render:()=>{}};
 const api=runInNewContext(body+'\n({renderBrowserArchiveBulk,onBrowserArchiveBulkClick,onBrowserArchiveBulkChange,deleteSelectedBrowserArchives});',c);
 return {api,c,calls,prompts,dropped};
}
function pick(api,id,checked=true){return api.onBrowserArchiveBulkChange({dataset:{browserArchiveSelect:id},checked});}
test('opens an unchecked browser-only list and removes only selected current archive IDs',()=>{
 const {api,calls,prompts,dropped}=fixture();
 assert.match(api.renderBrowserArchiveBulk(),/批量删除浏览器存档/);
 api.onBrowserArchiveBulkClick('ref-browser-bulk');
 const html=api.renderBrowserArchiveBulk();assert.match(html,/ref-a/);assert.doesNotMatch(html,/ref-folder|ref-a" checked/);
 pick(api,'ref-a');pick(api,'ref-folder');
 assert.equal(api.deleteSelectedBrowserArchives(),1);
 assert.equal(calls.length,1);assert.equal(calls[0].join(','),'ref-b');
 assert.match(prompts[0],/删除 1 张/);assert.deepEqual(dropped,['ref-a']);
});
test('cancel confirmation never writes storage',()=>{
 const {api,calls,prompts}=fixture(false);
 api.onBrowserArchiveBulkClick('ref-browser-bulk');api.onBrowserArchiveBulkClick('ref-browser-all');
 assert.equal(api.deleteSelectedBrowserArchives(),0);assert.equal(calls.length,0);assert.match(prompts[0],/删除 2 张/);
});
test('select all and deselect all use only browser archives and empty selection never prompts',()=>{
 const {api,calls,prompts}=fixture();
 api.onBrowserArchiveBulkClick('ref-browser-bulk');api.onBrowserArchiveBulkClick('ref-browser-all');
 assert.match(api.renderBrowserArchiveBulk(),/删除所选（2）/);
 api.onBrowserArchiveBulkClick('ref-browser-none');api.deleteSelectedBrowserArchives();
 assert.deepEqual(prompts,[]);assert.deepEqual(calls,[]);
});
test('rejects stale selection after confirmation',()=>{
 const {api,calls}=fixture(records=>{records[0]={...records[0],updatedAt:'2'};return true;});
 api.onBrowserArchiveBulkClick('ref-browser-bulk');pick(api,'ref-a');
 assert.throws(()=>api.deleteSelectedBrowserArchives(),/未删除/);assert.equal(calls.length,0);
});
test('blocks deletion while a local operation is running',()=>{
 const {api,c,calls,prompts}=fixture();
 api.onBrowserArchiveBulkClick('ref-browser-bulk');pick(api,'ref-a');c.localFolderOperation=true;
 api.onBrowserArchiveBulkClick('ref-browser-remove');assert.deepEqual(prompts,[]);assert.deepEqual(calls,[]);
});
test('a storage failure does not clear the selection or drop reference UI',()=>{
 const {api,c,dropped}=fixture();
 api.onBrowserArchiveBulkClick('ref-browser-bulk');pick(api,'ref-a');
 c.commitReferenceAndStudio=()=>{throw Error('storage failure');};
 assert.throws(()=>api.deleteSelectedBrowserArchives(),/storage failure/);assert.deepEqual(dropped,[]);
 assert.match(api.renderBrowserArchiveBulk(),/删除所选（1）/);
});
