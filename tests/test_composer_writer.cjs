'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');

const root=path.resolve(__dirname,'..');
const final=path.join(root,'bittertle-art-factory.user.js');
const script=process.argv[2]||final;
const source=fs.readFileSync(script,'utf8').replace(/\r\n/g,'\n');
const begin=source.indexOf('  let composerWriteDepth=0');
const tracker=source.indexOf('  function trackComposerEdit(event) {',begin);
const navigationTracker=source.indexOf('  function trackComposerNavigation(event) {',tracker);
const end=source.indexOf('\n  }',navigationTracker);
assert(begin>=0&&tracker>begin&&navigationTracker>tracker&&end>navigationTracker,'Actual composer writer/edit/navigation tracker boundaries must be present');
const writer=source.slice(begin,end+'\n  }'.length);
const sendBegin=source.indexOf('clickSend:()=>{');
const sendEnd=source.indexOf('},sleep:wait',sendBegin);
const sendBody=sendBegin>=0&&sendEnd>sendBegin?source.slice(sendBegin+'clickSend:()=>{'.length,sendEnd):'';
assert(!script.endsWith('.user.js')||sendBody,'Integrated userscript must expose the actual clickSend callback; never skip this coverage');

function setup(options={}){
  const counters={synthetic:0,native:0,userEdit:0,commands:[],rangeSelect:0,rangeCollapse:0};
  let selectedRange=null,api;
  class FakeEvent{
    constructor(type,init={}){Object.assign(this,{type,isTrusted:false,bubbles:false},init);}
  }
  class FakeInputEvent extends FakeEvent{}
  class Editor{
    constructor(tagName='DIV'){this.tagName=tagName;this.text=options.text??'OLD DRAFT';this.listeners=new Map();this.children=new Set();}
    focus(){if(options.throwFocus)throw Error('focus failed');}
    contains(target){return this.children.has(target);}
    addEventListener(type,listener){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(listener);}
    removeEventListener(type,listener){this.listeners.get(type)?.delete(listener);}
    dispatchEvent(event){counters.synthetic++;return emit(event);}
  }
  class Textarea extends Editor{
    constructor(){super('TEXTAREA');}
    get value(){return this.text;}
    set value(value){this.text=String(value);}
  }
  const input=options.textarea?new Textarea():new Editor();
  const panel={id:'own-script-panel'};
  function emit(event){
    event.target ||= input;
    event.composedPath ||= ()=>[event.target,input];
    api.trackComposerEdit(event);
    for(const listener of [...(input.listeners.get(event.type)||[])])listener(event);
    if(options.throwInput)throw Error('input observer failed');
    return true;
  }
  function nativeInput(text=input.text,type='input'){
    input.text=text;counters.native++;
    emit(new FakeInputEvent(type,{isTrusted:true,inputType:'insertText'}));
  }
  const page={
    editor:()=>options.noEditor?null:input,
    read:()=>({composerEditable:options.editable!==false}),
    composerText:()=>input.text,
    sendButton:()=>options.noSend?null:{click(){
      nativeInput('');
      if(options.throwSend)throw Error('send failed');
    }},
  };
  const selection={removeAllRanges(){selectedRange=null;},addRange(range){selectedRange=range;}};
  const context={
    page,root:panel,runner:{userEdit(){counters.userEdit++;}},
    URL,location:new URL('https://chatgpt.com/c/current'),
    Event:FakeEvent,InputEvent:FakeInputEvent,HTMLTextAreaElement:Textarea,
    window:{getSelection:()=>options.noSelection?null:selection},
    document:{
      createRange(){return {full:false,node:null,selectNodeContents(node){this.node=node;this.full=true;counters.rangeSelect++;},collapse(){this.full=false;counters.rangeCollapse++;}};},
      execCommand(command,_ui,text){
        counters.commands.push(command);
        if(options.throwCommand)throw Error('native command failed');
        if(options.rejectCommand)return false;
        if(command==='insertText')input.text=selectedRange?.full?String(text):input.text+String(text);
        else if(command==='delete'&&!options.deleteNoEffect&&selectedRange?.full)input.text='';
        if(options.nativeBeforeInput)nativeInput(input.text,'beforeinput');
        if(options.nativeInput!==false)nativeInput(input.text);
        return true;
      },
    },
  };
  const exported=writer+`\n globalThis.__api={writeComposer,trackComposerEdit,trackComposerNavigation,${sendBody?'clickSend:()=>{'+sendBody+'},':''}get depth(){return composerWriteDepth;},get revision(){return composerEditRevision;},get navigationRevision(){return composerNavigationRevision;}};`;
  vm.runInNewContext(exported,context,{filename:script});api=context.__api;
  return {api,input,page,panel,counters,emit,nativeInput};
}

