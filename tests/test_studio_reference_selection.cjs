'use strict';

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {runInNewContext} = require('node:vm');

const source = readFileSync(path.join(__dirname, '../bittertle-art-factory.user.js'), 'utf8').replaceAll('\r\n', '\n');

function section(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, startMarker);
  return source.slice(start, end);
}

const code = [
  section('  const STUDIO_FIELDS=', '  function migratePhotoMixToStudio('),
  section('  function generateQueue(', '  // Read-only adapter.'),
  section('  function renderGenerationProgress(', '  const STUDIO_CSS='),
  section('  const STUDIO_UI_MODES=', '  function studioGroups('),
  section('  function studioRandomUsage(', '  function studioPoolField('),
  section('  function onStudioClick(', '  function onStudioSubmit('),
  section('  function activeStudioConfig(', '  function referenceImageMarkup('),
  section('  function getReferences(', '  function setReferenceSource('),
  section('  function ensureReferenceSourceReady(', '  function renderFolderControls('),
  section('  function onReferenceMDChange(', '  const REFERENCE_INPUT_CSS='),
].join('\n');

function fixture() {
  const records = [
    {id:'ref-a', title:'图片一', collectionId:'folder-a', relativePath:'same.webp', prompt:'海边的晨光'},
    {id:'ref-b', title:'图片二', collectionId:'folder-b', relativePath:'same.webp', prompt:'林间的暮色'},
    {id:'ref-c', title:'图片三', collectionId:'folder-b', relativePath:'field.webp', prompt:'原野的风'},
  ].map(record => ({...record, source:'folder', fields:{}}));
  const folder = {
    state:{status:'ready', collections:[{id:'folder-a',name:'文件夹一'},{id:'folder-b',name:'文件夹二'}]},
    getRecords:() => records,
  };
  const writes = [];
  const context = {
    lib:{selection:{quantity:2}},
    view:{studioRefSelectedOnly:false},
    run:{queue:[], done:0, next:0, status:'待命', running:false},
    runNotice:'',
    referenceBusy:false,
    localFolderOperation:false,
    LIB_KEY:'library',
    MAX_JOBS:100,
    REFERENCE_PAGE_SIZE:2,
    clone:structuredClone,
    esc:String,
    button:(action, label) => '<button data-act="' + action + '">' + label + '</button>',
    opt:(value,label,selected) => '<option value="' + value + '"' + (value === selected ? ' selected' : '') + '>' + label + '</option>',
    render:() => {},
    store:(_key, state) => writes.push(state),
    getStoredReferences:() => [],
    getLocalFolder:() => folder,
    visibleLocalReferences:items => items,
    onReferenceUseClick:() => false,
    onReferenceUseChange:() => false,
    studioReferenceUsageControls:() => '',
    referenceImageMarkup:() => '',
    referencePairStatus:() => '',
  };
  const app = runInNewContext(code + '\n({emptyStudio, onReferenceMDChange, onStudioChange, onStudioInput, onStudioClick, renderStudioBuild, generateQueue})', context);
  context.lib.studio = {...app.emptyStudio(), mode:'references', shuffle:false};
  return {
    context, writes,
    pickFolder:(folderId) => app.onReferenceMDChange({dataset:{referenceSourceFilter:'studio'}, value:folderId ? 'collection:' + folderId : ''}),
    pickImage:(id, checked=true) => app.onStudioChange({dataset:{studioRefCheck:id}, checked}),
    onlySelected:(checked) => app.onStudioChange({dataset:{studioRefSelectedOnly:''}, checked}),
    search:(value) => app.onStudioInput({dataset:{studioRefSearch:''}, value}),
    action:(action) => app.onStudioClick(action),
    html:() => app.renderStudioBuild(),
    sources:(quantity) => Array.from(app.generateQueue(quantity), job => job.studioReferenceId),
  };
}

test('a reference stays checked and queues jobs after switching to a different folder', () => {
  const app = fixture();
  app.pickFolder('folder-a');
  app.pickImage('ref-a');
  app.pickFolder('folder-b');

  assert.doesNotMatch(app.html(), /data-studio-ref-check="ref-a"/);
  assert.deepEqual(app.sources(1), ['ref-a']);
  app.pickImage('ref-b');
  assert.deepEqual(app.sources(2), ['ref-a','ref-b']);

  app.pickFolder('folder-a');
  assert.match(app.html(), /data-studio-ref-check="ref-a"[^>]* checked>/);
  assert.equal(app.writes.length, 2);
});

test('selected-only combines with folder and search filters without saving or changing the batch', () => {
  const app = fixture();
  app.pickImage('ref-a');
  app.pickImage('ref-b');
  app.context.view.referencePages = {studio:2};
  app.onlySelected(true);

  assert.equal(app.context.view.referencePages.studio, 1);
  assert.match(app.html(), /data-studio-ref-selected-only checked/);
  assert.match(app.html(), /data-studio-ref-check="ref-a"/);
  assert.match(app.html(), /data-studio-ref-check="ref-b"/);
  assert.doesNotMatch(app.html(), /data-studio-ref-check="ref-c"/);

  app.pickFolder('folder-b');
  assert.doesNotMatch(app.html(), /data-studio-ref-check="ref-a"/);
  assert.match(app.html(), /data-studio-ref-check="ref-b"/);
  app.search('图片三');
  assert.match(app.html(), /当前筛选下没有参考图片/);
  assert.deepEqual(app.sources(2), ['ref-a','ref-b']);
  assert.equal(app.writes.length, 2);
});

test('select all follows the current filters and retains selections in other folders', () => {
  const app = fixture();
  app.pickImage('ref-a');
  app.pickFolder('folder-b');
  app.search('图片二');
  app.action('studio-ref-all');
  assert.deepEqual(app.sources(2), ['ref-a','ref-b']);

  app.search('');
  app.onlySelected(true);
  app.action('studio-ref-all');
  assert.deepEqual(app.sources(2), ['ref-a','ref-b']);

  app.pickImage('ref-b', false);
  assert.match(app.html(), /当前筛选下没有参考图片/);
  assert.deepEqual(app.sources(1), ['ref-a']);
  app.onlySelected(false);
  assert.match(app.html(), /data-studio-ref-check="ref-b"/);
  assert.match(app.html(), /data-studio-ref-check="ref-c"/);
});

test('preview, generation and their hint are below progress in the right sidebar', () => {
  const html = fixture().html();
  const sidebar = html.indexOf('<div class="studio-build-sidebar">');
  const progress = html.indexOf('任务进度');
  const actions = html.indexOf('<div class="panel studio-generation-actions">');
  assert.ok(sidebar > html.indexOf('本批参考图片') && progress > sidebar && actions > progress);
  assert.doesNotMatch(html.slice(0, sidebar), /data-act="(?:preview|run-main)"/);
  assert.match(html.slice(actions), /data-act="preview"[\s\S]*data-act="run-main"[\s\S]*先检查整批预览/);
});