test('textarea writer replaces existing content and sends one input notification',()=>{
  const h=setup({textarea:true,text:'existing draft'});h.api.writeComposer('replacement prompt');
  assert.equal(h.input.value,'replacement prompt');assert.equal(h.counters.synthetic,1);assert.equal(h.api.depth,0);assert.equal(h.api.revision,0);assert.equal(h.counters.userEdit,0);
});
test('contenteditable writer selects all previous contents and replaces instead of appending',()=>{
  const h=setup({text:'restored old prompt'});h.api.writeComposer('new prompt');
  assert.equal(h.input.text,'new prompt');assert.equal(h.counters.rangeSelect,1);assert.equal(h.counters.rangeCollapse,0);assert.deepEqual(h.counters.commands,['insertText']);
});
test('native input emitted by execCommand is not followed by a second synthetic input',()=>{
  const h=setup({nativeInput:true});h.api.writeComposer('once');
  assert.equal(h.counters.native,1);assert.equal(h.counters.synthetic,0);assert.equal(h.input.listeners.get('input').size,0);
});
test('execCommand without an input event receives exactly one fallback notification',()=>{
  const h=setup({nativeInput:false});h.api.writeComposer('once');
  assert.equal(h.counters.native,0);assert.equal(h.counters.synthetic,1);assert.equal(h.api.revision,0);assert.equal(h.input.listeners.get('input').size,0);
});
test('textarea clear empties the native value without leaving a duplicated draft',()=>{
  const h=setup({textarea:true});h.api.writeComposer('');
  assert.equal(h.input.text,'');assert.equal(h.counters.synthetic,1);assert.equal(h.api.depth,0);
});
test('contenteditable clear uses the selected editor and one native input event',()=>{
  const h=setup();h.api.writeComposer('');
  assert.equal(h.input.text,'');assert.deepEqual(h.counters.commands,['delete']);assert.equal(h.counters.native,1);assert.equal(h.counters.synthetic,0);
});
test('contenteditable clear adds one fallback only when native input is absent',()=>{
  const h=setup({nativeInput:false});h.api.writeComposer('');
  assert.equal(h.input.text,'');assert.equal(h.counters.native,0);assert.equal(h.counters.synthetic,1);assert.equal(h.api.depth,0);
});
test('an already empty editor needs no delete or input event and releases the guard',()=>{
  const h=setup({text:' \u200b\u200d\ufeff\n'});h.api.writeComposer('');
  assert.equal(h.counters.commands.length,0);assert.equal(h.counters.native+h.counters.synthetic,0);assert.equal(h.api.depth,0);assert.equal(h.input.listeners.get('input').size,0);
});
test('missing or disabled editor rejects the write without changing its contents',()=>{
  for(const options of [{noEditor:true},{editable:false}]){
    const h=setup(options);assert.throws(()=>h.api.writeComposer('new'),/输入框/);assert.equal(h.input.text,'OLD DRAFT');assert.equal(h.api.depth,0);assert.equal(h.counters.commands.length,0);
  }
});
test('writer exceptions always release writeDepth and remove temporary input observers',()=>{
  for(const options of [{throwFocus:true},{noSelection:true},{throwCommand:true},{rejectCommand:true},{throwInput:true},{textarea:true,throwInput:true}]){
    const h=setup(options);assert.throws(()=>h.api.writeComposer('new'));assert.equal(h.api.depth,0,JSON.stringify(options));assert.equal(h.input.listeners.get('input')?.size||0,0,JSON.stringify(options));
  }
});
test('failed native deletion is reported and still releases the guard',()=>{
  const h=setup({deleteNoEffect:true});assert.throws(()=>h.api.writeComposer(''),/清空/);assert.equal(h.input.text,'OLD DRAFT');assert.equal(h.api.depth,0);assert.equal(h.input.listeners.get('input').size,0);
});
test('trusted manual input with identical text advances the revision and invokes userEdit',()=>{
  const h=setup({text:'same prompt'});h.nativeInput('same prompt');
  assert.equal(h.input.text,'same prompt');assert.equal(h.api.revision,1);assert.equal(h.counters.userEdit,1);
});
test('trusted input from a descendant of the composer is treated as manual editing',()=>{
  const h=setup(),child={id:'editor-paragraph'};h.input.children.add(child);
  h.api.trackComposerEdit({isTrusted:true,target:child,composedPath:()=>[child,h.input]});
  assert.equal(h.api.revision,1);assert.equal(h.counters.userEdit,1);
});
test('synthetic external input and unrelated or own-panel trusted input are ignored',()=>{
  const h=setup();
  h.emit({type:'input',isTrusted:false,target:h.input});
  h.api.trackComposerEdit({isTrusted:true,target:{id:'other'},composedPath:()=>[]});
  h.api.trackComposerEdit({isTrusted:true,target:h.input,composedPath:()=>[h.input,h.panel]});
  assert.equal(h.api.revision,0);assert.equal(h.counters.userEdit,0);
});
test('trusted native beforeinput/input caused synchronously by script writing do not count as manual edits',()=>{
  const h=setup({nativeBeforeInput:true});h.api.writeComposer('script text');
  assert.equal(h.counters.native,2);assert.equal(h.api.revision,0);assert.equal(h.counters.userEdit,0);assert.equal(h.api.depth,0);
});
test('actual integrated send callback guards synchronous input caused by the send button',{skip:!sendBody},()=>{
  const h=setup();h.api.clickSend();
  assert.equal(h.input.text,'');assert.equal(h.counters.native,1);assert.equal(h.api.revision,0);assert.equal(h.counters.userEdit,0);assert.equal(h.api.depth,0);
});
test('actual integrated send callback releases writeDepth even if the button throws',{skip:!sendBody},()=>{
  const h=setup({throwSend:true});assert.throws(()=>h.api.clickSend(),/send failed/);assert.equal(h.api.depth,0);assert.equal(h.api.revision,0);
  h.nativeInput('manual after failed send');assert.equal(h.api.revision,1);assert.equal(h.counters.userEdit,1);
});

function navigationClick(h,href,overrides={}){
  const link={target:'',getAttribute:key=>key==='href'?href:null,hasAttribute:()=>false};
  const target={closest:selector=>selector==='a[href]'?link:null};
  return {isTrusted:true,defaultPrevented:false,button:0,target,composedPath:()=>[target,link],...overrides};
}
test('a trusted primary link click to a different chat path advances the navigation revision',()=>{
  const h=setup();h.api.trackComposerNavigation(navigationClick(h,'/c/another-chat'));
  assert.equal(h.api.navigationRevision,1);assert.equal(h.api.revision,0);assert.equal(h.counters.userEdit,0);
});
test('scripted and middle-button link clicks do not change the navigation revision',()=>{
  const h=setup();
  h.api.trackComposerNavigation(navigationClick(h,'/c/another-chat',{isTrusted:false}));
  h.api.trackComposerNavigation(navigationClick(h,'/c/another-chat',{button:1}));
  assert.equal(h.api.navigationRevision,0);
});
test('a trusted link click within the same path, including query or fragment changes, is not a chat navigation',()=>{
  const h=setup();
  for(const href of ['/c/current','/c/current?tab=1#reply','https://chatgpt.com/c/current#latest'])h.api.trackComposerNavigation(navigationClick(h,href));
  assert.equal(h.api.navigationRevision,0);
});
