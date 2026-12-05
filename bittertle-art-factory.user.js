// ==UserScript==
// @name         菖蒲 · 美术工厂
// @name:zh-CN   菖蒲美术工坊 · 三次元版
// @namespace    local.shobu.art-factory.simple
// @version      1.6.5
// @description  菖蒲美术工坊 · 三次元版；参考整套随机与按字段混合池可同时选用；手动优先；本地同名MD图库与自动队列。
// @homepageURL  https://github.com/Geminichangpu/bittertle-art-factory
// @supportURL   https://github.com/Geminichangpu/bittertle-art-factory/issues
// @updateURL    https://raw.githubusercontent.com/Geminichangpu/bittertle-art-factory/main/bittertle-art-factory.meta.js
// @downloadURL  https://raw.githubusercontent.com/Geminichangpu/bittertle-art-factory/main/bittertle-art-factory.user.js
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        GM_addValueChangeListener
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

// 菖蒲美术工坊 · 三次元版
// 比特尔特岛官方免费版与小工具：https://pan.baidu.com/s/1uUgluXU2MTgLQRiAUAfz6w?pwd=PTLT
// 比特尔特岛官方 Steam 商店：https://store.steampowered.com/app/4304520/_/

(() => {
  'use strict';
  // 自动生成只操作网页输入控件；本地图库通过用户选择或拖入的目录读取原图。
  const REFERENCE_IMAGE_MIME=Object.freeze({
    jpg:'image/jpeg',jpeg:'image/jpeg',jpe:'image/jpeg',jfif:'image/jpeg',pjpeg:'image/jpeg',pjp:'image/jpeg',
    png:'image/png',apng:'image/apng',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',
    avif:'image/avif',svg:'image/svg+xml',ico:'image/x-icon',cur:'image/x-icon',
    tif:'image/tiff',tiff:'image/tiff',heic:'image/heic',heif:'image/heif',jxl:'image/jxl'
  });
  const REFERENCE_IMAGE_EXTENSIONS=Object.keys(REFERENCE_IMAGE_MIME);
  const REFERENCE_IMAGE_PATTERN=new RegExp('\\.('+REFERENCE_IMAGE_EXTENSIONS.join('|')+')$','i');
  const REFERENCE_IMAGE_ACCEPT=REFERENCE_IMAGE_EXTENSIONS.map(extension=>'.'+extension).join(',');
  const REFERENCE_IMAGE_FORMAT_LABEL='JPG / JPEG / JFIF、PNG / APNG、WebP、GIF、BMP、AVIF、SVG、ICO、TIFF、HEIC / HEIF、JXL';
  function isReferenceImageName(name){return REFERENCE_IMAGE_PATTERN.test(String(name||''));}
  function referenceImageMime(name){return REFERENCE_IMAGE_MIME[String(name||'').split('.').pop().toLowerCase()]||'application/octet-stream';}
  function referenceImagePickerTypes(){
    const accept={};for(const extension of REFERENCE_IMAGE_EXTENSIONS)(accept[REFERENCE_IMAGE_MIME[extension]] ||= []).push('.'+extension);
    return [{description:'图片',accept}];
  }

  const VERSION = '1.6.5';
  const LIB_KEY='shobu_v100_library', LEGACY_KEY='shobu_v043_library', LEGACY_IMPORT_KEY='shobu_v100_legacy_import';
  const RUN_KEY='shobu_v060_run', CONTROL_KEY='shobu_v060_control';
  const UI_ZOOM_KEY='shobu_v064_ui_zoom', INTERVAL_KEY='shobu_v065_random_interval', HISTORY_KEY='shobu_v046_history';
  const CHAT_LIMIT=10,MAX_JOBS=100;
  const DEFAULT_INTERVAL={minSeconds:3,maxSeconds:9};
  const $=(sel,root=document)=>root.querySelector(sel);
  const $$=(sel,root=document)=>Array.from(root.querySelectorAll(sel));
  const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const clone=x=>JSON.parse(JSON.stringify(x));
  const uid=p=>`${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`;
  const now=()=>new Date().toLocaleString('zh-CN',{hour12:false});
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const lines=x=>[...new Set(String(x||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];
  const read=(k,fallback)=>{try{const x=GM_getValue(k,null);return x==null?fallback:typeof x==='string'?JSON.parse(x):x;}catch{return fallback;}};
  const store=(k,v)=>{if(k===LIB_KEY&&upgradeBackupFailed)preservePhotoUpgradeLibrary(read(LIB_KEY,null));const result=GM_setValue(k,v);if(k===LIB_KEY)upgradeBackupFailed=false;return result;};
  const button=(key,label,css='',rest='')=>`<button type="button" data-act="${esc(key)}" class="${esc(css)}" ${rest}>${esc(label)}</button>`;
  const choices=(items,value)=>items.map(x=>`<option value="${esc(x)}" ${x===value?'selected':''}>${esc(x)}</option>`).join('');
  const opt=(v,label,selected)=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(label)}</option>`;

  // Clothing categories select independent pools; reference images remain a manual archive.
  const PHOTO_MIX_RATIOS=['9:16','2:3','3:4','4:5','1:1','3:2','16:9','auto'];
  const PHOTO_MIX_FIELDS={forms:'款式与形制',colors:'服装颜色',materials:'面料',details:'服装细节',poses:'姿势与表情',scenes:'场景',lighting:'光影与摄影',hair:'发型与发色',accessories:'发饰与配饰'};
  function emptyPhotoMix(){return {schemaVersion:1,active:true,distribution:'balanced',shuffle:true,common:'',ratio:'9:16',categories:[]};}
  function photoMixText(value,max,label,required=false){
    if(typeof value!=='string'||value.length>max||(required&&!value.trim()))throw new Error(label+'为空、格式错误或超过'+max+'字。');
    return value.trim();
  }
  function normalizePhotoMix(value){
    if(!value||typeof value!=='object'||Array.isArray(value)||value.schemaVersion!==1)throw new Error('服装随机库版本不支持。');
    if(typeof value.active!=='boolean'||typeof value.shuffle!=='boolean'||!['balanced','counts'].includes(value.distribution)||!PHOTO_MIX_RATIOS.includes(value.ratio))throw new Error('服装随机库设置无效。');
    if(!Array.isArray(value.categories)||value.categories.length>50)throw new Error('服装类别最多50个。');
    const ids=new Set(),names=new Set();let textSize=0;
    const categories=value.categories.map(raw=>{
      if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.id!=='string'||!/^mix-[a-z0-9-]{1,90}$/.test(raw.id)||ids.has(raw.id))throw new Error('服装类别编号无效或重复。');
      ids.add(raw.id);const name=photoMixText(raw.name,60,'服装类别名称',true);
      if(names.has(name))throw new Error('服装类别名称重复：'+name);names.add(name);
      if(typeof raw.enabled!=='boolean'||!Number.isInteger(raw.count)||raw.count<1||raw.count>MAX_JOBS)throw new Error('服装类别勾选或数量无效。');
      const next={id:raw.id,name,enabled:raw.enabled,count:raw.count,fixed:photoMixText(raw.fixed,8000,'类别固定描述')};
      textSize+=next.name.length+next.fixed.length;
      for(const [field,label] of Object.entries(PHOTO_MIX_FIELDS)){
        if(!Array.isArray(raw[field])||raw[field].length>200)throw new Error(label+'应为词条数组，每类最多200项。');
        next[field]=[...new Set(raw[field].map(item=>photoMixText(item,1000,label,true)))];
        textSize+=next[field].reduce((sum,item)=>sum+item.length,0);
      }
      if(!Array.isArray(raw.referenceIds)||raw.referenceIds.length>8||raw.referenceIds.some(id=>typeof id!=='string'||!/^ref-[a-z0-9-]{1,90}$/.test(id)))throw new Error('每类最多关联8张已保存的参考图片。');
      next.referenceIds=[...new Set(raw.referenceIds)];return next;
    });
    if(textSize>1000000)throw new Error('服装随机库文字总量超过100万字。');
    return {schemaVersion:1,active:value.active,distribution:value.distribution,shuffle:value.shuffle,common:photoMixText(value.common,12000,'通用提示词'),ratio:value.ratio,categories};
  }


  // Structured reference settings, general pools and explicit overrides share one composer.
  // Whole-reference jobs retain one reference prompt; mixed jobs read selected structured fields only.
  // Image bytes never enter a generation job.
  const STUDIO_FIELDS={
    person:{label:'人物设定',group:'人物'},body:{label:'体型与身材',group:'人物'},face:{label:'五官与妆容',group:'人物'},skin:{label:'肤色',group:'人物'},
    hairStyle:{label:'发型',group:'人物'},hairColor:{label:'发色',group:'人物'},eyeColor:{label:'瞳色',group:'人物'},hairAccessory:{label:'发饰与配饰',group:'人物'},expression:{label:'表情',group:'人物'},pose:{label:'姿势',group:'人物'},
    clothingType:{label:'服装类别',group:'服装'},clothingStyle:{label:'款式与形制',group:'服装'},clothingColor:{label:'服装配色',group:'服装'},clothingMaterial:{label:'面料',group:'服装'},clothingDetails:{label:'服装细节',group:'服装'},
    scene:{label:'场景',group:'场景'},lighting:{label:'光线',group:'光影'},photoStyle:{label:'摄影风格',group:'光影'},ratio:{label:'画幅比例',group:'画幅与构图'},composition:{label:'构图与镜头',group:'画幅与构图'}
  };
  const STUDIO_MAX_OPTIONS=200,STUDIO_MAX_TEXT=12000,STUDIO_MAX_TOTAL_TEXT=2*1024*1024;
  const STUDIO_CLOTHING_DEPENDENCIES=['clothingStyle','clothingColor','clothingMaterial','clothingDetails'];
  const STUDIO_COMBINATION_GROUPS={
    character:{label:'人物',fields:['person','body','face','skin','hairStyle','hairColor','eyeColor','hairAccessory','expression']},
    clothing:{label:'服装',fields:['clothingType','clothingStyle','clothingColor','clothingMaterial','clothingDetails']},
    pose:{label:'姿势',fields:['pose']},scene:{label:'背景',fields:['scene']},
    photography:{label:'光影与摄影',fields:['lighting','photoStyle']},framing:{label:'画幅与构图',fields:['ratio','composition']}
  };
  const STUDIO_FIELD_COMBINATION_GROUP=Object.fromEntries(Object.entries(STUDIO_COMBINATION_GROUPS).flatMap(([group,definition])=>definition.fields.map(key=>[key,group])));
  const studioObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const studioCopy=value=>JSON.parse(JSON.stringify(value));
  const studioEmptyFields=()=>Object.fromEntries(Object.keys(STUDIO_FIELDS).map(key=>[key,[]]));
  function emptyStudio(){
    return {schemaVersion:1,active:true,mode:'mixed',common:'',distribution:'balanced',shuffle:true,poolCount:2,poolWeight:1,referenceProfiles:[],
      manual:Object.fromEntries(Object.keys(STUDIO_FIELDS).map(key=>[key,{mode:'inherit',value:'',values:[]}])),pools:studioEmptyFields(),
      combinations:[],combinationSelections:Object.fromEntries(Object.keys(STUDIO_COMBINATION_GROUPS).map(group=>[group,'']))};
  }
  function studioText(value,max,label,required=false){
    if(typeof value!=='string'||value.length>max||(required&&!value.trim()))throw new Error(label+'为空、格式错误或超过'+max+'字。');
    return value.trim();
  }
  function studioOptions(value,label){
    if(!Array.isArray(value)||value.length>STUDIO_MAX_OPTIONS)throw new Error(label+'应为数组，最多'+STUDIO_MAX_OPTIONS+'条。');
    return [...new Set(value.map(item=>studioText(item,STUDIO_MAX_TEXT,label,true)))];
  }
  function studioMapKeys(value,label){
    if(!studioObject(value))throw new Error(label+'格式无效。');
    for(const key of Object.keys(value))if(!Object.hasOwn(STUDIO_FIELDS,key))throw new Error(label+'包含未知属性：'+key);
  }
  function combinationHasGroup(combination,group){
    if(!studioObject(combination)||!Object.hasOwn(STUDIO_COMBINATION_GROUPS,group)||(!['mixed',group].includes(combination.group)))return false;
    return STUDIO_COMBINATION_GROUPS[group].fields.some(key=>Array.isArray(combination.fields?.[key])&&combination.fields[key].some(value=>typeof value==='string'&&value.trim()));
  }
  function normalizeStudioCombination(raw){
    if(!studioObject(raw)||typeof raw.id!=='string'||!/^combo-[a-z0-9-]{1,90}$/.test(raw.id))throw new Error('组合编号无效。');
    if(raw.group!=='mixed'&&!Object.hasOwn(STUDIO_COMBINATION_GROUPS,raw.group))throw new Error('组合分类无效。');
    const group=raw.group==='mixed'?{label:'组合',fields:Object.keys(STUDIO_FIELDS)}:STUDIO_COMBINATION_GROUPS[raw.group],fields=raw.fields??{};studioMapKeys(fields,'组合属性');
    for(const key of Object.keys(fields))if(!group.fields.includes(key)&&studioOptions(fields[key],STUDIO_FIELDS[key].label).length)throw new Error('「'+group.label+'」组合不能包含「'+STUDIO_FIELDS[key].label+'」属性。');
    const result={id:raw.id,name:studioText(raw.name,120,'组合名称',true),group:raw.group,fields:{},sourceReferenceId:raw.sourceReferenceId??'',updatedAt:raw.updatedAt??''};
    if(typeof result.sourceReferenceId!=='string'||(result.sourceReferenceId&&!/^ref-[a-z0-9-]{1,90}$/.test(result.sourceReferenceId)))throw new Error('组合来源图片编号无效。');
    if(typeof result.updatedAt!=='string'||result.updatedAt.length>100)throw new Error('组合时间无效。');
    let size=result.name.length;
    for(const key of group.fields){result.fields[key]=studioOptions(fields[key]??[],STUDIO_FIELDS[key].label+'组合候选');size+=result.fields[key].reduce((sum,value)=>sum+value.length,0);}
    if(size>STUDIO_MAX_TOTAL_TEXT)throw new Error('单个组合文字超过2MB，请精简组合。');
    if(!Object.values(result.fields).some(values=>values.length))throw new Error('请为组合填写至少一项内容。');
    return result;
  }
  function upsertStudioCombination(raw,combination){
    const config=normalizeStudio(raw),next=normalizeStudioCombination(combination),index=config.combinations.findIndex(item=>item.id===next.id);
    if(index>=0){for(const group of Object.keys(STUDIO_COMBINATION_GROUPS))if(config.combinationSelections[group]===next.id&&!combinationHasGroup(next,group))config.combinationSelections[group]='';config.combinations[index]=next;}
    else config.combinations.push(next);
    return normalizeStudio(config);
  }
  function removeStudioCombination(raw,id){
    const config=normalizeStudio(raw);config.combinations=config.combinations.filter(item=>item.id!==id);
    for(const group of Object.keys(STUDIO_COMBINATION_GROUPS))if(config.combinationSelections[group]===id)config.combinationSelections[group]='';
    return normalizeStudio(config);
  }
  function applyStudioCombination(raw,group,id){
    const config=normalizeStudio(raw);if(!Object.hasOwn(STUDIO_COMBINATION_GROUPS,group))throw new Error('组合分类无效。');
    if(typeof id!=='string')throw new Error('所选组合无效。');config.combinationSelections[group]=id;return normalizeStudio(config);
  }
  const STUDIO_COMBINATION_ALIASES=(()=>{
    const aliases=Object.create(null);
    const add=(key,values)=>{for(const value of values)aliases[value.toLowerCase()]=key;};
    add('name',['Name','名称','名字','组合名','组合名称']);
    for(const [key,field] of Object.entries(STUDIO_FIELDS))add(key,[key,field.label]);
    add('person',['人物','人物信息','角色','角色设定']);add('body',['体型','身材']);add('face',['五官','脸部','面部','妆容']);
    add('skin',['skinColor','肤色与肤质']);add('hairStyle',['hair','发型结构']);add('hairColor',['头发颜色']);add('eyeColor',['eyes','眼睛颜色']);
    add('hairAccessory',['accessory','accessories','发饰','饰品','配饰']);add('expression',['神态','神情']);add('pose',['姿态','动作']);
    add('clothingType',['clothing','outfit','服装','衣服','服装类型']);add('clothingStyle',['服装款式','款式','形制']);add('clothingColor',['服装颜色','衣服颜色','配色']);
    add('clothingMaterial',['服装面料','面料材质']);add('clothingDetails',['衣服细节']);add('scene',['background','背景']);
    add('lighting',['light','光影']);add('photoStyle',['photography','photographyStyle','摄影','摄影细节']);add('ratio',['resolution','aspectRatio','分辨率','比例','画幅']);add('composition',['framing','构图','镜头']);
    return Object.freeze(aliases);
  })();
  function studioDecodeCombinationValue(text,split=false){
    const result=[];let value='';
    for(let index=0;index<text.length;index++){
      const char=text[index];
      if(char==='\\'&&index+1<text.length){
        const next=text[index+1];
        if(next==='\\'||next==='|'||next==='｜'){value+=next;index++;continue;}
        if(next==='n'||next==='r'){value+=next==='n'?'\n':'\r';index++;continue;}
        value+=char;continue;
      }
      if(split&&(char==='|'||char==='｜')){result.push(value);value='';}else value+=char;
    }
    result.push(value);return result;
  }
  function parseStudioCombinationText(text,{allowEmpty=false}={}){
    if(typeof text!=='string'||text.length>STUDIO_MAX_TOTAL_TEXT)throw new Error('组合文字格式无效或超过2MB。');
    const fields=studioEmptyFields(),seen=new Set();let name='';
    const lines=text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/);
    for(let index=0;index<lines.length;index++){
      const line=lines[index];if(!line.trim())continue;
      const match=/^\s*([^=＝:：]+?)\s*[=＝:：](.*)$/.exec(line);
      if(!match)throw new Error('第'+(index+1)+'行格式错误，请写成 属性=内容。');
      const label=match[1].trim(),key=STUDIO_COMBINATION_ALIASES[label.toLowerCase()];
      if(!key)throw new Error('第'+(index+1)+'行包含未知属性「'+label+'」。');
      if(seen.has(key))throw new Error('第'+(index+1)+'行重复填写「'+(key==='name'?'名称':STUDIO_FIELDS[key].label)+'」，请合并到同一行，用 | 分隔候选。');
      seen.add(key);
      try{
        if(key==='name')name=studioText(studioDecodeCombinationValue(match[2])[0],120,'组合名称');
        else fields[key]=match[2].trim()?studioOptions(studioDecodeCombinationValue(match[2],true),STUDIO_FIELDS[key].label):[];
      }catch(error){throw new Error('第'+(index+1)+'行：'+(error.message||String(error)));}
    }
    if((!seen.has('name')||!name)&&(!allowEmpty||Object.values(fields).some(values=>values.length)))throw new Error('请填写 名称=组合名称。');
    return {name,fields};
  }
  function parseReferenceCombinationText(text){return parseStudioCombinationText(text,{allowEmpty:true});}
  function formatStudioCombinationText(combination,{includeEmpty=true,canonical=false}={}){
    if(!studioObject(combination))throw new Error('组合格式无效。');
    const name=studioText(combination.name??'',120,'组合名称'),fields=combination.fields??{};studioMapKeys(fields,'组合属性');
    const encode=value=>value.replace(/\\/g,'\\\\').replace(/\r/g,'\\r').replace(/\n/g,'\\n').replace(/\|/g,'\\|').replace(/｜/g,'\\｜');
    const lines=[(canonical?'Name':'名称')+'='+encode(name)];
    for(const key of Object.keys(STUDIO_FIELDS)){
      const values=studioOptions(fields[key]??[],STUDIO_FIELDS[key].label);
      if(includeEmpty||values.length)lines.push((canonical?key:STUDIO_FIELDS[key].label)+'='+values.map(encode).join(' | '));
    }
    const text=lines.join('\n');if(text.length>STUDIO_MAX_TOTAL_TEXT)throw new Error('组合文字超过2MB。');return text;
  }
  function normalizeStudio(raw){
    if(!studioObject(raw)||raw.schemaVersion!==1)throw new Error('参考与手动设定版本不支持。');
    if(typeof raw.active!=='boolean'||!['references','manual','mixed'].includes(raw.mode)||!['balanced','weighted','counts'].includes(raw.distribution)||typeof raw.shuffle!=='boolean')throw new Error('参考与手动设定的模式或分配方式无效。');
    if(!Array.isArray(raw.referenceProfiles))throw new Error('参考设定列表无效。');
    const out=emptyStudio();out.active=true;out.mode=raw.mode;out.distribution=raw.distribution;out.shuffle=raw.shuffle;out.common=studioText(raw.common,STUDIO_MAX_TEXT,'通用要求');
    out.poolCount=raw.poolCount??2;out.poolWeight=raw.poolWeight??1;
    if(!Number.isInteger(out.poolCount)||out.poolCount<1||out.poolCount>MAX_JOBS||!Number.isInteger(out.poolWeight)||out.poolWeight<1||out.poolWeight>100)throw new Error('混合池的数量或权重无效。');
    let textSize=out.common.length;const seen=new Set();
    out.referenceProfiles=raw.referenceProfiles.map(profile=>{
      if(!studioObject(profile)||typeof profile.referenceId!=='string'||!/^ref-[a-z0-9-]{1,90}$/.test(profile.referenceId)||seen.has(profile.referenceId))throw new Error('参考图片编号无效或重复。');
      seen.add(profile.referenceId);
      if(typeof profile.enabled!=='boolean'||!Number.isInteger(profile.weight)||profile.weight<1||profile.weight>100||!Number.isInteger(profile.count)||profile.count<1||profile.count>MAX_JOBS)throw new Error('参考图勾选、权重或数量无效。');
      const fields=profile.fields??{};studioMapKeys(fields,'参考图片属性');
      const excludedFields=profile.excludedFields??[];if(!Array.isArray(excludedFields)||excludedFields.some(key=>typeof key!=='string'||!Object.hasOwn(STUDIO_FIELDS,key)))throw new Error('参考图选用字段无效。');
      const wholeEnabled=profile.wholeEnabled??true,poolEnabled=profile.poolEnabled??false,poolFields=profile.poolFields??Object.keys(STUDIO_FIELDS).filter(key=>!excludedFields.includes(key));
      if(typeof wholeEnabled!=='boolean'||typeof poolEnabled!=='boolean'||!Array.isArray(poolFields)||poolFields.some(key=>typeof key!=='string'||!Object.hasOwn(STUDIO_FIELDS,key)))throw new Error('参考图的整套随机、混合池或选用字段无效。');
      const next={referenceId:profile.referenceId,enabled:profile.enabled,weight:profile.weight,count:profile.count,wholeEnabled,poolEnabled,poolFields:[...new Set(poolFields)],fields:studioEmptyFields(),excludedFields:[...new Set(excludedFields)]};
      let profileText=0;for(const key of Object.keys(STUDIO_FIELDS)){next.fields[key]=studioOptions(fields[key]??[],STUDIO_FIELDS[key].label);profileText+=next.fields[key].reduce((sum,value)=>sum+value.length,0);}if(profileText>2*1024*1024)throw new Error('单张参考图设定超过2MB。');
      return next;
    });
    const manual=raw.manual??{},pools=raw.pools??{};studioMapKeys(manual,'手动设定');studioMapKeys(pools,'通用词库');
    for(const [key,field] of Object.entries(STUDIO_FIELDS)){
      const item=manual[key]??{mode:'inherit',value:'',values:[]};
      if(!studioObject(item)||!['inherit','fixed','random','omit'].includes(item.mode))throw new Error('「'+field.label+'」的手动模式无效。');
      out.manual[key]={mode:item.mode,value:studioText(item.value??'',STUDIO_MAX_TEXT,field.label+'固定值'),values:studioOptions(item.values??[],field.label+'手动候选')};
      textSize+=out.manual[key].value.length+out.manual[key].values.reduce((sum,value)=>sum+value.length,0);
      const rows=pools[key]??[];if(!Array.isArray(rows)||rows.length>STUDIO_MAX_OPTIONS)throw new Error('「'+field.label+'」通用词库最多'+STUDIO_MAX_OPTIONS+'条。');
      const merged=new Map();
      for(const row of rows){
        if(!studioObject(row)||typeof row.enabled!=='boolean')throw new Error('「'+field.label+'」通用词条格式无效。');
        const value=studioText(row.value,STUDIO_MAX_TEXT,field.label+'通用词条',true),prior=merged.get(value);merged.set(value,{value,enabled:row.enabled||prior?.enabled===true});
      }
      out.pools[key]=[...merged.values()];textSize+=out.pools[key].reduce((sum,row)=>sum+row.value.length,0);
    }
    const combinations=raw.combinations??[];
    if(!Array.isArray(combinations))throw new Error('组合库格式无效。');
    const combinationIds=new Set();out.combinations=combinations.map(item=>{const combination=normalizeStudioCombination(item);if(combinationIds.has(combination.id))throw new Error('组合编号重复。');combinationIds.add(combination.id);return combination;});
    const selections=raw.combinationSelections??{};
    if(!studioObject(selections))throw new Error('组合选择格式无效。');
    for(const group of Object.keys(selections))if(!Object.hasOwn(STUDIO_COMBINATION_GROUPS,group))throw new Error('组合选择包含未知分类：'+group);
    for(const group of Object.keys(STUDIO_COMBINATION_GROUPS)){
      const id=selections[group]??'';if(typeof id!=='string'||(id&&!out.combinations.some(item=>item.id===id&&combinationHasGroup(item,group))))throw new Error('「'+STUDIO_COMBINATION_GROUPS[group].label+'」的所选组合不存在或不含这部分内容。');
      out.combinationSelections[group]=id;
    }
    if(textSize>STUDIO_MAX_TOTAL_TEXT)throw new Error('通用关键词与手动设定文字总量超过2MB，请精简这些词条。');
    return out;
  }
  function studioReferenceRecords(references){
    if(!Array.isArray(references))throw new Error('参考图片列表无效。');
    const seen=new Set();return references.map(record=>{
      if(!studioObject(record)||typeof record.id!=='string'||!/^ref-[a-z0-9-]{1,90}$/.test(record.id)||seen.has(record.id))throw new Error('参考图片编号无效或重复。');
      seen.add(record.id);return {id:record.id,title:typeof record.title==='string'?record.title.slice(0,120):'参考图片',updatedAt:typeof record.updatedAt==='string'?record.updatedAt:'',prompt:typeof record.prompt==='string'?record.prompt:''};
    });
  }
  function ensureStudioProfiles(raw,references,{prune=false}={}){
    const config=normalizeStudio(raw),records=studioReferenceRecords(references),ids=new Set(records.map(record=>record.id));
    if(prune)config.referenceProfiles=config.referenceProfiles.filter(profile=>ids.has(profile.referenceId));
    const existing=new Set(config.referenceProfiles.map(profile=>profile.referenceId));
    for(const record of records)if(!existing.has(record.id))config.referenceProfiles.push({referenceId:record.id,enabled:false,weight:1,count:2,fields:studioEmptyFields()});
    const disk=new Map(references.filter(record=>record.source==='folder'||Object.hasOwn(record,'fields')).map(record=>[record.id,record]));
    for(const profile of config.referenceProfiles)if(disk.has(profile.referenceId))profile.fields=clone(disk.get(profile.referenceId).fields||{});
    return normalizeStudio(config);
  }
  function studioShuffle(values,random=Math.random){
    const out=values.slice();for(let index=out.length-1;index>0;index--){const draw=random();if(!Number.isFinite(draw)||draw<0||draw>=1)throw new Error('随机数状态无效。');const target=Math.floor(draw*(index+1));[out[index],out[target]]=[out[target],out[index]];}return out;
  }
  function studioPoolFieldValues(profile,key){
    return profile?.poolFields?.includes(key)?profile.fields?.[key]||[]:[];
  }
  function studioPoolProfiles(config){
    return config.referenceProfiles.filter(profile=>profile.enabled&&profile.poolEnabled&&Object.keys(STUDIO_FIELDS).some(key=>studioPoolFieldValues(profile,key).length));
  }
  function studioAllocation(config,total,records,random=Math.random){
    if(!Number.isInteger(total)||total<1||total>MAX_JOBS)throw new Error('生成数量应为1～100的整数。');
    if(config.mode==='manual')return [{profile:null,count:total,kind:'manual'}];
    const selected=config.referenceProfiles.filter(profile=>profile.enabled),recordMap=new Map(records.map(record=>[record.id,record]));
    if(!selected.length)throw new Error('请先勾选参考图片，或切换到「手动设定」。');
    for(const profile of selected)if(!recordMap.has(profile.referenceId))throw new Error('已勾选的参考图片已不存在，请取消选择或重新添加：'+profile.referenceId);
    const slots=[];
    for(const profile of selected.filter(profile=>profile.wholeEnabled)){
      const record=recordMap.get(profile.referenceId);
      if(!record.prompt?.trim()&&!Object.values(profile.fields).some(values=>values.length))throw new Error('整套参考图「'+record.title+'」尚无提示词或组合，请填写后再生成，或取消它的整套随机。');
      slots.push({profile,kind:'whole',key:profile.referenceId,weight:profile.weight,count:profile.count});
    }
    if(studioPoolProfiles(config).length)slots.push({profile:null,kind:'pool',key:'mixed-pool',weight:config.poolWeight,count:config.poolCount});
    if(!slots.length)throw new Error('没有可用的随机来源。请启用参考图的「整套随机」，或启用「加入混合池」并选择至少一个已填写的字段。');
    if(config.distribution==='counts'){
      const sum=slots.reduce((value,slot)=>value+slot.count,0);if(sum!==total)throw new Error('整套参考图与混合池数量合计为'+sum+'张，请与总数量'+total+'张保持一致。');
      return slots.map(({profile,kind,count})=>({profile,kind,count}));
    }
    if(config.distribution==='balanced'){
      const base=Math.floor(total/slots.length),extra=total%slots.length,order=config.shuffle?studioShuffle(slots,random):slots;
      const extraIds=new Set(order.slice(0,extra).map(slot=>slot.key));return slots.map(({profile,kind,key})=>({profile,kind,count:base+(extraIds.has(key)?1:0)}));
    }
    const weight=slots.reduce((sum,slot)=>sum+slot.weight,0),allocation=slots.map((slot,index)=>({...slot,index,exact:total*slot.weight/weight}));
    for(const row of allocation){row.count=Math.floor(row.exact);row.remainder=row.exact-row.count;}
    const tieOrder=config.shuffle?studioShuffle(allocation,random):allocation.slice();tieOrder.forEach((row,index)=>row.tie=index);
    const ranked=allocation.slice().sort((left,right)=>right.remainder-left.remainder||left.tie-right.tie);
    const extra=total-allocation.reduce((sum,row)=>sum+row.count,0);for(let index=0;index<extra;index++)ranked[index].count++;
    return allocation.map(({profile,kind,count})=>({profile,kind,count}));
  }

  // Typed outfit fields stay with the reference that supplied the outfit category.
  // A reference that contributes only a colour/material is an independent field pool.
  function studioMixedPoolEntries(config){
    const entries=Object.fromEntries(Object.keys(STUDIO_FIELDS).map(key=>[key,[]]));
    for(const profile of studioPoolProfiles(config))for(const key of Object.keys(STUDIO_FIELDS)){
      const typed=studioPoolFieldValues(profile,'clothingType').length>0;
      for(const value of studioPoolFieldValues(profile,key))entries[key].push({value,referenceId:profile.referenceId,typed,source:'pooled-reference'});
    }
    for(const key of Object.keys(STUDIO_FIELDS))for(const row of config.pools[key])if(row.enabled)entries[key].push({value:row.value,referenceId:'',typed:false,source:'keyword'});
    return entries;
  }

  // Recognize common colour wording only. This is a bounded text cleanup, not a vision/NLP service.
  const STUDIO_HAIR_COLOR_NAMES=['玫瑰金','巧克力棕','蜂蜜棕','亚麻棕','栗棕','银白','银灰','白金','金黄','酒红','粉红','深棕','浅棕','暖棕','深栗','浅栗','灰棕','蓝黑','乌黑','浅金','暖金','黑','棕','栗','金','红','蓝','绿','紫','粉','白','银','灰'];
  const STUDIO_HAIR_COLOR_EN={blonde:'金色',blond:'金色',golden:'金色',black:'黑色',brown:'棕色',auburn:'红棕色',red:'红色',blue:'蓝色',pink:'粉色',silver:'银色',white:'白色',purple:'紫色',green:'绿色',grey:'灰色',gray:'灰色'};
  const studioHairColorRx=()=>new RegExp('('+STUDIO_HAIR_COLOR_NAMES.join('|')+')(?:色)?(?:的)?(?=(?:中长|长|短|卷|直|齐肩|波浪|大波浪|头|双马尾|马尾|盘)?发|长直|短直|长卷|短卷)','g');
  function studioHairParts(value){
    const colors=[],original=String(value||'');let style=original;
    style=style.replace(studioHairColorRx(),(_match,color)=>{const normalized=(color==='乌黑'?'黑':color)+'色';if(!colors.includes(normalized))colors.push(normalized);return '';});
    style=style.replace(/\b(blonde|blond|golden|black|brown|auburn|red|blue|pink|silver|white|purple|green|grey|gray)\b/gi,(match)=>{const color=STUDIO_HAIR_COLOR_EN[match.toLowerCase()];if(!colors.includes(color))colors.push(color);return '';});
    style=style.replace(/\s{2,}/g,' ').trim();if(/^发(?!色)/.test(style))style='头'+style;
    if(/^[色的\s]*$/.test(style))style='';return {style,colors};
  }
  const STUDIO_CONFLICT_PATTERNS={
    person:/(?:人物设定|成年女性|成年男性|女性|男性|女模特|男模特|女人|男人|单人|双人|多人|[0-9一二三两]位|\d+\s*岁|\bwom[ae]n\b|\bmen\b|\bman\b|\badult\b)/i,
    body:/(?:身材|体型|胸部|胸腰|腰线|曲线|丰盈|丰腴|丰满|纤细|苗条|肌肉|健壮|\bbody\b|curv|bust|waist)/i,
    face:/(?:五官|妆容|化妆|脸型|面容|眉形|唇色|口红|makeup|facial|\bface\b)/i,
    skin:/(?:肤色|冷白|暖白|白皙|黝黑|古铜色|小麦色|tanned skin|pale skin|dark skin)/i,
    hairStyle:/(?:发型|长发|短发|盘发|马尾|发髻|刘海|卷发|直发|双辫|麻花辫|披发|黑长直|\bbob\b|ponytail|updo|hair\s?style|long hair|short hair|braid)/i,
    hairColor:/(?:发色|(?:金|黑|红|棕|栗|蓝|银|白|紫|粉|绿|灰)(?:色)?(?:的)?(?:中长|长|短|卷|直|头|秀)?发|黑长直|blond[e]?|hair\s?colou?r|(?:golden|black|brown|auburn|red|blue|pink|silver|white|purple|green|grey|gray)\s+(?:(?:long|short|curly|straight|wavy)\s+)?(?:hair|bob|ponytail))/i,
    eyeColor:/(?:瞳色|虹膜|(?:蓝|绿|棕|黑|金|红|紫|灰|琥珀)(?:色)?(?:的)?眼睛|eye\s?colou?r)/i,
    hairAccessory:/(?:发饰|发簪|头饰|额饰|耳饰|耳环|耳坠|项链|手链|项饰|necklace|earring|hairpin)/i,
    expression:/(?:神情|表情|微笑|笑容|目光|眼神|慵懒|冷漠|迷离|严肃|开心|expression|smiling|smile|gaze)/i,
    pose:/(?:站着|站立|站姿|立姿|坐姿|坐着|坐在|坐于|蹲着|蹲姿|蹲下|跪着|跪姿|跪坐|躺着|躺姿|躺在|横躺|平躺|侧躺|斜倚|倚靠|卧姿|走路|走动|行走|跑步|standing|seated|sitting|lying|kneeling|walking|crouching)/i,
    clothingType:/(?:汉服|旗袍|礼服|护士(?:服|装|裙)|泳装|泳衣|比基尼|家居裙|家居服|和服|巫女服|服装类别|连衣裙|长裙|短裙|制服|西装|婚纱|套装|dress|gown|swimsuit|bikini|uniform|outfit)/i,
    clothingStyle:/(?:领口|剪裁|款式|裙型|版型|袖型|收腰|立领|抹胸|开襟|开衩|吊带|低胸|露肩|齐胸|交领|形制|neckline|sleeve)/i,
    clothingColor:/(?:配色|衣服颜色|服装颜色|(?:红|蓝|白|黑|紫|绿|粉|金|银|灰|黄|棕|杏|米)(?:色)(?:的)?(?:礼服|裙|汉服|旗袍|衣|服|上装|下装|衫)|(?:衣服|服装|裙子|礼服|长裙|短裙|上装|下装|衬衫|泳装).{0,8}(?:为|是|呈).{0,8}色)/i,
    clothingMaterial:/(?:面料|材质|丝绸|丝绒|绸缎|绉缎|缎面|织锦|棉纱|薄纱|雪纺|棉麻|真丝|府绸|斜纹|锦缎|fabric|material|silk|velvet|satin)/i,
    clothingDetails:/(?:刺绣|纹样|镶边|包边|花边|缝线|纽扣|扣子|拉链|亮片|embroidery|trim)/i,
    scene:/(?:背景|场景|室内|室外|海边|海岸|沙滩|花园|庭院|展厅|大厅|宴会|酒店|窗边|窗旁|房间|卧室|居家|街道|森林|公园|走廊|休息区|窗帘|window|indoor|outdoor|beach|garden|background|scene)/i,
    lighting:/(?:光线|光影|光照|光源|光晕|侧光|逆光|顺光|柔光|窗光|日光|阳光|闪光|曝光|补光|高光|阴影|反射光|lighting|backlit|flash)/i,
    photoStyle:/(?:摄影|胶片|电影|抓拍|写真|相机直出|手机拍摄|photograph|cinematic|\bfilm\b|candid)/i,
    ratio:/(?:画幅|比例|横幅|竖幅|横图|竖图|\d+\s*[:：]\s*\d+|aspect ratio)/i,
    composition:/(?:构图|景别|镜头|全身|半身|特写|俯拍|仰拍|平视|焦段|景深|\d+\s*mm|composition|framing|close.up|full.body|half.body|camera)/i
  };
  function studioRemoveClauses(text,keys){
    if(!text||!keys.length)return {text:text||'',removed:[]};const removed=[],kept=[];
    for(const part of String(text).split(/[，,；;。\n、]+/)){const value=part.trim();if(!value)continue;const hits=keys.filter(key=>STUDIO_CONFLICT_PATTERNS[key]?.test(value));if(hits.length)removed.push({text:value,keys:hits});else kept.push(value);}
    return {text:kept.join('，'),removed};
  }
  function studioStripClothingColor(text){
    return String(text).replace(/(?:象牙白|珍珠白|奶油白|米白|纯白|柔白|冷白|雾蓝|湖蓝|宝蓝|午夜蓝|灰蓝|深蓝|浅蓝|孔雀蓝|浅粉|蜜桃粉|藕粉|胭脂粉|珊瑚红|朱红|酒红|暗红|墨绿|祖母绿|鼠尾草绿|薄荷绿|薰衣草紫|烟灰紫|烟紫|灰紫|浅紫|香槟金|浅金|暗金|铜金|杏金|浅银|银灰|米黄|奶油黄|浅棕|深棕|红|蓝|白|黑|紫|绿|粉|金|银|灰|黄|棕|杏|米)色(?:的)?/g,'').replace(/\b(?:red|blue|white|black|purple|green|pink|golden|silver|grey|gray|yellow|brown|beige|ivory|peach|coral|navy)\b/gi,'').replace(/\s{2,}/g,' ').trim();
  }
  function studioDependencyRules(manualValues,baseFields){
    const rules=new Map(),type=manualValues.clothingType;
    if(type&&(!baseFields.clothingType||type.mode==='omit'||type.value.trim()!==baseFields.clothingType.trim())){
      for(const field of STUDIO_CLOTHING_DEPENDENCIES)rules.set(field,'服装类别已手动更换，移除来源及通用池的原服装属性');
    }
    if(manualValues.scene)rules.set('lighting','场景已手动调整，光线留待模型匹配；可另外手动固定光线');
    return rules;
  }
  function generateStudioQueue(raw,total,references=[],random=Math.random){
    const config=normalizeStudio(raw),records=config.mode==='manual'?[]:studioReferenceRecords(references),recordMap=new Map(records.map(record=>[record.id,record]));
    const allocation=studioAllocation(config,total,records,random),manualEnabled=config.mode!=='references',bags=new Map(),seen=new Set(),mixedEntries=studioMixedPoolEntries(config);
    const combinationMap=new Map(config.combinations.map(item=>[item.id,item]));
    const selectedCombinations=manualEnabled?Object.fromEntries(Object.entries(config.combinationSelections).filter(([,id])=>id).map(([group,id])=>[group,combinationMap.get(id)])):{};
    const combinationFields=new Set(Object.keys(selectedCombinations).flatMap(group=>STUDIO_COMBINATION_GROUPS[group].fields));
    const draw=(key,values)=>{
      if(!values.length)return '';let state=bags.get(key);
      if(!state||!state.items.length){const items=studioShuffle(values,random);if(state&&items.length>1&&items.at(-1)===state.last)[items[0],items[items.length-1]]=[items.at(-1),items[0]];state={items,last:state?.last||''};bags.set(key,state);}
      state.last=state.items.pop();return state.last;
    };
    if(manualEnabled)for(const [key,rule] of Object.entries(config.manual)){
      if(rule.mode==='fixed'&&!rule.value)throw new Error('请填写手动固定的「'+STUDIO_FIELDS[key].label+'」，或移除这项固定。');
      if(rule.mode==='random'&&!rule.values.length)throw new Error('请为手动随机的「'+STUDIO_FIELDS[key].label+'」至少填写一个候选。');
    }
    let schedule=allocation.flatMap(({profile,count,kind})=>Array.from({length:count},()=>({profile,kind})));if(config.shuffle)schedule=studioShuffle(schedule,random);
    return schedule.map(({profile,kind},index)=>{
      const baseFields={},baseSources={},baseReferenceIds={},manualValues={},resolved={},sources={},suppressed=[];
      const selectedType=kind==='pool'?draw('mixed:clothingType',mixedEntries.clothingType):null;
      for(const key of Object.keys(STUDIO_FIELDS)){
        if(kind==='whole'){
          const values=profile.fields[key]||[];baseFields[key]=draw('ref:'+profile.referenceId+':'+key,values);baseSources[key]=values.length?'reference':'omitted';
        }else if(kind==='pool'){
          let entries=mixedEntries[key];
          if(STUDIO_CLOTHING_DEPENDENCIES.includes(key)&&selectedType)entries=entries.filter(entry=>!entry.typed||entry.referenceId===selectedType.referenceId);
          const entry=key==='clothingType'?selectedType:draw('mixed:'+key+':'+(STUDIO_CLOTHING_DEPENDENCIES.includes(key)?selectedType?.referenceId||'standalone':''),entries);
          baseFields[key]=entry?.value||'';baseSources[key]=entry?.source||'omitted';baseReferenceIds[key]=entry?.referenceId||'';
        }else{
          const values=config.pools[key].filter(row=>row.enabled).map(row=>row.value);baseFields[key]=draw('keyword:'+key,values);baseSources[key]=values.length?'keyword':'omitted';
        }
        const rule=config.manual[key];if(manualEnabled&&rule.mode!=='inherit')manualValues[key]={mode:rule.mode,value:rule.mode==='fixed'?rule.value:rule.mode==='random'?draw('manual:'+key,rule.values):''};
      }
      // A selected reusable combination owns its whole group, including empty members.
      // This prevents a new outfit or character from inheriting the old group's details.
      for(const [group,combination] of Object.entries(selectedCombinations))for(const key of STUDIO_COMBINATION_GROUPS[group].fields){
        const values=combination.fields[key];baseFields[key]=draw('combination:'+combination.id+':'+key,values);baseSources[key]=values.length?'combination':'combination-omit';baseReferenceIds[key]='';
      }
      if(selectedCombinations.character&&baseFields.hairStyle&&!baseFields.hairColor){
        const parts=studioHairParts(baseFields.hairStyle);if(parts.colors.length===1){baseFields.hairColor=parts.colors[0];baseSources.hairColor='combination-derived';}
      }
      // Hair colour is a separate atom even when a familiar manual phrase encodes it.
      if(manualValues.hairStyle&&manualValues.hairStyle.mode!=='omit'&&!manualValues.hairColor){
        const parts=studioHairParts(manualValues.hairStyle.value);if(parts.colors.length===1)manualValues.hairColor={mode:'derived',value:parts.colors[0]};
      }
      const dependencies=studioDependencyRules(manualValues,baseFields),explicitKeys=Object.keys(manualValues);
      if(selectedCombinations.scene&&!selectedCombinations.photography&&!manualValues.lighting)dependencies.set('lighting','背景组合已替换，移除原参考图或词库的光线；可另外选择光影组合或手动固定光线');
      const overrideKeys=[...new Set([...explicitKeys,...combinationFields])];
      const common=studioRemoveClauses(config.common,overrideKeys);
      const archivedPrompt=kind==='whole'?(recordMap.get(profile.referenceId)?.prompt||''):'';
      const variantKeys=kind==='whole'?Object.keys(STUDIO_FIELDS).filter(key=>(profile.fields[key]||[]).length>1):[];
      const promptOverrideKeys=[...new Set([...overrideKeys,...dependencies.keys(),...variantKeys])];
      const archived=studioRemoveClauses(archivedPrompt,promptOverrideKeys);
      for(const removal of archived.removed)suppressed.push({field:'referencePrompt',reason:'本次字段设置替换了原始提示词中的'+removal.keys.map(key=>STUDIO_FIELDS[key].label).join('、')+'描述'});
      for(const removal of common.removed)suppressed.push({field:'common',reason:'手动设定或所选组合的'+removal.keys.map(key=>STUDIO_FIELDS[key].label).join('、')+'覆盖了通用要求中的对应描述'});
      for(const key of Object.keys(STUDIO_FIELDS)){
        const manual=manualValues[key];
        if(manual){resolved[key]=manual.value;sources[key]='manual-'+manual.mode;}
        else if(dependencies.has(key)){resolved[key]='';sources[key]='suppressed';suppressed.push({field:key,reason:dependencies.get(key)});}
        else if(manualValues.clothingType&&STUDIO_CLOTHING_DEPENDENCIES.includes(key)&&['keyword','pooled-reference'].includes(baseSources[key])){resolved[key]='';sources[key]='suppressed';suppressed.push({field:key,reason:'服装类别已手动指定，通用池未标注所属类别，不混入其衣服细节'});}
        else{resolved[key]=baseFields[key];sources[key]=baseSources[key];}
        if(!resolved[key])continue;
        if(key==='hairStyle'&&(manualValues.hairColor||selectedCombinations.character&&baseFields.hairColor)){
          const before=resolved[key],parts=studioHairParts(before);resolved[key]=parts.style;
          if(parts.colors.length&&before!==resolved[key])suppressed.push({field:key,reason:'发色已单独指定，移除发型描述中的旧发色'});
        }
        if(key.startsWith('clothing')&&key!=='clothingColor'&&manualValues.clothingColor){
          const before=resolved[key];resolved[key]=studioStripClothingColor(before);
          if(before!==resolved[key])suppressed.push({field:key,reason:'服装配色已手动指定，移除衣服描述中的旧颜色'});
        }
        if(manual)continue;
        const fieldGroup=STUDIO_FIELD_COMBINATION_GROUP[key];
        const filters=overrideKeys.filter(field=>field!==key&&(Object.hasOwn(manualValues,field)||STUDIO_FIELD_COMBINATION_GROUP[field]!==fieldGroup)&&!(field==='hairColor'&&key==='hairStyle')&&!(field==='clothingColor'&&key.startsWith('clothing'))&&!(field==='clothingType'&&!selectedCombinations.clothing&&!dependencies.has('clothingStyle')));
        const cleaned=studioRemoveClauses(resolved[key],filters);
        if(cleaned.removed.length){resolved[key]=cleaned.text;suppressed.push({field:key,reason:'移除与手动设定或所选组合的'+[...new Set(cleaned.removed.flatMap(item=>item.keys))].map(field=>STUDIO_FIELDS[field].label).join('、')+'重复的来源描述'});if(!resolved[key])sources[key]='suppressed';}
      }
      if(!archived.text&&!common.text&&!Object.values(resolved).some(Boolean))throw new Error('没有可生成的设定。请填写原始提示词、组合字段或手动元素。');
      const omittedOverrideFields=Object.keys(STUDIO_FIELDS).filter(key=>!resolved[key]&&(manualValues[key]?.mode==='omit'||dependencies.has(key)||combinationFields.has(key)));
      const hasFieldSettings=Object.values(resolved).some(Boolean)||omittedOverrideFields.length>0;
      const lines=[
        '生成一张独立完整的真人照片，画面主体为原创成年人物。',
        archived.text?('整套参考提示词：\n'+archived.text):'',
        archivedPrompt&&hasFieldSettings?'以下本次字段设置覆盖整套参考描述中的同类信息，手动设定具有最高优先级；其他未修改的细节保持原参考。':'',
        archivedPrompt&&omittedOverrideFields.length?('不沿用整套参考中的以下属性描述：'+omittedOverrideFields.map(key=>STUDIO_FIELDS[key].label).join('、')+'；由最终画面自然决定。'):'',
        common.text?('通用要求：'+common.text.replace(/[。；，]+$/,'')+'。'):'',
        ...Object.entries(resolved).filter(([,value])=>value).map(([key,value])=>STUDIO_FIELDS[key].label+'：'+value.replace(/[。；，]+$/,'')+'。'),
        '使用真实摄影的皮肤、发丝和织物质感，人体比例自然，光影符合最终场景与姿势；不生成拼图、文字、签名或水印。'
      ].filter(Boolean);
      const prompt=lines.join('\n');if(prompt.length>64000)throw new Error('单张提示词过长，请减少每个候选的文字。');
      const duplicate=seen.has(prompt);seen.add(prompt);
      const studioPoolReferenceIds=kind==='pool'?[...new Set(Object.keys(STUDIO_FIELDS).filter(key=>resolved[key]&&sources[key]==='pooled-reference').map(key=>baseReferenceIds[key]).filter(Boolean))]:[];
      return {category:'真人写真',theme:'三次元真人',template:kind==='pool'?'混合池':profile?(recordMap.get(profile.referenceId)?.title||'参考图片'):Object.values(selectedCombinations).map(item=>item.name).join(' + ')||'手动设定',templateId:'reference-studio-v1',prompt,studioStrategy:kind,studioPoolReferenceIds,studioReferenceId:profile?.referenceId||'',studioIndex:index+1,studioFields:resolved,studioSources:sources,studioCombinationIds:Object.fromEntries(Object.entries(selectedCombinations).map(([group,item])=>[group,item.id])),studioSuppressed:suppressed,duplicate};
    });
  }

  function studioEnabled(){return true;}
  function studioPreviewKey(references){
    const records=lib.studio?.mode==='manual'?[]:studioReferenceRecords(references===undefined?getReferences():references);
    return JSON.stringify({studio:lib.studio,quantity:lib.selection.quantity,references:records});
  }
  function commitStudio(next,{redraw=true,quantity=lib.selection.quantity}={}){
    if(!Number.isInteger(quantity)||quantity<1||quantity>MAX_JOBS)throw new Error('数量应为1～100的整数。');
    const library={...lib,studio:normalizeStudio(next),selection:{...lib.selection,quantity}};
    store(LIB_KEY,library);lib=library;resetPreview();if(redraw)render();
  }
  function migratePhotoMixToStudio(photoMix,catalog){
    const studio=emptyStudio();if(!photoMix||photoMix.schemaVersion!==1)return studio;
    studio.active=photoMix.active!==false;studio.common=typeof photoMix.common==='string'?photoMix.common:'';studio.distribution=photoMix.distribution==='counts'?'counts':'balanced';studio.shuffle=photoMix.shuffle!==false;
    if(typeof photoMix.ratio==='string'&&photoMix.ratio!=='auto')studio.pools.ratio=[{value:photoMix.ratio,enabled:true}];
    const profiles=new Map(),mapping={forms:'clothingStyle',colors:'clothingColor',materials:'clothingMaterial',poses:'pose',scenes:'scene',lighting:'lighting',accessories:'hairAccessory'};
    const merge=(target,values)=>{for(const value of values||[])if(typeof value==='string'&&value.trim()&&!target.includes(value.trim()))target.push(value.trim());};
    for(const category of Array.isArray(photoMix.categories)?photoMix.categories:[]){
      const ids=Array.isArray(category.referenceIds)?category.referenceIds.filter(id=>typeof id==='string'&&/^ref-[a-z0-9-]{1,90}$/.test(id)):[];
      const fields=studioEmptyFields();merge(fields.clothingType,[category.name]);
      for(const [from,to] of Object.entries(mapping))merge(fields[to],category[from]);
      const fixed=typeof category.fixed==='string'?category.fixed.trim():'',details=Array.isArray(category.details)&&category.details.length?category.details:[''];
      merge(fields.clothingDetails,details.map(detail=>[fixed,detail].filter(value=>typeof value==='string'&&value.trim()).join('；')));
      for(const hair of Array.isArray(category.hair)?category.hair:[]){const parts=studioHairParts(hair);merge(fields.hairStyle,[parts.style]);merge(fields.hairColor,parts.colors);}
      if(ids.length){
        for(const id of ids){let profile=profiles.get(id);if(!profile){profile={referenceId:id,enabled:category.enabled===true,weight:1,count:Number.isInteger(category.count)&&category.count>=1&&category.count<=MAX_JOBS?category.count:2,fields:studioEmptyFields()};profiles.set(id,profile);}else profile.enabled ||= category.enabled===true;
          for(const key of Object.keys(STUDIO_FIELDS))merge(profile.fields[key],fields[key]);}
      }else{
        // Unlinked legacy categories remain available as opt-in general words.
        for(const key of Object.keys(STUDIO_FIELDS))for(const value of fields[key])if(!studio.pools[key].some(row=>row.value===value))studio.pools[key].push({value,enabled:false});
      }
    }
    studio.referenceProfiles=[...profiles.values()];return normalizeStudio(studio);
  }



  const PHOTO_ONLY_EDITION='photo-only';
  const PHOTO_UPGRADE_BACKUP_KEY='shobu_v160_pre_photo_backup';
  const baseSelection=()=>({mode:'3d',category:'真人写真',quantity:10,newChatAt10:true});
  const defaultLibrary=()=>({application:'shobu-art-factory',schemaVersion:6,edition:PHOTO_ONLY_EDITION,catalog:{'3d':{}},selection:baseSelection(),studio:emptyStudio()});
  function photoCatalog(catalog){
    const groups=catalog?.['3d']??{};
    if(!studioObject(groups))throw new Error('摄影关键词格式无效。');
    const result={};
    const safe=key=>typeof key==='string'&&key.length>0&&key.length<=250&&!key.includes('|')&&!['__proto__','constructor','prototype'].includes(key);
    for(const [group,subs] of Object.entries(groups)){
      if(!safe(group)||!studioObject(subs))throw new Error('摄影关键词分类无效。');
      result[group]={};
      for(const [sub,fields] of Object.entries(subs)){
        if(!safe(sub)||!studioObject(fields))throw new Error('摄影关键词子分类无效。');
        result[group][sub]={};
        for(const [field,rows] of Object.entries(fields)){
          if(!safe(field)||!Array.isArray(rows)||rows.length>3000)throw new Error('摄影关键词属性无效。');
          result[group][sub][field]=rows.map(row=>{
            const value=typeof row==='string'?row:row?.value;
            if(typeof value!=='string'||!value.trim()||value.length>12000||(typeof row!=='string'&&typeof row?.enabled!=='boolean'))throw new Error('摄影关键词词条无效。');
            return {value:value.trim(),enabled:typeof row==='string'?false:row.enabled};
          });
        }
      }
    }
    return {'3d':result};
  }
  function validLibrary(value){
    if(!studioObject(value)||value.application!=='shobu-art-factory'||value.schemaVersion!==6||!studioObject(value.selection))return false;
    try{
      photoCatalog(value.catalog);
      if(Object.hasOwn(value,'studio'))normalizeStudio(value.studio);
      else if(Object.hasOwn(value,'photoMix'))normalizePhotoMix(value.photoMix);
      return true;
    }catch{return false;}
  }
  function normalizeLibrary(value){
    const out=defaultLibrary(),selection=value.selection||{},quantity=Number(selection.quantity);
    out.catalog=photoCatalog(value.catalog);
    out.selection={...baseSelection(),quantity:Number.isInteger(quantity)&&quantity>=1&&quantity<=MAX_JOBS?quantity:10,newChatAt10:selection.newChatAt10!==false};
    if(Object.hasOwn(value,'studio'))out.studio=normalizeStudio(value.studio);
    else{
      out.studio=migratePhotoMixToStudio(Object.hasOwn(value,'photoMix')?normalizePhotoMix(value.photoMix):emptyPhotoMix(),out.catalog);
      const mapped=legacyCatalogToStudioPools(out.catalog,{preserveEnabled:true});
      for(const key of Object.keys(STUDIO_FIELDS)){
        const candidates=new Map(out.studio.pools[key].map(row=>[row.value,row]));
        for(const row of mapped[key]||[])if(!candidates.has(row.value))candidates.set(row.value,row);
        if(candidates.size>STUDIO_MAX_OPTIONS)out.studioMigrationNote='较长的旧摄影词库已保留在备份中，请分批导入关键词。';
        out.studio.pools[key]=[...candidates.values()].slice(0,STUDIO_MAX_OPTIONS);
      }
      out.studio=normalizeStudio(out.studio);
    }
    if(typeof value.studioMigrationNote==='string')out.studioMigrationNote=value.studioMigrationNote;
    return out;
  }
  function migrateLegacy(old,base=defaultLibrary()){
    // Earlier packages are kept as an archive; only shared batch preferences apply.
    if(old?.application==='shobu-art-factory'&&old.schemaVersion===5&&old.selection){
      const quantity=Number(old.selection.quantity);
      if(Number.isInteger(quantity)&&quantity>=1&&quantity<=MAX_JOBS)base.selection.quantity=quantity;
      base.selection.newChatAt10=old.selection.newChatAt10!==false;
    }
    return base;
  }
  function preservePhotoUpgradeLibrary(value){
    if(!value||value.edition===PHOTO_ONLY_EDITION||read(PHOTO_UPGRADE_BACKUP_KEY,null))return;
    store(PHOTO_UPGRADE_BACKUP_KEY,{application:'shobu-art-factory',schemaVersion:6,exportedAt:new Date().toISOString(),library:clone(value)});
  }

  let startupStorageIssue='';
  let lib=read(LIB_KEY,null);
  let upgradeBackupFailed=false;
  try{preservePhotoUpgradeLibrary(lib);}catch(error){upgradeBackupFailed=true;startupStorageIssue='升级前备份暂时无法保存，原设置未覆盖：'+(error.message||String(error));}
  if(!validLibrary(lib))lib=migrateLegacy(read(LEGACY_KEY,null));
  lib=normalizeLibrary(lib);
  try{if(!upgradeBackupFailed)store(LIB_KEY,lib);}catch(error){startupStorageIssue='暂时无法保存本机设置：'+(error.message||String(error));console.warn('[菖蒲] 设置保存失败，保留界面以便重试。',error);}
  let history=read(HISTORY_KEY,[]);if(!Array.isArray(history))history=[];
  let run={queue:[],done:0,next:0,inChat:0,running:false,status:'正在初始化',diagnostic:'',error:''};
  let runner=null,page=null,root=null,shadow=null,runNotice='',runnerEnv=null;
  let startupReady=false,startupInitializing=false,startupError='',startupNotice='',startupCorruptRun=false;
  let recoveryInstalled=false,trackingInstalled=false,runnerTimer=null;
  let interfaceRenderIssue='';
  const HOST_ID='shobu-art-v04-host';
  const view={open:false,tab:'build',preview:'',previewOpen:false,expandedBatch:'',studioPreview:[],studioPreviewKey:'',studioRefSelectedOnly:false};
  const ZOOM_LEVELS=Array.from({length:11},(_,i)=>50+i*10);
  let uiZoom=Number(read(UI_ZOOM_KEY,100));if(!ZOOM_LEVELS.includes(uiZoom))uiZoom=100;
  function validInterval(value){const min=Number(value?.minSeconds),max=Number(value?.maxSeconds);return Number.isInteger(min)&&Number.isInteger(max)&&min>=0&&max>=0&&min<=max&&max<=600;}
  let intervalSettings=read(INTERVAL_KEY,DEFAULT_INTERVAL);if(!validInterval(intervalSettings))intervalSettings={...DEFAULT_INTERVAL};
  function drawIntervalMs(){const c=validInterval(intervalSettings)?intervalSettings:DEFAULT_INTERVAL;return (Number(c.minSeconds)+Math.floor(Math.random()*(Number(c.maxSeconds)-Number(c.minSeconds)+1)))*1000;}
  const intervalSummary=()=>`${intervalSettings.minSeconds}～${intervalSettings.maxSeconds} 秒`;
  const saveLib=(redraw=true)=>{store(LIB_KEY,lib);if(redraw)render();};
  const saveHistory=()=>store(HISTORY_KEY,history);
  const mode=()=>'3d';
  const category=()=>'真人写真';
  function generateQueue(n){
    if(!Number.isInteger(n)||n<1||n>MAX_JOBS)throw new Error('生成数量应为1～100。');
    ensureReferenceSourceReady();const refs=lib.studio.mode==='manual'?[]:getReferences();
    return generateStudioQueue(lib.studio.mode==='manual'?lib.studio:activeStudioConfig(lib.studio,refs),n,refs);
  }
  function resetPreview(){view.preview='';view.previewOpen=false;view.studioPreview=[];view.studioPreviewKey='';}
  function preview(){
    const jobs=generateQueue(Number(lib.selection.quantity));view.studioPreview=jobs;view.studioPreviewKey=studioPreviewKey();view.preview=studioPreviewText(jobs);
    view.previewOpen=true;render();
  }

  // Read-only adapter. Completion is a composer-button transition, never an image count.
  function createPageAdapter() {
    const all = (selector, within = document) => Array.from(within.querySelectorAll(selector));
    const excluded = '#shobu-art-v04-host,#shobu-art-v05-host,#shobu-art-v06-host,nav,aside';
    const knownControls = '#composer-submit-button,button[data-testid="send-button"],button[data-testid="composer-send-button"],button[data-testid="stop-button"],button[data-testid="composer-stop-button"],button[aria-label="Stop generating"],button[aria-label="停止生成"]';
    const stopLabel = /^(?:stop(?: (?:generating|streaming|responding|response))?|停止(?:生成|回应|回答|输出|响应|回應|回覆)?)$/i;
    const sendLabel = /^(?:send(?: (?:prompt|message))?|发送(?:提示(?:词)?|消息)?|提交提示(?:词)?)$/i;
    const voiceLabel = /^(?:(?:start|open|enter|use|launch|switch to)\s+)?voice(?:\s+(?:mode|chat))?$|^(?:启动|开启|开始|进入|使用|打开|切换到|切换为)?语音(?:模式|聊天|对话)?$/i;
    let busyEpoch = 0, lastBusy = false, busyLastSeenAt = 0, observer = null, observerEpoch = 0, activityCallback = null;

    function visible(element) {
      if (!element?.isConnected || element.closest('[hidden]') || element.closest(excluded)) return false;
      const box = element.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return false;
      for (let node = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' ||
            (style.opacity !== '' && Number(style.opacity) <= 0.01)) return false;
      }
      return true;
    }
    function enabled(button) {
      return !!button && !button.disabled && button.getAttribute('aria-disabled') !== 'true' && !button.closest('[inert]');
    }
    function editable(input) {
      if (!input || !visible(input) || input.closest('[inert],[aria-disabled="true"],[aria-readonly="true"]')) return false;
      if (input.tagName === 'TEXTAREA') {
        return !input.disabled && !input.readOnly && !input.hasAttribute('disabled') &&
          !input.hasAttribute('readonly') && !input.closest('fieldset[disabled]');
      }
      const host = input.closest('[contenteditable]');
      if (host) return /^(?:true|plaintext-only|)$/.test((host.getAttribute('contenteditable') || '').trim().toLowerCase());
      return input.isContentEditable === true;
    }
    function editor() {
      let fallback = null;
      for (const selector of ['#prompt-textarea', '[data-testid="composer-input"]', 'textarea[data-testid="prompt-textarea"]',
        '[contenteditable][role="textbox"]', '[contenteditable][data-testid*="prompt"]']) {
        const candidates = all(selector).filter(visible);
        if (!fallback) fallback = candidates.at(-1) || null;
        // A visible editable div may share an ID with a hidden textarea shim.
        // An ID on a noneditable wrapper may instead contain the actual editor.
        const input = candidates.flatMap(node => editable(node) ? [node] :
          all('[contenteditable]', node).filter(editable)).at(-1);
        if (input) return input;
      }
      return fallback;
    }
    function composerText(input = editor()) {
      if (!input) return null;
      return input.tagName === 'TEXTAREA' ? input.value :
        typeof input.innerText === 'string' ? input.innerText : input.textContent || '';
    }
    function emptyText(text) { return text != null && text.replace(/[\s\u200b-\u200d\ufeff]/g, '') === ''; }
    function composerScope(input = editor()) {
      if (!input) return null;
      for (const selector of ['[data-type="unified-composer"]', '#composer-background', '[data-testid="composer"]']) {
        const scope = input.closest(selector);
        if (scope && scope !== document.body && !scope.matches('main,[role="main"]')) return scope;
      }
      const form = input?.closest('form');
      if (form && form !== document.body) return form;
      // A div-only composer can be arbitrarily deep and show an unfamiliar voice
      // control until text is inserted. It need not already contain a send button.
      let fallback = null;
      for (let node = input.parentElement; node; node = node.parentElement) {
        if (node === document.body || node.matches('main,[role="main"]')) break;
        const buttons = all('button,[role="button"]', node).filter(visible);
        if (!fallback && buttons.length) fallback = node;
        if (buttons.some(button => primary(button) || names(button).some(label =>
          stopLabel.test(label) || sendLabel.test(label) || voiceLabel.test(label)))) return node;
      }
      return fallback;
    }
    function names(button) {
      const values = ['aria-label', 'title', 'data-tooltip-content'].map(key => button.getAttribute(key) || '');
      const labelled = (button.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
      for (const id of labelled) values.push(document.getElementById(id)?.textContent || '');
      return values.map(value => value.trim()).filter(Boolean);
    }
    function iconNames(button) {
      return all('svg,[data-icon],svg use,svg title', button).flatMap(node => [
        node.getAttribute('aria-label'), node.getAttribute('data-icon'), node.getAttribute('data-testid'),
        node.localName === 'use' ? node.getAttribute('href') || node.getAttribute('xlink:href') : '',
        node.localName === 'title' ? node.textContent : ''
      ]).filter(Boolean).map(value => value.trim().toLowerCase().replace(/^#/, ''));
    }
    function primary(button) {
      return button.id === 'composer-submit-button' || /^(?:composer-)?(?:send|stop)-button$/.test(button.getAttribute('data-testid') || '');
    }

    // Only simple, untransformed line geometry inside the known submit control is
    // interpreted. A curved/unknown icon remains unknown instead of being guessed.
    function linearPath(value) {
      if (!value || /[^\s,0-9.eE+\-mMlLhHvVzZ]/.test(value)) return null;
      const tokens = value.match(/[mMlLhHvVzZ]|[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/gi) || [];
      const lines = [], closed = [];
      let i = 0, command = '', x = 0, y = 0, sx = 0, sy = 0, part = [];
      while (i < tokens.length) {
        if (/^[a-z]$/i.test(tokens[i])) command = tokens[i++];
        if (!command) return null;
        const lower = command.toLowerCase(), relative = command === lower;
        if (lower === 'z') {
          if (part.length > 1) { lines.push([[x, y], [sx, sy]]); closed.push(part); }
          x = sx; y = sy; part = []; command = ''; continue;
        }
        const count = lower === 'h' || lower === 'v' ? 1 : 2;
        if (i + count > tokens.length || tokens.slice(i, i + count).some(v => /^[a-z]$/i.test(v))) return null;
        const a = Number(tokens[i++]), b = count === 2 ? Number(tokens[i++]) : 0;
        if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
        const nx = lower === 'v' ? x : (relative ? x : 0) + a;
        const ny = lower === 'h' ? y : (relative ? y : 0) + (lower === 'v' ? a : b);
        if (lower === 'm') { sx = nx; sy = ny; part = [[nx, ny]]; command = relative ? 'l' : 'L'; }
        else { lines.push([[x, y], [nx, ny]]); part.push([nx, ny]); }
        x = nx; y = ny;
      }
      return { lines, closed };
    }
    function squarePath(points, svg) {
      const view = (svg?.getAttribute('viewBox') || '0 0 24 24').trim().split(/[\s,]+/).map(Number);
      if (view.length !== 4 || !view.every(Number.isFinite) || view[2] <= 0 || view[3] <= 0) return false;
      const [vx, vy, vw, vh] = view, tolerance = Math.max(vw, vh) * 0.035;
      const near = (a, b) => Math.abs(a - b) <= tolerance;
      const corners = points.filter((p, i) => !i || !near(p[0], points[i - 1][0]) || !near(p[1], points[i - 1][1]));
      if (corners.length > 1 && near(corners[0][0], corners.at(-1)[0]) && near(corners[0][1], corners.at(-1)[1])) corners.pop();
      if (corners.length !== 4) return false;
      const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys);
      const width = Math.max(...xs) - x, height = Math.max(...ys) - y;
      return width >= vw * 0.2 && height >= vh * 0.2 && width <= vw * 0.8 && height <= vh * 0.8 &&
        Math.abs(width - height) <= tolerance * 2 && Math.abs(x + width / 2 - vx - vw / 2) <= vw * 0.2 &&
        Math.abs(y + height / 2 - vy - vh / 2) <= vh * 0.2 && corners.every(p =>
          (near(p[0], x) || near(p[0], x + width)) && (near(p[1], y) || near(p[1], y + height)));
    }
    function geometry(button) {
      if (!primary(button)) return '';
      for (const svg of all('svg', button)) {
        if (svg.hasAttribute('transform') || svg.querySelector('[transform]')) continue;
        const view = (svg.getAttribute('viewBox') || '0 0 24 24').trim().split(/[\s,]+/).map(Number);
        if (view.length !== 4 || !view.every(Number.isFinite) || view[2] <= 0 || view[3] <= 0) continue;
        const [vx, vy, vw, vh] = view, tolerance = Math.max(vw, vh) * 0.035;
        const near = (a, b) => Math.abs(a - b) <= tolerance;
        const centered = (x, y) => Math.abs(x - vx - vw / 2) <= vw * 0.2 && Math.abs(y - vy - vh / 2) <= vh * 0.2;
        const isSquare = (x, y, width, height) => width >= vw * 0.2 && height >= vh * 0.2 &&
          width <= vw * 0.8 && height <= vh * 0.8 && Math.abs(width - height) <= tolerance * 2 && centered(x + width / 2, y + height / 2);
        for (const rect of all('rect', svg)) {
          if (rect.getAttribute('fill') === 'none') continue;
          const values = ['x', 'y', 'width', 'height'].map(key => Number(rect.getAttribute(key) || 0));
          if (values.every(Number.isFinite) && isSquare(...values)) return 'busy';
        }
        const lines = [], closed = [];
        for (const node of all('path,polyline,polygon,line', svg)) {
          let parsed = null;
          if (node.localName === 'path') parsed = linearPath(node.getAttribute('d'));
          if (node.localName === 'polyline' || node.localName === 'polygon') {
            const values = (node.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
            if (values.length >= 4 && values.length % 2 === 0 && values.every(Number.isFinite)) {
              const points = Array.from({ length: values.length / 2 }, (_, i) => values.slice(i * 2, i * 2 + 2));
              parsed = { lines: points.slice(1).map((p, i) => [points[i], p]), closed: [] };
              if (node.localName === 'polygon') { parsed.lines.push([points.at(-1), points[0]]); parsed.closed.push(points); }
            }
          }
          if (node.localName === 'line') {
            const values = ['x1', 'y1', 'x2', 'y2'].map(key => Number(node.getAttribute(key) || 0));
            if (values.every(Number.isFinite)) parsed = { lines: [[values.slice(0, 2), values.slice(2)]], closed: [] };
          }
          if (parsed) { lines.push(...parsed.lines); closed.push(...parsed.closed); }
        }
        if (closed.some(shape => squarePath(shape, svg))) return 'busy';
        // Up arrow: a top vertex shared by two descending wings and a vertical stem.
        // Require all three pieces; a chevron or upload tray is not a send arrow.
        for (const tip of lines.flat()) {
          const incident = lines.flatMap(([a, b]) => near(a[0], tip[0]) && near(a[1], tip[1]) ? [b] :
            near(b[0], tip[0]) && near(b[1], tip[1]) ? [a] : []);
          const stem = incident.find(p => near(p[0], tip[0]) && p[1] - tip[1] >= vh * 0.3);
          const left = incident.find(p => tip[0] - p[0] >= vw * 0.15 && p[1] - tip[1] >= vh * 0.15);
          const right = incident.find(p => p[0] - tip[0] >= vw * 0.15 && p[1] - tip[1] >= vh * 0.15);
          if (stem && left && right && near(tip[0], vx + vw / 2) && near(tip[0] - left[0], right[0] - tip[0]) &&
              near(left[1], right[1]) && lines.length <= 4) return 'send';
        }
      }
      return '';
    }
    function classify(button, empty) {
      const labels = names(button), id = button.getAttribute('data-testid') || '', icons = iconNames(button);
      const shape = primary(button) ? geometry(button) : '';
      if (/^(?:composer-)?stop-button$/.test(id) || labels.some(value => stopLabel.test(value)) ||
          (primary(button) && (shape === 'busy' || icons.some(value => /^(?:icon[-_])?(?:stop|stop-generating|stop-square)$/.test(value))))) return 'busy';
      if (labels.some(value => voiceLabel.test(value)) || (primary(button) && icons.some(value => /^(?:icon[-_])?(?:voice|voice-mode|waveform)$/.test(value)))) return empty ? 'idle' : 'unknown';
      if (/^(?:composer-)?send-button$/.test(id) || labels.some(value => sendLabel.test(value)) ||
          (primary(button) && (shape === 'send' || icons.some(value => /^(?:icon[-_])?(?:arrow-up|arrowup|send)$/.test(value))))) return 'send';
      return 'unknown';
    }
    function controls() {
      const input = editor(), scope = composerScope(input), empty = emptyText(composerText(input));
      const buttons = all(scope ? 'button,[role="button"]' : knownControls, scope || document).filter(visible);
      const rows = buttons.map(button => ({ button, control: classify(button, empty) }));
      const row = rows.find(item => item.control === 'busy') || rows.find(item => item.control === 'send' && enabled(item.button)) ||
        rows.find(item => item.control === 'send') || rows.find(item => primary(item.button)) ||
        rows.find(item => item.control === 'idle' && enabled(item.button)) || null;
      return { input, scope, empty, button: row?.button || null, control: row?.control || 'unknown' };
    }
    function recordBusy(control) {
      if (control === 'busy') {
        if (!lastBusy) busyEpoch++;
        busyLastSeenAt = Date.now();
      }
      lastBusy = control === 'busy';
    }
    function read() {
      const current = controls(); recordBusy(current.control);
      const alerts = all('[role="alert"],[data-testid="error-message"],[data-testid="conversation-error"]')
        .filter(node => visible(node) && !node.closest('[data-message-author-role="user"]'));
      const limit = alerts.some(node => /usage limit|rate limit|too many requests|reached.{0,35}limit|额度|达到.{0,15}上限|请求过多|稍后再试/i.test(node.innerText || node.textContent || ''));
      const failure = alerts.find(node => /something went wrong|(?:network|connection) error|error (?:generating|creating)|(?:image )?generation (?:failed|error)|(?:failed|unable) to (?:generate|create)|(?:图片|图像)?生成失败|网络(?:错误|异常|连接失败)|连接(?:错误|失败|中断)|出了点问题|发生错误|出错了/i.test(node.innerText || node.textContent || ''));
      const error = failure ? String(failure.innerText || failure.textContent || '').trim().slice(0, 200) : '';
      const attachments = current.scope ? all('[data-testid="attachment"],[data-testid^="attachment-"],[data-testid="file-preview"],[data-testid="file-thumbnail"],[data-file-id]', current.scope).filter(visible).length : 0;
      return { control: current.control, controlEnabled: enabled(current.button), composerPresent: !!current.input,
        composerEditable: editable(current.input),
        composerEmpty: current.empty, busy: current.control === 'busy', busyEpoch, busyLastSeenAt, limit, error, attachments,
        controlLabel: current.button ? names(current.button).join(' / ').slice(0, 120) : '',
        controlTestId: current.button?.getAttribute('data-testid') || current.button?.id || '' };
    }
    function sendButton() {
      const current = controls(); recordBusy(current.control);
      return current.control === 'send' && enabled(current.button) && editable(current.input) ? current.button : null;
    }
    function isBusy() { const current = controls(); recordBusy(current.control); return current.control === 'busy'; }
    function setActivityCallback(callback) {
      activityCallback = typeof callback === 'function' ? callback : null;
      if (observer || !activityCallback || !document.body) return;
      recordBusy(controls().control);
      observerEpoch = busyEpoch;
      observer = new MutationObserver(records => {
        const current = controls();
        const relevant = records.filter(record => !record.target.closest?.(excluded) &&
          (current.scope?.contains(record.target) || record.target.contains?.(current.input) || record.target.matches?.(knownControls)));
        if (!relevant.length) return;
        // aria-label may switch stop -> send within one polling interval. Its old
        // value is an observation of that busy phase, not a guess from image DOM.
        const briefBusy = relevant.some(record => {
          if (record.type !== 'attributes' || !visible(record.target)) return false;
          if ((record.attributeName === 'aria-label' || record.attributeName === 'title') && stopLabel.test(record.oldValue || '')) return true;
          if (record.attributeName === 'data-testid' && /^(?:composer-)?stop-button$/.test(record.oldValue || '')) return true;
          const button = record.target.closest('button,[role="button"]'), svg = record.target.closest('svg');
          return record.attributeName === 'd' && button && primary(button) && svg && !svg.hasAttribute('transform') && !svg.querySelector('[transform]') &&
            !!linearPath(record.oldValue)?.closed.some(shape => squarePath(shape, svg));
        });
        if (briefBusy && !lastBusy && current.control !== 'busy' && busyEpoch === observerEpoch) { busyEpoch++; busyLastSeenAt = Date.now(); }
        recordBusy(current.control);
        observerEpoch = busyEpoch;
        if (activityCallback) activityCallback();
      });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeOldValue: true,
        attributeFilter: ['aria-label', 'aria-labelledby', 'title', 'data-testid', 'data-icon', 'disabled', 'aria-disabled',
          'contenteditable', 'readonly', 'aria-readonly', 'inert',
          'class', 'style', 'hidden', 'd', 'points', 'href'] });
    }
    function disconnect() { observer?.disconnect(); observer = null; activityCallback = null; }
    return { read, editor, composerText, sendButton, isBusy, setActivityCallback, disconnect };
  }

  // v0.6: click once, count the submitted request, then wait for the composer button.
  // No image, message count or panel visibility participates in queue advancement.
  function createArtRunner(env) {
    const cfg=Object.assign({idleStable:3000,unseenStable:12000,minimum:2000,cooldown:1000,
      fillWait:650,sendReadyTimeout:15000,maxSampleGap:90000,timeout:20*60*1000,
      routeStable:2500,navigationTimeout:60000,chatLimit:10,cleanupGrace:5000,cleanupAttempts:3},env.timing||{});
    const copy=value=>value==null?value:JSON.parse(JSON.stringify(value));
    const clock=env.now||Date.now;
    const composerRevision=()=>{const value=env.composerRevision?.();return Number.isSafeInteger(value)&&value>=0?value:0;};
    const navigationRevision=()=>{const value=env.navigationRevision?.();return Number.isSafeInteger(value)&&value>=0?value:0;};
    const id=prefix=>`${prefix}-${clock().toString(36)}-${Math.random().toString(36).slice(2,11)}`;
    const textKey=value=>String(value||'').normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]+/g,'');
    const pathKey=value=>{try{return new URL(value,env.href()).pathname.replace(/\/$/,'')||'/';}
      catch{return String(value||'').split(/[?#]/)[0].replace(/\/$/,'')||'/';}};
    const fresh=()=>({schema:2,revision:0,controlNonce:'',batchId:'',queue:[],next:0,done:0,settled:0,
      inChat:0,running:false,phase:'ready',ownerTab:'',ownerInstance:'',chatKey:'',chatPath:'',
      homeUrl:'',entryCaptured:false,newChatAt10:true,attempt:null,ledger:[],draft:null,sentDraft:null,nav:null,
      notBefore:0,intervalDelayMs:0,status:'未创建任务',diagnostic:'',error:''});
    const control=()=>env.loadControl?.()||null;
    function stored() {
      const c=control(),r=env.load(c?.nonce);
      // A stale RUN write cannot erase clear/stop: cancellation is in a separate key.
      const value=c?.nonce?(r?.controlNonce===c.nonce?r:c.snapshot):r;
      return Object.assign(fresh(),value?.schema===2?copy(value):{});
    }
    let state=stored(),epoch=0,locked=false,acquiring=false,ticking=false,notice='',lastSnapshot=null;
    const emit=()=>env.onChange?.(copy(state),notice);
    const sameNonce=()=>!env.loadControl||control()?.nonce===state.controlNonce;
    function releaseLease(){if(locked){locked=false;env.release?.();}}
    function ownState() {
      const disk=stored();
      return sameNonce()&&disk.batchId===state.batchId&&disk.revision===state.revision&&
        (!disk.ownerInstance||disk.ownerInstance===env.instanceId)&&(!disk.ownerTab||disk.ownerTab===env.tabId);
    }
    function syncExternal() {
      const disk=stored();
      if(disk.controlNonce===state.controlNonce&&disk.revision===state.revision&&disk.batchId===state.batchId)return false;
      epoch++;releaseLease();state=disk;
      // Another page may own RUN; this instance is only displaying it, never executing it.
      if(state.running) {state.running=false;notice='另一个页面已接管任务；可在这里停止或清空。';}
      else notice='';
      emit();return true;
    }
    function save() {
      if(!ownState()){syncExternal();return false;}
      state.revision++;env.persist(copy(state));emit();return true;
    }
    function valid(token) {
      if(token!==epoch||!locked||!state.running)return false;
      if(!ownState()){syncExternal();return false;}return true;
    }
    function ownedComposerText(d) {
      return !!d&&d.ownerTab===env.tabId&&d.ownerInstance===env.instanceId&&
        d.path===pathKey(env.path())&&Number.isSafeInteger(d.editRevision)&&d.editRevision===composerRevision()&&
        Number.isSafeInteger(d.navigationRevision)&&d.navigationRevision===navigationRevision();
    }
    function bindSentDraftRoute(d) {
      const a=state.attempt,to=pathKey(env.path());
      if(!d||d.path===to||d.routeBound||!d.accepted||!a?.clickCommitted||a.id!==d.attemptId)return false;
      if(d.ownerTab!==env.tabId||d.ownerInstance!==env.instanceId||d.editRevision!==composerRevision()||
        d.navigationRevision!==navigationRevision())return false;
      const rootChat=/^\/c\/[^/]+$/.test(to),project=/^\/g\/g-p-[^/]+(?:\/project)?$/.test(d.path);
      const projectRoot=project?d.path.replace(/\/project$/,''):'';
      const projectChat=project&&to.startsWith(projectRoot+'/c/')&&/^[^/]+$/.test(to.slice((projectRoot+'/c/').length));
      if(!(d.path==='/'&&rootChat||project&&(rootChat||projectChat)))return false;
      // Only the first accepted send may turn a landing route into its new chat.
      // A trusted link/history navigation changes the revision and cannot bind.
      d.landingPath=d.path;d.path=to;d.routeBound=true;return true;
    }
    function safeComposer(snapshot) {
      return snapshot.composerPresent&&snapshot.composerEditable!==false&&!snapshot.attachments&&
        !snapshot.busy&&snapshot.control!=='busy';
    }
    function clearOwnedDraft(previous) {
      const d=previous?.draft;
      // A click intent is not proof of submission. Keep ambiguous text available
      // for inspection; only an unsent, unedited draft may be cancelled here.
      if(!ownedComposerText(d)||(previous.attempt&&d.index===previous.attempt.index&&!d.probeFor))return false;
      if(!safeComposer(env.snapshot())||textKey(env.text())!==textKey(d.text))return false;
      try{env.clearDraft?.();return !textKey(env.text());}catch{return false;}
    }
    function cleanupSentDraft(snapshot=env.snapshot()) {
      const d=state.sentDraft;
      if(!d||!ownState())return {cleared:false,changed:false};
      const unchanged={cleared:false,changed:bindSentDraftRoute(d)};
      const retire=()=>{state.sentDraft=null;return {cleared:false,changed:true};};
      if(!ownedComposerText(d)||(d.cleanupUntil&&clock()>d.cleanupUntil))return retire();
      // A valid prepared next item can have exactly the same prompt. Its receipt
      // must never be confused with the previous item that was already sent.
      if(state.draft&&state.draft.index!==d.index)return retire();
      if(!d.accepted||!safeComposer(snapshot))return unchanged;
      const text=textKey(env.text());if(!text)return unchanged;
      if(text!==textKey(d.text))return retire();
      if((d.clearAttempts||0)>=cfg.cleanupAttempts)return retire();
      d.clearAttempts=(d.clearAttempts||0)+1;
      try{env.clearDraft?.();}catch(error){d.cleanupError=String(error?.message||error).slice(0,400);}
      const cleared=!textKey(env.text());
      if(cleared)d.clearedAt=clock();
      return {cleared,changed:true};
    }
    function allowFinalCleanup() {
      if(state.sentDraft){state.sentDraft.cleanupUntil=clock()+cfg.cleanupGrace;return cleanupSentDraft();}
      return {cleared:false,changed:false};
    }
    function userEdit() {
      if(!ownState())return;
      const owned=ownedComposerText(state.draft)||ownedComposerText(state.sentDraft)||
        (state.ownerTab===env.tabId&&state.ownerInstance===env.instanceId);
      // The caller increments the revision before notifying us, so ownership
      // checks above may have just expired; the per-instance stamp still applies.
      const stamped=[state.draft,state.sentDraft].some(d=>d&&d.ownerTab===env.tabId&&d.ownerInstance===env.instanceId);
      if(!owned&&!stamped)return;
      if(state.running){pause('检测到手动编辑输入框，已停止自动续发；你的文字保留。',false,true);return;}
      if(state.draft||state.sentDraft){state.draft=null;state.sentDraft=null;save();}
    }

    function resetIdle(attempt=state.attempt) {
      if(attempt){attempt.idleSince=0;attempt.idleSamples=0;attempt.lastSample=0;}
    }
    function writeControl(next,kind) {
      const previous=stored();epoch++;releaseLease();
      next.controlNonce=id('cancel');next.revision=previous.revision+1;
      next.ownerTab='';next.ownerInstance='';next.running=false;
      const c={nonce:next.controlNonce,kind,at:clock(),snapshot:copy(next)};
      env.persistControl?.(c); // only explicit create/stop/clear writes this key
      env.persist(copy(next));state=next;notice='';emit();return previous;
    }
    function create(jobs,settings={}) {
      if(stored().running&&locked)throw new Error('请先停止当前批次。');
      if(!Array.isArray(jobs)||!jobs.length)throw new Error('没有可发送的提示词。');
      if(jobs.some(job=>!String(job?.prompt||'').trim()))throw new Error('队列中有空提示词。');
      const next=Object.assign(fresh(),{batchId:id('batch'),queue:copy(jobs),
        newChatAt10:settings.newChatAt10!==false,status:'队列已准备好'});
      const previous=writeControl(next,'create');clearOwnedDraft(previous);
    }
    function clear() {
      const next=fresh();next.status='进度已清空，可在当前聊天重新开始';
      const previous=writeControl(next,'clear');clearOwnedDraft(previous);
    }
    function pause(reason='已停止自动续发；当前网页回复可继续。',error=false,preserveComposer=false) {
      const next=stored();
      if(next.phase==='preparing'&&!next.attempt)next.phase='ready';
      resetIdle(next.attempt);next.draft=null;next.sentDraft=null;
      next.status=error?'已停止，请核对':'已停止';next.error=error?reason:'';next.diagnostic=reason;
      const previous=writeControl(next,'stop');if(!preserveComposer)clearOwnedDraft(previous);
    }
    function halt(reason) {if(ownState())pause(reason,true);else syncExternal();}
    async function start() {
      if(acquiring||(locked&&state.running))return;
      state=stored();notice='';
      if(!state.queue.length||(!state.attempt&&state.next>=state.queue.length))throw new Error('请先创建新批次。');
      const token=++epoch,nonce=state.controlNonce,batch=state.batchId;
      acquiring=true;
      try {
        const granted=await env.acquire(nonce);
        if(!granted)throw new Error('另一标签页正在运行。可先点“停止”或“清空进度”释放旧任务。');
        locked=true;
        if(token!==epoch||control()?.nonce!==nonce&&env.loadControl){releaseLease();return;}
        const disk=stored();
        if(disk.batchId!==batch||disk.controlNonce!==nonce){releaseLease();syncExternal();return;}
        state=disk;state.ownerTab=env.tabId;state.ownerInstance=env.instanceId;
        // The execution lease is held before ownership is changed. Bootstrap never claims it.
        state.revision++;env.persist(copy(state));
        // v0.6.2 follows the current composer. URL/chat identity is never an
        // execution guard, including when resuming an already-sent request.
        state.entryCaptured=true;state.homeUrl=env.home();
        if(state.phase==='navigating') {
          if(pathKey(env.path())!==pathKey(state.nav?.target))throw new Error('自动换聊尚未完成。可清空后在当前聊天重建。');
          state.nav.readySince=0;state.nav.startedAt=clock();
        }
        if(state.phase==='preparing'&&!state.attempt){clearOwnedDraft(state);state.draft=null;state.phase='ready';}
        if(state.attempt) {
          if(!state.attempt.clickCommitted)throw new Error('上次发送时页面中断，是否发出尚未确认。请核对后使用“确认本条已结束”，或清空进度。');
          state.attempt.deadline=clock()+cfg.timeout;
          state.attempt.baselineBusyEpoch=env.snapshot().busyEpoch||0;
          resetIdle();state.phase='waiting';
        }
        state.running=true;state.error='';state.status=state.attempt?'继续等待按钮恢复':'准备发送';save();
      } catch(error) {
        if(token===epoch&&ownState()) {state.running=false;state.status='未启动';state.error=error.message||String(error);save();}
        releaseLease();throw error;
      } finally {acquiring=false;}
    }
    function positiveIdle(snapshot) {
      return snapshot.composerPresent&&snapshot.composerEditable!==false&&((snapshot.control==='send'&&(snapshot.controlEnabled||snapshot.composerEmpty))||
        snapshot.control==='idle'&&snapshot.controlEnabled&&snapshot.composerEmpty);
    }
    function readyForDraft(snapshot) {
      // Empty composers can show an unknown voice icon. Preparing text is not
      // sending it: only the real send arrow revealed afterwards may be clicked.
      return snapshot.composerPresent&&snapshot.composerEditable!==false&&snapshot.composerEmpty&&
        !snapshot.busy&&snapshot.control!=='busy';
    }
    function checkError(snapshot) {
      if(snapshot.limit){halt('网页提示额度或请求限制，已停止自动续发。');return true;}
      if(snapshot.error){halt('网页显示错误：'+snapshot.error);return true;}return false;
    }
    function recordSent(a) {
      if(a.counted)return;
      const job=state.queue[a.index];a.counted=true;
      state.next=a.index+1;state.done=state.next;state.inChat++;
      const entry={id:id('history'),attemptId:a.id,batchId:state.batchId,jobIndex:a.index,
        time:new Date(clock()).toLocaleString('zh-CN',{hour12:false}),category:job.category,
        theme:job.theme,template:job.template,prompt:job.prompt,chatUrl:env.href(),unit:'sent'};
      state.ledger.push(entry);
      return entry;
    }
    async function prepareDraft(job,index,token,probeFor='') {
      if(!valid(token))return false;
      if(textKey(env.text())){halt('输入框已有未发送的文字，请先手动处理；不会覆盖你的草稿。');return false;}
      if(env.snapshot().attachments){halt('输入框里有附件，请先处理附件。');return false;}
      state.sentDraft=null;
      state.phase=probeFor?'waiting':'preparing';state.status=`填写第 ${index+1} 条提示词`;
      state.draft={text:job.prompt,index,path:pathKey(env.path()),createdAt:clock(),
        deadline:clock()+cfg.sendReadyTimeout,probeFor,ownerTab:env.tabId,ownerInstance:env.instanceId,editRevision:composerRevision(),navigationRevision:navigationRevision()};
      if(!save()||!valid(token))return false;
      // The empty editor has been verified. Never touch text while a reply is busy
      // and recheck ownership after each wait before writing or sending.
      if(env.snapshot().busy) {state.draft=null;state.status='当前回复尚未结束，等待后再填写';save();return false;}
      env.clearDraft();
      await env.sleep(90); // 等网页的受控输入框处理删除事件
      if(!valid(token))return false;
      if(!ownedComposerText(state.draft)){halt('输入框的草稿所有权已变化，已停止自动填写。');return false;}
      if(textKey(env.text())){halt('清空输入框失败，已停止以防混入旧提示词。');return false;}
      env.fill(job.prompt);await env.sleep(cfg.fillWait);
      if(!valid(token))return false;
      if(!ownedComposerText(state.draft)){halt('输入框已被手动调整，已停止发送。');return false;}
      if(textKey(env.text())!==textKey(job.prompt)) {
        if(!textKey(env.text())) {
          state.draft=null;state.phase=probeFor?'waiting':'ready';
          state.status='输入框已刷新，准备重新填写';save();return false;
        }
        halt('输入框有其他文字，已停止本次发送。');return false;
      }
      return true;
    }
    async function submit(snapshot,token) {
      if(checkError(snapshot))return;
      if(snapshot.attachments){halt('输入框里有附件，请处理附件后再开始自动队列。');return;}
      const job=state.queue[state.next];
      if(!job){clearOwnedDraft(state);state.draft=null;allowFinalCleanup();state.running=false;state.phase='done';state.status='本批次已结束';save();releaseLease();return;}
      if(!state.draft) {
        if(snapshot.busy||snapshot.control==='busy'){state.status='等待当前回复结束';save();return;}
        // Existing human text remains untouched; prepareDraft requires an empty editor.
        if(!snapshot.composerPresent||snapshot.composerEditable===false){state.status='等待可编辑的输入框';state.diagnostic='输入框尚未就绪；尚未填写或发送。';save();return;}
        if(!await prepareDraft(job,state.next,token))return;
      }
      if(!valid(token))return;
      const draft=state.draft;
      if(!draft||draft.index!==state.next||!ownedComposerText(draft)) {
        halt('草稿所属队列已变化，已停止发送。');return;
      }
      if(textKey(env.text())!==textKey(job.prompt)) {
        if(!textKey(env.text())){state.draft=null;state.phase='ready';state.status='等待当前输入框就绪后重新填写';save();return;}
        halt('输入框有其他文字，已停止本次发送。');return;
      }
      const before=env.snapshot();lastSnapshot=before;
      if(checkError(before))return;
      if(before.attachments){halt('输入框里出现附件，已停止自动发送。');return;}
      if(before.busy||before.control==='busy') {
        draft.deadline=clock()+cfg.sendReadyTimeout;state.status='当前回复仍在生成，已保留下一条草稿';save();return;
      }
      if(before.composerEditable===false||!env.canSend()) {
        if(clock()>draft.deadline){halt('提示词已填入，但发送箭头一直未就绪。请复制检测信息检查按钮。');return;}
        state.status='提示词已填入，等待发送箭头';
        state.diagnostic=`第 ${state.next+1} 条尚未发送；等待网页把输入框按钮更新为可点击箭头。`;save();return;
      }
      const a={id:id('send'),index:state.next,clickedAt:clock(),deadline:clock()+cfg.timeout,
        clickCommitted:false,counted:false,busySeen:false,baselineBusyEpoch:before.busyEpoch||0,
        inputCleared:false,idleSince:0,idleSamples:0,lastSample:0};
      state.attempt=a;state.sentDraft={...copy(draft),attemptId:a.id,accepted:false,clearAttempts:0,cleanupUntil:0};
      state.phase='waiting';state.status=`正在发送第 ${a.index+1} 条`;
      // Persist the intent first: an interrupted click is never silently retried.
      if(!save()||!valid(token))return;
      env.clickSend();
      if(!valid(token))return;
      a.clickCommitted=true;state.draft=null;
      const entry=recordSent(a),after=env.snapshot();lastSnapshot=after;
      a.busySeen=after.control==='busy'||(after.busyEpoch||0)>a.baselineBusyEpoch;
      a.inputCleared=!!after.composerEmpty;
      if(state.sentDraft?.attemptId===a.id)state.sentDraft.accepted=a.inputCleared||a.busySeen;
      state.status=`已发送 ${state.done}/${state.queue.length}，等待回复`;
      state.diagnostic=a.busySeen?'已看到停止方块，等待按钮恢复。':'已点击发送，等待按钮变化。';
      if(save()&&entry)env.onComplete?.(entry);
    }
    function settle(manual=false) {
      const a=state.attempt;if(!a||!a.counted)return;
      state.settled++;state.attempt=null;
      // The next draft may already have been prepared to reveal an unknown
      // empty-composer button. Reuse it; never append or send it twice.
      if(!state.draft||state.draft.index!==state.next)state.draft=null;
      state.error='';state.diagnostic=manual?'已由你确认本条结束。':'按钮已恢复空闲，准备下一条。';
      if(state.next>=state.queue.length){allowFinalCleanup();state.draft=null;state.phase='done';state.running=false;
        state.status=`本批次已结束 · 已发送 ${state.done}/${state.queue.length}`;save();releaseLease();}
      else {
        // 每条回复结束后独立随机抽取一次；同一条的倒计时固定，不会反复重抽。
        const delay=Math.max(0,Math.min(600000,Number(env.randomIntervalMs?.()??cfg.cooldown)||0));
        state.phase='cooldown';state.intervalDelayMs=delay;state.notBefore=clock()+delay;
        state.status=delay?`随机间隔 ${Math.ceil(delay/1000)} 秒，之后发送下一条`:'等待下一条发送';
        state.diagnostic=`本次间隔 ${Math.round(delay/1000)} 秒。按钮恢复可用后才会发送。`;
        save();
      }
    }
    async function observe(snapshot,token) {
      const a=state.attempt;if(!a)return;
      if(checkError(snapshot))return;
      if(!a.clickCommitted){halt('上次发送是否成功尚未确认，已停止自动重发。');return;}
      if(clock()>a.deadline){halt('等待按钮恢复超时，已停止自动续发；本条不会自动重发。');return;}
      if((snapshot.busyEpoch||0)>a.baselineBusyEpoch) {
        a.busySeen=true;a.baselineBusyEpoch=snapshot.busyEpoch;resetIdle();
      }
      a.inputCleared=a.inputCleared||!!snapshot.composerEmpty;
      if(state.sentDraft?.attemptId===a.id)state.sentDraft.accepted ||= a.inputCleared||a.busySeen||snapshot.control==='busy'||snapshot.busy===true;
      if(snapshot.control==='busy'||snapshot.busy){a.busySeen=true;resetIdle();
        if(state.draft)state.draft.deadline=clock()+cfg.sendReadyTimeout;
        state.status=`已发送 ${state.done}/${state.queue.length} · 等待第 ${a.index+1} 条回复`;
        state.diagnostic='按钮为停止方块，继续等待。';save();return;}
      const cleanup=cleanupSentDraft(snapshot);
      if(cleanup.cleared){snapshot=env.snapshot();a.inputCleared ||= !!snapshot.composerEmpty;}
      const positive=positiveIdle(snapshot),emptyCandidate=readyForDraft(snapshot)&&!textKey(env.text());
      if(state.draft&&state.draft.probeFor===a.id&&(!ownedComposerText(state.draft)||textKey(env.text())!==textKey(state.draft.text))) {
        if(!textKey(env.text())){state.draft=null;resetIdle(a);state.status='等待当前输入框恢复';save();return;}
        halt('下一条草稿被改动，已停止自动续发。');return;
      }
      if(!a.inputCleared||(!positive&&!emptyCandidate)) {
        resetIdle();state.status=!a.inputCleared?'等待网页接收已发送提示词':state.draft?'下一条已填入，等待发送箭头':'等待输入框就绪';
        state.diagnostic=!a.inputCleared?'输入框尚未清空，不会再次点击发送。':'尚未找到可发送的箭头，不会点击未知按钮。';
        if(state.draft&&clock()>state.draft.deadline){halt('下一条已填入，但发送箭头一直未就绪。请复制检测信息检查按钮。');return;}
        save();return;
      }
      const time=clock();
      if(a.lastSample&&time-a.lastSample>cfg.maxSampleGap)resetIdle();
      a.lastSample=time;if(!a.idleSince)a.idleSince=time;a.idleSamples++;
      // For a final unknown empty button there is no further send to perform;
      // keep the longer quiet window instead of entering a dummy extra prompt.
      const willNavigate=state.newChatAt10&&state.inChat>=cfg.chatLimit&&state.next<state.queue.length;
      const stable=!positive&&(state.next>=state.queue.length||willNavigate)?cfg.unseenStable:a.busySeen?cfg.idleStable:cfg.unseenStable;
      const remaining=Math.max(0,stable-(time-a.idleSince),cfg.minimum-(time-a.clickedAt));
      state.status=`${positive?'按钮已空闲':'输入框已恢复'} · ${Math.ceil(remaining/1000)} 秒后${state.next>=state.queue.length?'结束本批次':'继续'}`;
      state.diagnostic=`已发送 ${state.done}/${state.queue.length} · ${snapshot.control==='idle'?'空输入框的语音入口':snapshot.control==='send'?'发送箭头':'空输入框，先准备草稿再确认发送箭头'} · ${a.busySeen?'已观察到生成状态':'输入框已清空，延长确认空闲时间'}`;
      if(remaining<=0&&a.idleSamples>=2) {
        if(!positive&&state.next<state.queue.length&&!willNavigate) {
          if(snapshot.attachments){halt('输入框里出现附件，已停止自动续发。');return;}
          if(!await prepareDraft(state.queue[state.next],state.next,token,a.id))return;
          if(!valid(token))return;
          resetIdle(a);state.status='下一条已填入，确认发送按钮';save();
        } else settle();
      } else save();
    }
    function beginNavigation() {
      clearOwnedDraft(state);state.draft=null;state.sentDraft=null;
      state.phase='navigating';state.nav={target:env.home()||state.homeUrl,startedAt:clock(),readySince:0};
      state.status='本轮已发送 10 条，正在新建聊天';state.diagnostic='等待新聊天输入框就绪。';
      if(save())env.navigate(state.nav.target);
    }
    function observeNavigation(snapshot) {
      if(clock()-state.nav.startedAt>cfg.navigationTimeout){halt('自动新建聊天超时。可清空后在当前聊天重新开始。');return;}
      if(checkError(snapshot))return;
      if(pathKey(env.path())!==pathKey(state.nav.target)||!readyForDraft(snapshot)||textKey(env.text())) {
        state.nav.readySince=0;save();return;
      }
      if(!state.nav.readySince){state.nav.readySince=clock();save();return;}
      if(clock()-state.nav.readySince<cfg.routeStable)return;
      state.inChat=0;state.chatKey='';state.chatPath=env.path();state.nav=null;
      state.phase='ready';state.status='新聊天已就绪';save();
    }
    async function tick() {
      if(ticking)return;
      syncExternal();
      if(!state.running||!locked){
        if(!state.running&&state.phase==='done'&&state.sentDraft&&ownState()){const result=cleanupSentDraft();if(result.changed)save();}
        return;
      }
      const token=epoch;ticking=true;
      try {
        if(!valid(token))return;
        const snapshot=env.snapshot();lastSnapshot=snapshot;
        if(state.phase==='navigating'){observeNavigation(snapshot);return;}
        if(state.attempt){await observe(snapshot,token);return;}
        if(state.phase==='cooldown'&&clock()<state.notBefore){
          const left=Math.max(0,Math.ceil((state.notBefore-clock())/1000));
          state.status=`随机间隔剩余 ${left} 秒`;
          state.diagnostic=`本次随机抽取 ${Math.round((state.intervalDelayMs||0)/1000)} 秒，等待下一条发送。`;
          save();return;
        }
        if(state.newChatAt10&&state.inChat>=cfg.chatLimit&&state.next<state.queue.length){beginNavigation();return;}
        await submit(snapshot,token);
      } catch(error) {
        if(valid(token))halt(error.message||String(error));
      } finally {ticking=false;}
    }
    function manualDone() {
      const disk=stored();state=disk;
      if(!state.attempt)throw new Error('当前没有等待中的请求。');
      if(env.snapshot().busy)throw new Error('按钮仍为停止方块，请等网页回复结束。');
      const next=copy(state);next.attempt.clickCommitted=true;state=next;
      if(next.sentDraft?.attemptId===next.attempt.id){next.sentDraft.accepted=true;bindSentDraftRoute(next.sentDraft);}
      const entry=recordSent(next.attempt);next.settled++;next.attempt=null;
      if(!next.draft||next.draft.index!==next.next)next.draft=null;
      next.phase=next.next>=next.queue.length?'done':'cooldown';
      if(next.phase==='done'){allowFinalCleanup();next.draft=null;}else cleanupSentDraft();
      next.intervalDelayMs=next.phase==='cooldown' ? Math.max(0,Math.min(600000,Number(env.randomIntervalMs?.()??cfg.cooldown)||0)) : 0;
      next.notBefore=clock()+next.intervalDelayMs;
      next.error='';next.diagnostic='已由你确认本条结束；计数不会重复增加。';
      next.status=next.phase==='done'?`本批次已结束 · 已发送 ${next.done}/${next.queue.length}`:'已确认本条结束，点继续发送下一条';
      // Publish the final confirmation in the control snapshot too, so stale RUN
      // writes cannot resurrect this attempt. This action never starts the queue.
      writeControl(next,'stop');if(entry)env.onComplete?.(entry);
    }
    function bootstrap() {
      state=stored();notice='';
      // Recover history if the page closed after saving the counter but before
      // the history callback. The caller deduplicates by attemptId.
      for(const entry of state.ledger)env.onComplete?.(entry);
      const auto=state.running&&state.phase==='navigating'&&state.ownerTab===env.tabId&&
        pathKey(env.path())===pathKey(state.nav?.target)&&clock()-state.nav.startedAt<cfg.navigationTimeout;
      if(state.running&&!locked){state.running=false;notice=auto?'正在继续自动换聊。':'任务已保存。点继续可恢复等待；清空可在当前聊天重开。';}
      emit();return auto;
    }
    function diagnostics() {
      const snapshot=env.snapshot(),a=state.attempt;
      return {engine:'0.6.3',mode:'current-composer',chatChangeDetection:false,phase:state.phase,running:state.running,
        sentDraftCleanup:state.sentDraft?{accepted:state.sentDraft.accepted,attempts:state.sentDraft.clearAttempts||0,until:state.sentDraft.cleanupUntil||0}:null,
        sent:state.done,total:state.queue.length,settled:state.settled,owned:locked&&ownState(),randomDelaySeconds:Math.round((state.intervalDelayMs||0)/1000),
        status:state.status,diagnostic:state.diagnostic,error:state.error,
        draft:state.draft?{index:state.draft.index+1,waitingArrow:true,
          ageSeconds:Math.floor((clock()-state.draft.createdAt)/1000)}:null,
        attempt:a?{index:a.index+1,clicked:a.clickCommitted,counted:a.counted,
          ageSeconds:Math.floor((clock()-a.clickedAt)/1000),stopSeen:a.busySeen,inputCleared:a.inputCleared,
          idleSeconds:a.idleSince?Math.floor((clock()-a.idleSince)/1000):0}:null,
        page:{control:snapshot.control,enabled:snapshot.controlEnabled,label:snapshot.controlLabel||'',
          testId:snapshot.controlTestId||'',composer:snapshot.composerPresent,editable:snapshot.composerEditable,empty:snapshot.composerEmpty,
          busyEpoch:snapshot.busyEpoch,attachments:snapshot.attachments,limit:snapshot.limit}};
    }
    return {get state(){return state;},create,clear,start,pause,tick,manualDone,bootstrap,syncExternal,diagnostics,userEdit,
      userSend:()=>pause('检测到手动发送，自动队列已停止，避免同时发送。',false,true),
      release:()=>{epoch++;releaseLease();}};
  }

  function projectHome() {
    const m=location.pathname.match(/^\/g\/g-p-[^/]+/);
    return m ? location.origin+m[0]+'/project' : null;
  }
  function isChat() {return /\/(?:c|chat)\/[^/]+/.test(location.pathname);}
  function isLanding() {return !isChat() && (location.pathname==='/' || /^\/g\/g-p-[^/]+(?:\/project)?\/?$/.test(location.pathname));}
  function makeBatch() {
    if(studioEnabled())ensureReferenceSourceReady();
    if (run.running) throw new Error('请先停止当前批次。');
    if (run.queue.length && (run.attempt||run.next<run.queue.length) && !confirm('替换当前队列并从 0 开始？词库和历史记录会保留。')) return false;
    const cached=studioEnabled()&&view.studioPreview?.length===Number(lib.selection.quantity)&&view.studioPreviewKey===studioPreviewKey()?view.studioPreview:null;
    const jobs=cached?clone(cached):generateQueue(Number(lib.selection.quantity));runner.create(jobs,lib.selection);render();return true;
  }
  function runMain() {
    if (!runner) return;
    if (!run.queue.length || (run.phase==='done'&&!run.attempt)) {if (!makeBatch()) return;}
    start();
  }
  function start() {
    runner.start().then(()=>{render();scheduleTick();}).catch(error=>{render();alert(error?.message||String(error));});
  }
  function pause() {runner.pause();render();}
  function clearQueue() {
    if (!confirm('清空当前队列和进度，从 0 重新开始？已生成的图片、词库和历史记录会保留。')) return;
    runner.clear();render();
  }
  function manualDone() {
    if (!run.attempt) throw new Error('当前没有等待中的请求。');
    if (confirm('确认本条已经发出且网页回复结束？已计数的请求不会重复加一；确认后点继续可发送下一条。')) {runner.manualDone();render();scheduleTick();}
  }
  function resolveTabId() {
    return new Promise(resolve=>{
      let settled=false;
      const finish=id=>{if(settled)return;settled=true;clearTimeout(timer);resolve(id);};
      const fallback=()=>{startupNotice='标签页信息暂不可用，已使用本页独立身份；刷新后请手动继续未完成的任务。';finish(uid('tab-local'));};
      const timer=setTimeout(fallback,1800);
      try{
        if(typeof GM_getTab!=='function'||typeof GM_saveTab!=='function'){fallback();return;}
        GM_getTab(tab=>{
          if(settled)return;
          try{
            if(!tab||typeof tab!=='object'||Array.isArray(tab))throw new Error('标签页信息为空。');
            if(typeof tab.shobuArtTabId!=='string'||!tab.shobuArtTabId.trim()){
              tab.shobuArtTabId=uid('tab');GM_saveTab(tab);
            }
            finish(tab.shobuArtTabId);
          }catch{fallback();}
        });
      }catch{fallback();}
    });
  }
  let leaseRelease=null;
  function acquireLease(nonce) {
    if (leaseRelease) return Promise.resolve(true);
    if (!navigator.locks?.request) return Promise.reject(new Error('当前环境无法建立单标签页任务锁。请在 Chrome 的 ChatGPT 正常网页中运行。'));
    return new Promise((resolve,reject)=>{
      // A cancelled/frozen old tab must not prevent an explicitly cleared new task.
      // The independent CONTROL nonce invalidates its delayed callbacks before a click.
      navigator.locks.request('shobu-art-factory-v060-'+nonce,{ifAvailable:true},lock=>{
        if (!lock) {resolve(false);return;}
        return new Promise(release=>{leaseRelease=release;resolve(true);});
      }).catch(reject);
    });
  }
  function releaseLease() {const release=leaseRelease;leaseRelease=null;if(release)release();}
  let composerWriteDepth=0,composerEditRevision=0,composerNavigationRevision=0;
  function writeComposer(text) {
    const input=page.editor();
    if(!input)throw new Error('找不到输入框。');
    if(page.read().composerEditable===false)throw new Error('当前输入框不可编辑。');
    composerWriteDepth++;
    try {
      input.focus();
      if(input.tagName==='TEXTAREA') {
        const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')?.set;
        if(!setter)throw new Error('无法填写输入框。');
        setter.call(input,text);input.dispatchEvent(new Event('input',{bubbles:true}));
        return;
      }
      const selection=window.getSelection(),range=document.createRange();
      if(!selection)throw new Error('无法把光标放入输入框。');
      // Replace the selected editor contents. Appending can duplicate a restored draft.
      range.selectNodeContents(input);selection.removeAllRanges();selection.addRange(range);
      let emitted=false;
      const observeInput=()=>{emitted=true;};
      input.addEventListener('input',observeInput,true);
      try {
        if(text==='') {
          if(!String(page.composerText()||'').replace(/[\s\u200b-\u200d\ufeff]/g,''))return;
          document.execCommand('delete',false);
          if(String(page.composerText()||'').replace(/[\s\u200b-\u200d\ufeff]/g,''))throw new Error('无法清空当前聊天输入框。');
        }else if(!document.execCommand('insertText',false,text))throw new Error('无法填写提示词。');
        // Native editing normally emits input itself. Notify once only if it did not.
        if(!emitted)input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:text?'insertText':'deleteContentBackward',data:text||null}));
      }finally{input.removeEventListener('input',observeInput,true);}
    }finally{composerWriteDepth--;}
  }
  function trackComposerEdit(event) {
    if(!event?.isTrusted||composerWriteDepth||!page)return;
    if(root&&event.composedPath?.().includes(root))return;
    const input=page.editor(),target=event.target;
    if(!input||!target||(target!==input&&!input.contains(target)&&!event.composedPath?.().includes(input)))return;
    composerEditRevision++;
    runner?.userEdit?.();
  }
  function trackComposerNavigation(event) {
    if(!event?.isTrusted||composerWriteDepth||event.defaultPrevented||event.button>0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    if(root&&event.composedPath?.().includes(root))return;
    const link=event.target?.closest?.('a[href]');if(!link||link.target==='_blank'||link.hasAttribute?.('download'))return;
    try {
      const destination=new URL(link.getAttribute('href'),location.href);
      if(destination.origin!==location.origin||destination.pathname!==location.pathname)composerNavigationRevision++;
    }catch{}
  }

  let tickQueued=false,lastTickTime=0;
  function scheduleTick() {
    if (tickQueued || !runner || !startupReady) return;
    tickQueued=true;
    setTimeout(()=>{tickQueued=false;if(!runner||!startupReady)return;lastTickTime=Date.now();runner.tick();},Math.max(40,350-(Date.now()-lastTickTime)));
  }
  function trackUserActions() {
    for(const type of ['beforeinput','input','paste','cut','drop','compositionstart'])document.addEventListener(type,trackComposerEdit,true);
    document.addEventListener('click',trackComposerNavigation,true);
    document.addEventListener('click',event=>{
      if (!event.isTrusted || !runner || !(run.running||run.sentDraft||run.draft) || event.composedPath().includes(root)) return;
      const target=event.target instanceof Element?event.target:null;
      const button=target?.closest('button');
      if (button && button===page.sendButton()) {runner.userSend();return;}
    },true);
    document.addEventListener('keydown',event=>{
      if (!event.isTrusted || !runner || !(run.running||run.sentDraft||run.draft) || event.key!=='Enter' || event.shiftKey || event.isComposing) return;
      const input=page.editor();
      if (input && (event.target===input || input.contains(event.target))) runner.userSend();
    },true);
    // History changes only wake the runner. They never stop or rebind a batch.
    window.addEventListener('popstate',()=>{composerNavigationRevision++;scheduleTick();});
    window.addEventListener('hashchange',scheduleTick);
    document.addEventListener('visibilitychange',scheduleTick);
    window.addEventListener('pagehide',()=>runner.release());
    window.addEventListener('pageshow',event=>{
      if (event.persisted) {runner.bootstrap();render();}
    });
    page.setActivityCallback(scheduleTick);
    if(typeof GM_addValueChangeListener==='function') {
      GM_addValueChangeListener(CONTROL_KEY,(_key,_old,_next,remote)=>{
        if(remote){runner.syncExternal();render();scheduleTick();}
      });
    }
  }
  function mountInterface() {
    const existing=document.querySelector('#'+HOST_ID);
    if(existing&&existing!==root){
      // A live entry owns the page. A marked but empty host is an interrupted
      // older startup, so its stale state flag must not block recovery.
      if(existing.shadowRoot?.querySelector('.dock')){
        console.warn('[菖蒲] 已有美术工坊实例。请只启用一份脚本并刷新。');return false;
      }
      existing.remove(); // Recover an empty host left by an interrupted older startup.
    }
    if(!root){
      root=document.createElement('div');root.id=HOST_ID;root.dataset.version=VERSION;root.dataset.shobuState='mounting';
      shadow=root.attachShadow({mode:'open'});
      shadow.addEventListener('click',onClick);shadow.addEventListener('change',onChange);shadow.addEventListener('input',onInput);shadow.addEventListener('submit',onSubmit);shadow.addEventListener('toggle',onStudioToggle,true);shadow.addEventListener('dragover',onReferenceFolderDragOver,true);shadow.addEventListener('drop',onReferenceFolderDrop,true);
      root.addEventListener('shobu-open',openInterface);
    }
    for(const [name,value] of Object.entries({position:'fixed',inset:'0','z-index':'2147483646',display:'block',visibility:'visible','pointer-events':'none',isolation:'isolate'}))root.style.setProperty(name,value,'important');
    if(!root.isConnected)(document.body||document.documentElement).appendChild(root);
    if(!shadow.querySelector('.dock'))renderRecoveryDock();
    return true;
  }
  // Built with DOM APIs so a failure in the full template cannot erase the entry.
  function renderRecoveryDock(message=''){
    if(!shadow)return;
    const dock=document.createElement('div');dock.className='dock';dock.dataset.shobuRecovery='1';
    const style=(node,values)=>{for(const [key,value] of Object.entries(values))node.style.setProperty(key,value,'important');};
    style(dock,{position:'fixed',right:'18px',bottom:'18px','z-index':'2147483647',display:'flex','align-items':'center',gap:'8px','flex-wrap':'wrap','max-width':'min(460px,calc(100vw - 36px))',padding:'10px',background:'#f4f9fd',color:'#20384f',border:'1px solid #bdd5e6','border-radius':'12px','box-shadow':'0 5px 20px #193d5926','pointer-events':'auto',visibility:'visible',font:'13px/1.5 system-ui,-apple-system,"Microsoft YaHei",sans-serif'});
    const makeButton=(label,handler)=>{
      const node=document.createElement('button');node.type='button';node.textContent=label;
      style(node,{display:'inline-block',padding:'7px 10px',background:'#2674b8',color:'#fff',border:'0','border-radius':'8px',cursor:'pointer',font:'inherit','pointer-events':'auto'});
      node.addEventListener('click',event=>{event.stopPropagation();handler();});dock.appendChild(node);return node;
    };
    makeButton('✦ 菖蒲美术 · 打开 / 重试',openInterface);
    if(startupReady&&runner)makeButton('停止',()=>{try{pause();}catch(error){renderRecoveryDock(error.message||String(error));}});
    const note=document.createElement('span');note.textContent=message?'面板显示遇到问题，请点击重试。':'正在初始化…';note.title=message;
    style(note,{'font-size':'12px',color:'#4c6b82','overflow-wrap':'anywhere'});dock.appendChild(note);
    shadow.replaceChildren(dock);
  }
  function openInterface(){
    if(!mountInterface()){
      document.querySelector('#'+HOST_ID)?.dispatchEvent(new Event('shobu-open'));return;
    }
    view.open=true;
    if(!startupReady&&!startupInitializing){void initialize();return;}
    render();
  }
  function installRecovery(){
    if(recoveryInstalled)return;recoveryInstalled=true;
    if(typeof GM_registerMenuCommand==='function'){
      try{GM_registerMenuCommand('打开 / 恢复菖蒲美术面板',openInterface);}catch(error){console.warn('[菖蒲] 菜单入口注册失败。',error);}
    }
    window.addEventListener('keydown',event=>{
      if(event.altKey&&event.shiftKey&&!event.ctrlKey&&!event.metaKey&&event.code==='KeyS'){
        event.preventDefault();openInterface();
      }
    });
    window.addEventListener('resize',applyUiZoom);
    // Installed before asynchronous startup, so a failed task cannot disable recovery.
    setInterval(()=>{
      const missing=!root?.isConnected||!shadow?.querySelector('.dock');
      if(mountInterface()&&missing)render();
    },1500);
  }
  function validStartupRun(state){
    if(!state||!Array.isArray(state.queue)||!Array.isArray(state.ledger))return false;
    if(!state.queue.every(job=>job&&typeof job.prompt==='string'&&job.prompt.trim()))return false;
    if(!state.ledger.every(entry=>entry&&typeof entry.attemptId==='string'&&typeof entry.prompt==='string'))return false;
    if(!['revision','next','done','settled','inChat'].every(key=>Number.isSafeInteger(state[key])&&state[key]>=0))return false;
    if(state.next>state.queue.length||state.done>state.queue.length)return false;
    if(state.attempt!=null&&(!state.attempt||typeof state.attempt!=='object'||!Number.isInteger(state.attempt.index)||state.attempt.index<0||state.attempt.index>=state.queue.length))return false;
    if(state.phase==='navigating'&&(!state.nav||typeof state.nav.target!=='string'||!Number.isFinite(state.nav.startedAt)))return false;
    return true;
  }
  function renderStartupNotice(){
    const issue=startupError||startupStorageIssue;
    if(issue)return `<div class="startup-notice startup-error"><div><strong>自动任务暂不可运行</strong><br>${esc(issue)}</div><div class="buttons">${button('startup-retry','重试初始化','',startupInitializing?'disabled':'')}${startupCorruptRun&&runner?button('startup-clear','清空异常任务','warn',startupInitializing?'disabled':''):''}</div></div>`;
    if(startupNotice)return `<div class="startup-notice">${esc(startupNotice)}</div>`;
    return '';
  }
  async function clearStartupQueue(){
    if(startupInitializing||!startupCorruptRun||!runner||!runnerEnv)return;
    if(!confirm('清空异常的自动任务和进度后重新初始化？词库、历史记录和参考图片保留；原任务数据会另存为恢复备份。'))return;
    try{
      const control=read(CONTROL_KEY,null),original=read(control?.nonce?RUN_KEY+':'+control.nonce:RUN_KEY,null);
      store('shobu_v101_last_recovery',{savedAt:new Date().toISOString(),control,run:original});
      runner.release();
      // Only normalize the revision used by the explicit clear operation; no queued work is resumed.
      const previous={...runner.state,revision:Number.isSafeInteger(runner.state.revision)&&runner.state.revision>=0?runner.state.revision:0};
      const recovery=createArtRunner({...runnerEnv,load:()=>previous,loadControl:()=>control?.nonce?{...control,snapshot:previous}:null});
      recovery.clear();runner=recovery;startupCorruptRun=false;startupError='';
      await initialize();
    }catch(error){startupError='清空失败，原任务未自动恢复：'+(error.message||String(error));render();}
  }
  async function initialize() {
    if(startupInitializing||startupReady)return;
    if(!mountInterface())return;
    installRecovery();startupInitializing=true;startupError='';startupNotice='';root.dataset.shobuState='mounting';
    run.status='正在初始化';
    try{
      if(!render())throw new Error('面板显示失败：'+(interfaceRenderIssue||'请点击右下角重试。'));
      void restoreLocalReferenceFolder();
      if(startupStorageIssue){if(upgradeBackupFailed)preservePhotoUpgradeLibrary(read(LIB_KEY,null));store(LIB_KEY,lib);upgradeBackupFailed=false;startupStorageIssue='';}
      const tabId=await resolveTabId();
      page?.disconnect();runner?.release();page=createPageAdapter();
    runner=createArtRunner(runnerEnv={
      // Each cancellation generation has its own state slot. A delayed old tab
      // cannot overwrite the progress of a new batch, even across GM storage races.
      load:nonce=>read(nonce?RUN_KEY+':'+nonce:RUN_KEY,null),
      persist:value=>store(RUN_KEY+':'+value.controlNonce,value),
      loadControl:()=>read(CONTROL_KEY,null),persistControl:value=>{
        const previous=read(CONTROL_KEY,null);store(CONTROL_KEY,value);
        if(previous?.nonce&&previous.nonce!==value.nonce&&typeof GM_deleteValue==='function') {
          GM_deleteValue(RUN_KEY+':'+previous.nonce);
        }
      },
      tabId,instanceId:uid('page'),snapshot:()=>page.read(),path:()=>location.pathname,href:()=>location.href,
      home:()=>projectHome()||location.origin+'/',isLanding,visible:()=>document.visibilityState!=='hidden',
      fill:writeComposer,clearDraft:()=>writeComposer(''),text:()=>page.composerText(),composerRevision:()=>composerEditRevision,navigationRevision:()=>composerNavigationRevision,randomIntervalMs:drawIntervalMs,
      canSend:()=>!!page.sendButton(),clickSend:()=>{
        const send=page.sendButton();if(!send)throw new Error('发送按钮突然消失，提交情况不明。请人工核对本条。');composerWriteDepth++;try{send.click();}finally{composerWriteDepth--;}
      },sleep:wait,navigate:url=>location.assign(url),acquire:acquireLease,release:releaseLease,
      onChange:(state,notice)=>{run=state;runNotice=notice||'';updateStatus();},onComplete:addHistory
    });
      if(!validStartupRun(runner.state)){
        startupCorruptRun=true;throw new Error('保存的任务数据不完整。可重试，或清空异常任务后重新创建批次。');
      }
      startupCorruptRun=false;
      const resumeNavigation=runner.bootstrap();startupReady=true;root.dataset.shobuState='ready';
      if(!trackingInstalled){trackUserActions();trackingInstalled=true;}else page.setActivityCallback(scheduleTick);
      if(runnerTimer===null)runnerTimer=setInterval(scheduleTick,1000);
      render();
      if(resumeNavigation)start();
    }catch(error){
      startupReady=false;startupError=error.message||String(error);root.dataset.shobuState='error';
      run={...run,queue:Array.isArray(run.queue)?run.queue:[],running:false,status:'初始化未完成',error:startupError};
      console.warn('[菖蒲] 初始化受阻，已保留面板和本机数据。',error);render();
    }finally{startupInitializing=false;if(shadow)render();}
  }



  const CSS=`
    :host{all:initial;color-scheme:light;font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif;}
    *{box-sizing:border-box}
    .dock,.overlay,.preview-overlay{pointer-events:auto}
    .startup-notice{margin:10px 15px 0;padding:10px 12px;border:1px solid #cbddeb;border-radius:10px;background:#eef6fc;color:#35536d;font-size:12px;line-height:1.6;flex:0 0 auto}
    .startup-error{background:#fff2ec;border-color:#efcbb9;color:#894d34}
    .startup-notice .buttons{margin-top:7px}
    button,input,select,textarea{font:inherit}
    button{cursor:pointer;border:1px solid #c9d7e4;background:#f1f6fb;color:#20384f;border-radius:9px;padding:8px 13px;font-size:13px}
    button:hover{background:#e6eff9}button:disabled{opacity:.45;cursor:not-allowed}
    button.primary{background:#2674b8;color:white;border-color:#2674b8;font-weight:650}button.primary:hover{background:#195f9c}
    button.warn{background:#fef4f4;color:#ae4747;border-color:#f5d4d4}
    input:not([type="checkbox"]):not([type="radio"]),select,textarea{border:1px solid #cad9e7;border-radius:9px;background:white;color:#21384e;padding:9px;font-size:13px;width:100%;outline:none}
    input:focus,select:focus,textarea:focus{border-color:#4389c9;box-shadow:0 0 0 2px #4389c924}
    textarea{min-height:135px;resize:vertical;line-height:1.65}
    label{font-size:12px;color:#47637c;display:block;margin-bottom:5px}
    .dock{position:fixed;right:18px;bottom:18px;z-index:2147482997;background:#eef6ff;color:#17334b;border:1px solid #b9d0e5;border-radius:18px;box-shadow:0 10px 30px #0003;display:flex;align-items:center;gap:8px;padding:7px;max-width:calc(100vw - 25px)}
    .dock-main{border:none;background:transparent;padding:6px 9px;font-weight:650;white-space:nowrap}
    .dock-small{font-size:11px;color:#58748d;white-space:nowrap}
    .dock .smallbtn{padding:5px 8px;font-size:11px}
    .dock{flex-wrap:wrap;justify-content:flex-end;max-width:min(380px,calc(100vw - 24px));right:12px;bottom:12px}
    .dock-main{min-width:0;overflow:hidden;text-overflow:ellipsis;flex:1 1 auto}
    .dock-small{flex-shrink:0}.dock-stop{flex:0 0 auto;color:#a13232;border-color:#e9b6b6}
    .dock-state{font-size:11px;white-space:nowrap;color:#617489;flex-shrink:0}
    .dock-state[data-running="yes"]{color:#16784b}
    .dock button:disabled{opacity:.5;cursor:default}
    @media(max-width:600px){.dock .dock-small{display:inline}.dock-main .small{display:none}}

    .overlay{position:fixed;inset:0;z-index:2147483000;background:#09182b9d;display:flex;justify-content:center;align-items:center;padding:18px;font:13px/1.6 system-ui,sans-serif}
    .window{width:min(720px,96vw);height:min(78vh,730px);background:#f7fbff;border-radius:18px;box-shadow:0 16px 60px #0006;display:flex;flex-direction:column;overflow:hidden;color:#183652}
    .header{background:#e0effb;padding:13px 17px;display:flex;align-items:center;justify-content:space-between;gap:8px}
    .header-title{font-size:16px;font-weight:750}.small{font-size:11px;color:#71869b}
    .nav{display:flex;gap:5px;padding:9px 15px;background:#f1f7fc;border-bottom:1px solid #d7e6f1;flex-wrap:wrap}
    .nav .active{color:white;background:#286faf;border-color:#286faf}
    .body{flex:1;overflow:auto;padding:16px}
    .panel{background:#fff;border:1px solid #d7e4ed;border-radius:12px;padding:14px;margin-bottom:13px}
    .panel h3{margin:0 0 12px;font-size:14px;font-weight:700}
    .grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.grid3{display:grid;grid-template-columns:1fr 1fr 110px;gap:12px}
    .field{min-width:0}.span2{grid-column:span 2}.full{grid-column:1/-1}
    .check{display:inline-flex;align-items:center;gap:7px;font-size:13px;color:#2c485f;margin:6px 0}
    .check input{width:auto}
    .row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
    .buttons{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:12px}
    .hint{font-size:12px;color:#628099;margin:7px 0;line-height:1.6}
    .callout{background:#fef6e7;border:1px solid #eed9b7;color:#86602b;border-radius:10px;padding:9px 11px;font-size:12px;line-height:1.55}
    .error{background:#fff0f0;border:1px solid #f6cdcd;color:#aa3535;border-radius:10px;padding:8px 10px;font-size:12px}
    .preview{background:#f0f6fc;border-radius:9px;padding:11px;font-size:12px;white-space:pre-wrap;word-break:break-word;max-height:240px;overflow:auto;line-height:1.7}
    .item{border:1px solid #dae5ee;border-radius:11px;padding:10px 11px;display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0;background:white}
    .item-title{font-size:13px;font-weight:680}.item-desc{font-size:11px;color:#6c8297;margin-top:3px;max-width:420px}
    .item-actions{display:flex;gap:6px;flex-wrap:wrap}.item-actions button{font-size:11px;padding:5px 8px}
    .tag{font-size:10px;background:#ecf3fa;border-radius:6px;padding:3px 6px;color:#51728c}
    details{margin:7px 0}summary{cursor:pointer;color:#2e6591}
    .right{margin-left:auto}.divider{border-top:1px solid #e4ecf3;margin:14px 0}
    /* 生成页：默认页面不需要反复上下滚动（小屏幕仍允许滚动） */
    .window{width:min(960px,97vw);height:min(94vh,840px)}
    .compact-window{height:auto;max-height:min(94vh,840px);min-height:0}
    .compact-window .build-body{flex:0 1 auto;min-height:0}
    .header{padding:9px 14px}.nav{padding:5px 14px}.nav button{padding:6px 10px}
    .build-body{padding:10px 12px;overflow-y:auto}
    .build-page{display:grid;grid-template-columns:minmax(0,1fr) 230px;gap:10px;align-items:start}
    .build-page > .panel{margin-bottom:0}
    .build-page > details.panel{grid-column:1/-1}
    .build-page .progress-compact{min-width:0}
    .build-page .progress-compact .row{gap:5px}
    .build-page .progress-compact .buttons{flex-wrap:wrap}
    .compact-fields.bg-fields{grid-template-columns:1fr 1fr minmax(0,1.6fr)}
    .build-page .panel{padding:10px 12px;margin-bottom:8px}
    .build-page h3{margin:0;font-size:13px}
    .build-page label{font-size:11px;margin:0 0 3px;color:#425c73}
    .build-page select,.build-page input:not([type="checkbox"]):not([type="radio"]){padding:6px 8px;height:32px;font-size:12px}
    .build-page textarea{font-size:12px;padding:7px 9px;line-height:1.4;min-height:45px;max-height:90px}
    .build-page button{padding:6px 10px;font-size:12px}
    .build-page .buttons{margin-top:7px}
    .build-topline{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px}
    .compact-fields{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1.1fr) 95px;gap:9px;margin-top:8px}
    .compact-fields.two{grid-template-columns:1fr 1fr}
    .compact-wide{grid-column:1/-1}
    .compact-flags{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:7px 0 0}
    .compact-flags .check{font-size:11px;margin:0}
    .compact-flags .check input{height:auto}
    .custom-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:8px 0 4px}
    .custom-head label{margin:0}
    .custom-head select{width:145px;height:29px}
    .progress-compact .hint{margin:2px 0;line-height:1.4;font-size:11px}
    .progress-compact .buttons{margin-top:5px}
    .progress-compact .error{font-size:11px;padding:5px 8px;margin:4px 0}
    .progress-compact .tag{padding:2px 5px}
    .var-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .var-grid textarea{min-height:68px;resize:vertical}
    .var-help{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0}
    .var-help button{padding:4px 8px;font-size:11px}
    .var-panel{border:1px solid #d6e6f3;border-radius:10px;padding:10px;background:#f8fbff;margin:10px 0}
    .build-hint{font-size:11px;color:#657d90}
    /* v0.6.4: 大小可调，预览独立窗口，分类式词库。 */
    .header-tools{display:flex;align-items:center;gap:10px;white-space:nowrap}
    .header-tools .zoom-label{display:flex;align-items:center;gap:6px;color:#42627e;font-size:12px}
    .header-tools select{min-width:92px;padding:6px 7px;border-radius:7px;background:#fff;border:1px solid #bdd1e1;font-size:12px}
    .window{width:min(1120px,96vw)}
    .window[data-layout="narrow"] .build-page{grid-template-columns:1fr}
    .window[data-layout="narrow"] .build-page>.panel{margin-bottom:8px}
    .dock-state[hidden]{display:none!important}
    .preview-overlay{position:fixed;inset:0;z-index:2147483006;background:#09182bb9;display:flex;align-items:center;justify-content:center;padding:12px;color:#183652;font:13px/1.6 system-ui,sans-serif}
    .preview-modal{width:min(900px,95vw);max-height:90vh;background:#f9fcff;border-radius:17px;box-shadow:0 25px 75px #0006;display:flex;flex-direction:column;overflow:hidden;border:1px solid #d7e6f1}
    .preview-title{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px;background:#e4f1fb}
    .preview-title strong{font-size:16px}
    .preview-scroll{flex:1;overflow:auto;padding:17px}
    .preview-text{margin:0;min-height:160px;white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.8 system-ui,sans-serif;color:#183652;background:white;border:1px solid #d8e7f2;border-radius:11px;padding:18px}
    .preview-footer{display:flex;justify-content:flex-end;gap:9px;padding:12px 18px;border-top:1px solid #e0eaf3}
    .library-nav{display:flex;flex-wrap:wrap;gap:7px;padding-bottom:12px;margin-bottom:12px;border-bottom:1px solid #dbe6ef}
    .library-nav button{padding:7px 13px;font-size:12px}
    .library-nav button.active{background:#2876b8;color:white;border-color:#2876b8}
    .library-roots{gap:6px;padding-bottom:9px;margin-bottom:7px}
    .library-roots button{padding:6px 10px}
    .library-subtabs{padding:0 0 7px;border-bottom:1px solid #dde9f2;margin-bottom:14px}
    .library-subtabs button.active{background:#2876b8;color:white;border-color:#2876b8}
    .interval-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;max-width:640px}
    .interval-grid input{font-size:16px;font-variant-numeric:tabular-nums}
    .interval-emphasis{font-size:20px;font-weight:700;color:#236fa9;margin:12px 0}
    @media(max-width:650px){.interval-grid{grid-template-columns:1fr}}
    .library-filter{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}
    .library-cats{display:flex;flex-wrap:wrap;gap:6px;margin:7px 0 12px}
    .library-cats button{font-size:11px;padding:5px 10px}
    .library-cats button.active{background:#2876b8;color:white;border-color:#2876b8}
    .library-search{flex:1;min-width:175px;max-width:320px;height:35px}
    @media(max-width:850px){.build-page{grid-template-columns:1fr}.build-page>.panel{margin-bottom:7px}}
    @media(max-width:600px){.compact-fields{grid-template-columns:1fr 1fr}.compact-fields .field:first-child{grid-column:1/-1}.var-grid{grid-template-columns:1fr}.custom-head{flex-wrap:wrap}}
    @media(max-width:600px){.grid2,.grid3{grid-template-columns:1fr}.span2{grid-column:auto}.window{height:90vh}.dock-small{display:none}.body{padding:10px}.item{align-items:start;flex-direction:column}}
  `;

  function renderInterval(){
    const c=intervalSettings;
    return `<div class="panel"><h3>随机间隔设置</h3>
      <p class="hint">每一张图片的回复结束、发送按钮恢复可用后，随机抽取一次间隔时间；倒计时期间不会发送下一条。第一张不等待此间隔。</p>
      <form data-form="interval">
        <div class="interval-grid">
          <div class="field"><label>最短等待（秒）</label><input name="minSeconds" type="number" min="0" max="600" step="1" required value="${c.minSeconds}"></div>
          <div class="field"><label>最长等待（秒）</label><input name="maxSeconds" type="number" min="0" max="600" step="1" required value="${c.maxSeconds}"></div>
        </div>
        <p class="interval-emphasis">当前随机范围：${esc(intervalSummary())}</p>
        <p class="hint">例如 3～9 秒表示每次随机等待 3、4、5、6、7、8 或 9 秒。允许 0～600 秒；最短时间不能大于最长时间。</p>
        <div class="buttons"><button type="submit" class="primary">保存间隔设置</button>${button('reset-interval','恢复默认（3～9 秒）')}</div>
      </form>
      <div class="divider"></div><h3>本批次状态</h3>
      <div class="hint" id="interval-run-info">${esc(run.status||'未开始')}</div>
      <p class="hint">设置保存后影响后续新抽取的间隔；正在倒计时的那一次会保持原来已经抽到的秒数。关闭面板不会停止等待。</p>
    </div>`;
  }

  function applyUiZoom(){
    if(!shadow)return;
    const factor=uiZoom/100;
    const availableWidth=Math.max(280,Math.floor((window.innerWidth-38)/factor));
    const availableHeight=Math.max(240,Math.floor((window.innerHeight-32)/factor));
    const windowPanel=$('.window',shadow);
    if(windowPanel){
      windowPanel.style.zoom=String(factor);
      const cssWidth=Math.min(1250,availableWidth);
      windowPanel.style.width=cssWidth+'px';
      windowPanel.style.maxHeight=availableHeight+'px';
      windowPanel.dataset.layout=cssWidth<920?'narrow':'wide';
      if(view.tab!=='build')windowPanel.style.height=Math.min(860,availableHeight)+'px';
    }
    for(const popup of $$('.preview-modal',shadow)){
      popup.style.zoom=String(factor);
      popup.style.width=Math.min(880,availableWidth)+'px';
      popup.style.maxHeight=availableHeight+'px';
    }
  }
  function updateStatus(){
    if(!shadow)return;
    const phase=$('#s-phase',shadow),numbers=$('#s-numbers',shadow),err=$('[data-error]',shadow),dock=$('.dock-small',shadow),dg=$('#s-diagnostic',shadow);
    if(phase)phase.textContent=run.status;
    const total=run.queue.length||lib.selection.quantity,big=$('#s-big',shadow),bar=$('#s-bar',shadow);
    if(big)big.innerHTML=`${Number(run.done)||0} <small>/ ${total}</small>`;
    if(bar)bar.style.width=Math.max(0,Math.min(100,total?100*run.done/total:0))+'%';
    const foot=$('.footer-line span',shadow);if(foot)foot.textContent='● '+(run.status||'待命');
    if(numbers)numbers.textContent=`已发送 ${run.done}/${total} 条 · 本轮 ${run.inChat}${run.newChatAt10!==false?'/10':''} · 待发送 ${Math.max(0,total-run.next)}`;
    if(dock)dock.textContent=!startupReady?(startupError?'初始化受阻':'正在初始化'):run.queue.length?`已发送 ${run.done}/${run.queue.length}`:'待命';
    if(err){err.style.display=run.error?'block':'none';err.textContent=run.error;}
    if(dg)dg.textContent=runNotice||run.diagnostic||'未开始';
    const intervalInfo=$('#interval-run-info',shadow);if(intervalInfo)intervalInfo.textContent=run.status||'未开始';
    const main=$('[data-act="run-main"]',shadow);if(main){main.disabled=!startupReady||!!run.running;main.textContent=!startupReady?(startupInitializing?'正在初始化':'暂不可运行'):run.running?'正在运行':run.queue.length&&run.phase!=='done'?'继续当前批次':'开始生成';}
    const manual=$('[data-act="manual-done"]',shadow);if(manual)manual.disabled=!startupReady||!run.attempt;
    const dockStop=$('.dock [data-act="stop"]',shadow);if(dockStop){dockStop.disabled=!startupReady||!run.queue.length||run.phase==='done';dockStop.title='停止自动续发，保留当前进度';}
    const badge=$('.dock-state',shadow);if(badge){
      const stateText=run.running?run.phase==='preparing'?'等待发送':run.phase==='waiting'?'等待回复':run.phase==='navigating'?'切换聊天':run.phase==='cooldown'?'准备下一条':'准备填写':run.phase==='done'?'已结束':run.queue.length?'已停止':'';
      badge.textContent=stateText;badge.hidden=!stateText;badge.dataset.running=run.running?'yes':'no';
    }
    const dockBox=$('.dock',shadow);if(dockBox)dockBox.title=run.status||'菖蒲美术工坊 · 三次元版';
  }
  async function copyDiagnostics(){
    const text=JSON.stringify(runner.diagnostics(),null,2);
    try{GM_setClipboard(text,'text');}catch{await navigator.clipboard.writeText(text);}
    alert('检测信息已复制，不包含提示词、图片内容或聊天地址。');
  }
  async function copy(s){try{GM_setClipboard(String(s),'text');}catch{await navigator.clipboard.writeText(String(s));}alert('提示词已复制。');}

  const extraCSS=`
    @media(max-width:650px){}


    .reference-page .row{align-items:flex-start;gap:12px;flex-wrap:wrap}.reference-page .row p{margin:5px 0}.reference-message{padding:9px 12px;border-radius:8px;background:#e6f3ed;color:#31694e}.reference-editor{display:grid;grid-template-columns:minmax(180px,270px) minmax(0,1fr);gap:20px;padding:18px;margin:16px 0;border:1px solid #cbdde9;border-radius:12px;background:#f7fbfe}.reference-editor-image img{display:block;width:100%;height:260px;object-fit:contain;border-radius:8px;background:repeating-conic-gradient(#e4ebf0 0% 25%,#fff 0% 50%) 50%/16px 16px}.reference-fields label{display:block;margin:0 0 10px}.reference-fields input,.reference-fields textarea{display:block;margin-top:4px;width:100%}.reference-fields textarea{min-height:80px;max-height:240px;resize:vertical}.reference-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:14px}.reference-card{min-width:0;border:1px solid #d5e3ed;border-radius:11px;background:white;overflow:hidden}.reference-thumb{display:block;border:0;border-radius:0;padding:0;width:100%;height:190px;background:repeating-conic-gradient(#edf2f5 0% 25%,#fff 0% 50%) 50%/16px 16px}.reference-thumb img{width:100%;height:100%;object-fit:contain}.reference-card-info{padding:11px}.reference-card-info strong{display:block;overflow-wrap:anywhere;line-height:1.5;margin-bottom:4px}.reference-card .buttons{gap:6px;flex-wrap:wrap}.reference-card button:not(.reference-thumb){padding:5px 8px;font-size:12px}.reference-note{font-size:12px;color:#5b7589;white-space:pre-wrap;overflow-wrap:anywhere;max-height:54px;overflow:hidden;margin:8px 0}.reference-search{max-width:410px;margin:15px 0}.reference-empty{text-align:center;color:#7990a1;padding:60px 15px;border:1px dashed #cadce8;border-radius:10px;margin-top:20px}.reference-preview .preview-scroll{padding:12px;display:flex;align-items:center;justify-content:center;background:#e7edf2}.reference-preview img{display:block;max-width:100%;max-height:67vh;object-fit:contain}.reference-card[hidden]{display:none!important}.window[data-layout="narrow"] .reference-editor{grid-template-columns:minmax(150px,220px) minmax(0,1fr)}
    .body{overflow-anchor:none}.reference-page .reference-toolbar{position:sticky;top:0;z-index:2;align-items:center;background:#fff;padding:10px 0;margin-top:-6px;border-bottom:1px solid #dce8f0}.reference-toolbar>button{flex-shrink:0}
    @media(max-width:650px){.reference-editor,.window[data-layout="narrow"] .reference-editor{grid-template-columns:1fr;padding:12px}.reference-editor-image img{height:210px}.reference-grid{grid-template-columns:repeat(auto-fill,minmax(160px,1fr))}.reference-thumb{height:160px}.reference-preview .preview-footer{flex-wrap:wrap}}
    :host{font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif;color-scheme:light}
    .window{width:min(1120px,96vw);border:1px solid #c4d6e2;background:#f5f9fc;border-radius:16px}
    .header{background:#e2eff7;padding:14px 18px}.brand{display:flex;gap:12px;align-items:center}.brand-icon{width:35px;height:35px;display:grid;place-items:center;border-radius:9px;background:#2878ad;color:white;font-size:25px}.header-title{font-size:19px;color:#18364d}.header-tools .zoom-label{margin:0}
    .nav{background:white;align-items:center;padding:6px 16px;gap:12px}.nav>button{border:0;border-radius:0;background:transparent;color:#617d91;padding:9px 4px;border-bottom:3px solid transparent}.nav>button.active{color:#2674a9;background:transparent;border-bottom-color:#2674a9;font-weight:700}
    .build-page{grid-template-columns:minmax(0,1fr) 250px;gap:14px}.build-page .panel{margin:0 0 12px;padding:16px}.build-page .build-panel{padding:17px}.build-page h3{font-size:15px}.build-page .build-topline{margin-bottom:12px}.build-page .compact-fields.two{gap:9px 13px;margin-top:10px}.build-page select,.build-page input:not([type="checkbox"]):not([type="radio"]){height:35px;font-size:13px}.build-page label{font-size:12px;font-weight:600}.build-page textarea{min-height:58px;max-height:180px;font-size:13px;line-height:1.5}.build-page button{font-size:12px}.build-page .compact-flags .check{font-weight:400;font-size:12px}.build-page .compact-flags .check input{height:auto}.summary-box{background:#f2f7fb;border:1px solid #dae6ee;padding:10px;border-radius:9px;line-height:1.8;color:#4b6e89;font-size:12px}.stat-num{font-size:32px;color:#235a79;font-weight:700;line-height:1.3}.stat-num small{font-size:15px;font-weight:400;color:#718ca1}.progress-bar{height:7px;background:#dfeaf0;overflow:hidden;border-radius:5px;margin:8px 0}.progress-bar span{display:block;height:100%;background:#2677af;border-radius:5px}.link-button{border:none;background:transparent;color:#2676ae;padding:3px 0!important}.footer-line{padding:7px 16px;border-top:1px solid #dce7ee;background:white;color:#6f899d;display:flex;justify-content:space-between;gap:8px;font-size:11px}.library-menu{display:flex;flex-direction:column;gap:5px}.library-menu button{background:white;border:0;text-align:left;border-radius:7px;padding:10px;font-size:13px;color:#4c6b82;display:flex;align-items:center;justify-content:space-between}.library-menu button.active{background:#e7f2fa;color:#2471a9;font-weight:700}.library-menu button:hover{background:#eef5fa}.library-menu button:after{content:'›';color:#96afc4}.chips{display:flex;flex-wrap:wrap;gap:6px;align-items:flex-start}.chip{display:inline-flex;align-items:center;gap:5px;border:1px solid #d0e1ee;background:#fcfdff;border-radius:7px;padding:6px 8px;font-size:12px;font-weight:400;line-height:1.4;margin:0;color:#405f77;overflow-wrap:anywhere;max-width:100%}.chip input{width:auto;accent-color:#2878ad;margin:0;flex:0 0 auto}.chip:has(input:not(:checked)){opacity:.55;background:#f3f5f7}.chip.long{width:100%;align-items:flex-start}.chip.long span{flex:1}.chips button{padding:6px 9px;font-size:12px}.library-menu button[hidden]{display:none!important}.pool-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.pool-actions button{font-size:11px;padding:4px 6px}.compact-flags .check{align-items:center}
    @media(max-width:730px){.library-menu{flex-direction:row;flex-wrap:wrap}.library-menu button{padding:6px 9px}.library-menu button:after{content:none}.nav{gap:7px}.header-tools{flex-wrap:wrap}.build-page .compact-fields.two{grid-template-columns:1fr 1fr}.footer-line{display:none}}
  `;
  function renderGenerationProgress(){
    const total=run.queue.length||lib.selection.quantity;
    return `<div class="panel progress-compact"><h3>任务进度</h3><div class="row" style="margin-top:9px"><div class="stat-num" id="s-big">${run.done} <small>/ ${total}</small></div><span class="hint" id="s-phase">${esc(run.status)}</span></div><div class="progress-bar"><span id="s-bar" style="width:${total?100*run.done/total:0}%"></span></div><div class="hint" id="s-numbers">已发送 ${run.done}/${run.queue.length} 条</div><div class="hint" id="s-diagnostic">${esc(runNotice||run.diagnostic||'待命')}</div><div class="error" data-error style="${run.error?'':'display:none'}">${esc(run.error)}</div><div class="buttons">${button('pause','停止')}${button('clear','清空进度','warn')}</div><label class="check"><input type="checkbox" data-change="newChatAt10" ${lib.selection.newChatAt10?'checked':''}>每10条自动换聊</label><details style="margin-top:10px"><summary>队列与诊断</summary>${run.queue.slice(run.next,run.next+5).map((job,i)=>`<div class="item"><span>${run.next+i+1}. ${esc(job.template)}</span>${button('copy-job:'+String(run.next+i),'复制')}</div>`).join('')}<div class="buttons">${button('make','重建队列')}${run.queue.length?button('txt-queue','写入图片TXT'):''}${button('manual-done','人工确认')}${button('diagnostics','复制检测信息')}</div></details></div>`;
  }


  const STUDIO_CSS=`
    .studio-modes{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:12px}.studio-modes button{padding:8px 16px}.studio-modes .active{background:#2876b8;color:#fff;border-color:#2876b8}.studio-priority{padding:9px 12px;border-radius:8px;background:#edf5fc;color:#325d7c;font-size:12px;line-height:1.7;margin:9px 0 13px}.studio-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.studio-toolbar select{max-width:250px}.studio-reference-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:9px;margin:10px 0}.studio-reference-card{border:1px solid #d8e5ef;background:white;border-radius:10px;padding:8px;min-width:0}.studio-reference-card.selected{border-color:#528ebd;background:#f2f8fd}.studio-reference-choice{display:flex;align-items:flex-start;gap:7px;cursor:pointer}.studio-reference-choice input{flex-shrink:0;margin-top:5px}.studio-reference-choice img{width:46px;height:64px;object-fit:cover;border-radius:5px;flex-shrink:0}.studio-reference-choice strong{font-size:12px;overflow-wrap:anywhere;line-height:1.6}.studio-reference-meta{font-size:11px;color:#688094;margin:5px 0;line-height:1.6}.studio-reference-control{display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap}.studio-reference-control input{width:64px}.studio-reference-control label{font-size:11px}.studio-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:12px 0}.studio-options label{display:grid;gap:5px;font-size:12px}.studio-options input{width:100%}.studio-manual-groups{display:grid;gap:9px;margin:10px 0}.studio-manual-group{border:1px solid #dce7f0;border-radius:9px;padding:8px 10px;background:#fff}.studio-manual-group summary{cursor:pointer;font-size:12px;font-weight:700;color:#426481}.studio-manual-row{display:grid;grid-template-columns:105px 106px minmax(0,1fr) auto;align-items:start;gap:7px;margin-top:10px}.studio-manual-row>.studio-manual-label{font-size:12px;padding-top:8px}.studio-manual-values{min-width:0}.studio-manual-values input,.studio-manual-values textarea,.studio-manual-values select{width:100%}.studio-manual-values textarea{min-height:65px;max-height:180px;resize:vertical}.studio-manual-values select{margin-top:5px;font-size:11px}.studio-inline-note{font-size:11px;color:#7890a2;margin:4px 0}.studio-empty{padding:18px 8px;color:#728a9d;border:1px dashed #d1e0ec;border-radius:9px;margin:10px 0}.studio-summary{line-height:1.9;font-size:12px;overflow-wrap:anywhere}.studio-library{display:grid;grid-template-columns:200px minmax(0,1fr);gap:14px}.studio-pool-fields{display:flex;gap:6px;flex-wrap:wrap;margin:9px 0}.studio-pool-fields .active{background:#2876b8;color:#fff}.studio-pool-edit textarea{min-height:160px;resize:vertical}.studio-pool-choices{max-height:270px;overflow:auto;margin:10px 0}.studio-reference-editor{width:min(1000px,96vw)}.studio-reference-editor .preview-scroll{padding:16px}.studio-reference-header{display:grid;grid-template-columns:95px minmax(0,1fr);gap:13px;margin-bottom:12px}.studio-reference-header img{width:95px;height:130px;object-fit:contain;background:#edf2f7;border-radius:8px}.studio-reference-header pre{font:12px/1.6 inherit;white-space:pre-wrap;overflow-wrap:anywhere;max-height:110px;overflow:auto;margin:5px 0}.studio-field-group{border:1px solid #d8e4ef;border-radius:9px;margin:9px 0;background:white}.studio-field-group summary{cursor:pointer;padding:10px 12px;font-weight:700;font-size:12px;color:#41637e}.studio-reference-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px;padding:0 12px 12px}.studio-reference-fields label{display:grid;gap:5px;font-size:12px;font-weight:600}.studio-reference-fields textarea{min-height:80px;resize:vertical}.studio-reference-fields .hint{font-weight:400}.studio-json-box textarea{min-height:145px;max-height:300px;resize:vertical;font:12px/1.5 ui-monospace,monospace}.studio-save-status{font-size:12px;color:#58806d;margin-right:auto}.studio-reference-editor .preview-footer{flex-wrap:wrap}.studio-reference-selector-status{font-size:12px;color:#5e7c92;margin:8px 0}.studio-modal-message{padding:8px 11px;border-radius:8px;background:#ecf5ef;color:#3f6e53;margin:9px 0}.studio-manual-source{font-size:11px;color:#577993}
    @media(max-width:780px){.studio-library{grid-template-columns:1fr}.studio-manual-row{grid-template-columns:86px 99px minmax(0,1fr) auto}.studio-reference-fields{grid-template-columns:1fr}}
    @media(max-width:550px){.studio-options{grid-template-columns:1fr 1fr}.studio-manual-row{grid-template-columns:1fr 105px auto}.studio-manual-values{grid-column:1/-1;grid-row:2}.studio-manual-row>.studio-manual-label{padding-top:6px}.studio-reference-list{grid-template-columns:repeat(2,minmax(0,1fr))}}

    .studio-manual-group summary{display:flex;justify-content:space-between;gap:10px;align-items:center;list-style:revert}
    .studio-manual-group summary .studio-group-status{font-size:11px;font-weight:400;color:#6b8192}
    .studio-manual-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;padding:12px 0 3px}
    .studio-manual-row{display:flex;flex-direction:column;gap:5px;margin:0;min-width:0}
    .studio-manual-row>.studio-manual-label{padding:0;font-size:12px}
    .studio-manual-row>select{width:100%;min-width:0;max-width:100%;text-overflow:ellipsis}
    .studio-manual-row.is-explicit>.studio-manual-label{color:#236fa9;font-weight:600}
    .studio-manual-values{width:100%;min-width:0}
    .studio-manual-values textarea{box-sizing:border-box}
    .studio-manual-values .buttons{margin:4px 0;gap:5px}
    .studio-manual-empty-pool{font-size:11px;color:#7b8b97;margin:2px 0}
    .studio-reference-list{grid-template-columns:repeat(auto-fill,minmax(220px,1fr));align-items:start;gap:10px}
    .studio-reference-card{box-sizing:border-box;max-width:100%;overflow:hidden;padding:10px}
    .reference-source-filter.studio-source-filter select{flex:1 1 170px;width:auto;min-width:0}
    .studio-source-filter .studio-selected-only{display:inline-flex;align-items:center;gap:6px;font-weight:400;white-space:nowrap;cursor:pointer}
    .studio-source-filter .studio-selected-only input[type="checkbox"]{align-self:center;margin:0!important}
    .studio-source-filter .hint{flex-basis:100%}
    .window[data-layout="narrow"] .studio-build-sidebar{grid-row:1}
    .studio-reference-choice{display:grid;grid-template-columns:16px 64px minmax(0,1fr);align-items:start;gap:9px;min-width:0;width:100%;max-width:100%;box-sizing:border-box}
    .build-page input[type="checkbox"],.studio-reference-choice input[type="checkbox"],.studio-pool-choices input[type="checkbox"],.studio-library input[type="checkbox"],.studio-reference-editor input[type="checkbox"]{display:inline-block!important;box-sizing:border-box!important;width:16px!important;min-width:16px!important;max-width:16px!important;height:16px!important;min-height:16px!important;max-height:16px!important;flex:0 0 16px!important;padding:0!important;margin:3px 0 0!important;align-self:start;accent-color:#2876b8}
    .studio-reference-thumbnail{display:flex;align-items:center;justify-content:center;width:64px;min-width:64px;max-width:64px;height:86px;overflow:hidden;border-radius:6px;background:#eef3f7}
    .studio-reference-choice .studio-reference-thumbnail img{display:block;width:100%;min-width:0;max-width:100%;height:100%;min-height:0;max-height:100%;object-fit:contain;object-position:center;flex:none;border-radius:0}
    .studio-reference-choice strong{display:block;min-width:0;max-width:100%;font-size:12px;line-height:1.6;white-space:normal;word-break:normal;overflow-wrap:anywhere}
    .studio-reference-meta{min-height:18px;overflow-wrap:anywhere}
    .studio-reference-warning{font-size:11px;color:#986d1e;line-height:1.6;margin:5px 0;overflow-wrap:anywhere}
    .studio-reference-header>div{min-width:0}
    .studio-reference-header img{display:block;min-width:95px;max-width:95px;max-height:130px;object-fit:contain}
    @media(max-width:780px){.studio-manual-row{display:flex;flex-direction:column}.studio-manual-values{grid-column:auto;grid-row:auto}}
    @media(max-width:550px){.studio-manual-grid{grid-template-columns:1fr}.studio-reference-list{grid-template-columns:1fr}.studio-reference-header{grid-template-columns:74px minmax(0,1fr)}.studio-reference-header img{width:74px;min-width:74px;max-width:74px;height:104px;max-height:104px}}
  `;
  const REFERENCE_STRATEGY_CSS=".reference-usage-switches{display:flex;gap:10px 16px;flex-wrap:wrap;margin:9px 0;padding:10px 12px;background:#eef5fb;border:1px solid #d9e6ef;border-radius:8px}\n.reference-usage-switches label{display:flex!important;align-items:center;gap:6px;margin:0!important;line-height:1.7;font-size:12px;cursor:pointer}\n.reference-usage-switches input[type=\"checkbox\"]{appearance:auto;width:15px!important;height:15px!important;min-width:15px!important;margin:0!important;flex:none}\n.reference-usage-switches.is-compact{display:grid;gap:5px;margin:8px 0;padding:7px;background:transparent}\n.reference-pool-group{margin:14px 0}.reference-pool-group>.row{margin-bottom:7px}.reference-pool-group>.row>strong{font-size:12px}\n.studio-mixed-pool-summary{margin-top:12px;padding:12px 14px;background:#f0f6fc;border:1px solid #cddfed;border-radius:9px}\n.studio-mixed-pool-summary p{margin:6px 0}.studio-pool-allocation label{display:flex;align-items:center;gap:9px;margin:8px 0 0;font-size:12px}.studio-pool-allocation input{width:85px}\n.studio-reference-list{grid-template-columns:repeat(auto-fill,minmax(175px,1fr))}.studio-reference-control{align-items:center;gap:7px}\n@media(max-width:550px){.studio-reference-list{grid-template-columns:repeat(2,minmax(0,1fr))}.reference-use-grid{grid-template-columns:1fr}}\n";
  const STUDIO_UI_MODES={references:'参考图随机',manual:'手动设定',mixed:'参考图 + 手动'};
  function studioUiConfig(){return activeStudioConfig(lib.studio,getReferences());}
  function studioGroups(){return [...new Set(Object.values(STUDIO_FIELDS).map(field=>field.group))];}
  function studioManualCandidates(config,key,{enabledOnly=false}={}){
    const values=(config.pools[key]||[]).filter(row=>!enabledOnly||row.enabled).map(row=>row.value);
    if(config.mode!=='manual')for(const profile of config.referenceProfiles||[])if(profile.enabled)values.push(...studioReferenceFieldValues(profile,key));
    if(config.mode!=='references'){const id=config.combinationSelections[STUDIO_FIELD_COMBINATION_GROUP[key]],combo=config.combinations.find(item=>item.id===id);if(combo)values.push(...(combo.fields[key]||[]));}
    return [...new Set(values.filter(value=>typeof value==='string'&&value.trim()))];
  }
  function studioDetailsOpen(id,initial=false){return Object.hasOwn(view.studioDetails||{},id)?!!view.studioDetails[id]:initial;}
  function onStudioToggle(event){const target=event.target;if(target?.tagName==='DETAILS'&&target.dataset?.studioDetail){view.studioDetails ||= {};view.studioDetails[target.dataset.studioDetail]=!!target.open;}}
  function resetStudioUi(){view.referenceUseId='';combinationDraft=null;view.referenceCombinationTexts={};view.studioReferenceId='';view.studioReferenceDrafts={};view.studioReferenceDirty={};view.studioReferenceMessage='';view.studioReferenceJson='';view.studioReferenceJsonDrafts={};view.studioShowReferenceJson=false;view.studioPoolDrafts={};view.studioPoolDirty={};view.studioDetails={};view.studioRefSearch='';view.studioPoolField='clothingType';view.studioReferenceBusy=false;view.studioManualCustom={};}
  function hasDirtyStudioDraft(){return !!combinationDraft?.dirty||Object.values(view.studioReferenceDirty||{}).some(Boolean)||Object.values(view.studioPoolDirty||{}).some(Boolean)||Object.values(view.studioReferenceJsonDrafts||{}).some(text=>String(text).trim());}
  function studioProfileReady(profile){return !!profile&&Object.values(profile.fields||{}).some(values=>Array.isArray(values)&&values.length);}

  function studioManualRow(key,setting,config){
    const field=STUDIO_FIELDS[key],candidates=studioManualCandidates(config,key),randomCandidates=studioManualCandidates(config,key,{enabledOnly:true});
    const custom=setting.mode==='fixed'&&(view.studioManualCustom?.[key]||!candidates.includes(setting.value));
    const selected=setting.mode==='inherit'?'@inherit':setting.mode==='omit'?'@omit':setting.mode==='random'?'@random':custom?'@custom':'value:'+setting.value;
    const inheritLabel=config.mode==='manual'?'沿用组合 / 默认随机':'沿用本张随机结果';
    const options=opt('@inherit',inheritLabel,selected)+opt('@omit','不描述此项',selected)+(candidates.length?`<optgroup label="可选关键词">${candidates.map(value=>opt('value:'+value,value,selected)).join('')}</optgroup>`:'')+opt('@custom','自定义…',selected)+opt('@random','指定范围随机…',selected);
    const fixed=custom?`<input data-studio-manual-value="${esc(key)}" maxlength="12000" value="${esc(setting.value)}" aria-label="自定义${esc(field.label)}" placeholder="输入要固定的${esc(field.label)}">`:'';
    const random=setting.mode==='random'?`<textarea data-studio-manual-values="${esc(key)}" rows="3" maxlength="2400000" aria-label="${esc(field.label)}的随机候选" placeholder="每行一个候选；每张随机选择一项">${esc(setting.values.join('\n'))}</textarea><div class="studio-inline-note">每行一个候选，每张抽取一项。${randomCandidates.length?button('studio-load-manual-pool:'+key,'载入已启用候选','link-button'):''}</div>`:'';
    return `<div class="studio-manual-row ${setting.mode==='inherit'?'':'is-explicit'}"><label class="studio-manual-label" for="shobu-manual-${esc(key)}">${esc(field.label)}</label><select id="shobu-manual-${esc(key)}" data-studio-manual-select="${esc(key)}" aria-label="${esc(field.label)}">${options}</select>${fixed||random?`<div class="studio-manual-values">${fixed}${random}</div>`:''}</div>`;
  }
  function renderStudioManual(config){
    const groups=studioGroups().map(group=>{const keys=Object.keys(STUDIO_FIELDS).filter(key=>STUDIO_FIELDS[key].group===group),count=keys.filter(key=>config.manual[key].mode!=='inherit').length,id='manual:'+group;return `<details class="studio-manual-group" data-studio-detail="${esc(id)}" ${studioDetailsOpen(id,true)?'open':''}><summary><span>${esc(group)}</span><span class="studio-group-status">${count?'已调整 '+count+' 项':'默认随机'}</span></summary><div class="studio-manual-grid">${keys.map(key=>studioManualRow(key,config.manual[key],config)).join('')}</div></details>`;}).join('');
    return `<div class="row" style="margin-top:16px"><strong>手动设定</strong><span class="hint">只改需要固定的项目</span></div><div class="studio-manual-groups">${groups}</div><p class="hint">下拉可固定全部关键词；词库勾选只决定自动随机范围。${config.mode==='manual'?'未调整的项目先沿用所选组合，其余从已启用关键词中随机；没有候选则留空。':'手动选择优先于组合与参考图。整套任务保留这张图其余内容；混合任务从已选混合字段与启用关键词抽取。换服装类别时，原服装细节会让位给新类别。'}</p>`;
  }
  function studioReferenceFieldValues(profile,key){
    return profile?.fields?.[key]||[];
  }
  function studioReferenceUsageControls(profile,id,{compact=false}={}){
    return `<div class="reference-usage-switches ${compact?'is-compact':''}"><label><input type="checkbox" data-reference-whole="${esc(id)}" ${profile.wholeEnabled!==false?'checked':''}>整套随机</label><label><input type="checkbox" data-reference-pool="${esc(id)}" ${profile.poolEnabled?'checked':''}>加入混合池</label></div>`;
  }
  function renderReferenceUseEditor(){
    const id=view.referenceUseId;if(!id||!view.open)return '';
    const record=getReferences().find(item=>item.id===id);if(!record)return '';
    const config=studioUiConfig(),profile=config.referenceProfiles.find(item=>item.referenceId===id);if(!profile)return '';
    const groups=Object.entries(STUDIO_COMBINATION_GROUPS).map(([group,definition])=>{
      const rows=definition.fields.map(key=>{
        const field=STUDIO_FIELDS[key],values=profile.fields[key]||[],enabled=profile.poolFields.includes(key);
        return `<label class="reference-use-row ${values.length?'':'is-empty'}"><input type="checkbox" data-reference-use-field="${esc(key)}" ${enabled?'checked':''} ${values.length?'':'disabled'}><span><strong>${esc(field.label)}</strong><span class="reference-use-value">${esc(values.length?values.join(' | '):'未填写')}</span></span></label>`;
      }).join('');
      return `<section class="reference-pool-group"><div class="row"><strong>${esc(definition.label)}</strong>${button('studio-reference-use-group:'+group,'只选这类','link-button')}</div><div class="reference-use-grid">${rows}</div></section>`;
    }).join('');
    const available=Object.keys(STUDIO_FIELDS).filter(key=>profile.fields[key]?.length).length,selected=Object.keys(STUDIO_FIELDS).filter(key=>studioPoolFieldValues(profile,key).length).length;
    return `<div class="preview-overlay"><section class="preview-modal reference-use-editor" role="dialog" aria-modal="true" aria-label="参考图随机用途"><div class="preview-title"><div><strong>随机用途 · ${esc(record.title)}</strong><div class="hint">${profile.enabled?'本批已选用':'本参考图尚未加入本批'}</div></div>${button('studio-reference-use-close','关闭')}</div><div class="preview-scroll">${studioReferenceUsageControls(profile,id)}<p class="hint"><strong>整套随机：</strong>完整提示词和组合都来自这一张图，组合内的候选仍可随机。<br><strong>加入混合池：</strong>仅下方勾选字段加入对应分类，与其他已入池参考图及启用的关键词共同抽取。两个用途可以同时勾选。</p><div class="row"><strong>混合字段选用</strong><span class="hint">有效字段 ${selected} / ${available} 项${profile.poolEnabled?'':' · 混合池尚未开启'}</span></div><p class="hint">这里的字段开关只影响混合池，不删减整套提示词。比如点“服装 · 只选这类”，即可只让这张图提供衣服。空字段不参与抽取。</p><div class="buttons">${button('studio-reference-use-all','选用全部字段')}${button('studio-reference-use-none','清空混合字段')}</div>${groups}${!available?'<p class="hint">这张图还没有组合字段。可以先用整套随机；要加入混合池，请在“信息”中填写需要拆分的组合。</p>':''}</div><div class="preview-footer"><span class="hint">即时保存，仅影响新队列；不修改 MD 原文。</span>${!profile.enabled?button('studio-reference-use-enable','加入本批'):''}${button('studio-reference-use-edit','编辑信息')}${button('studio-reference-use-close','完成','primary')}</div></section></div>`;
  }
  function onReferenceUseClick(act,id){
    if(act==='studio-reference-use'){
      if(!getReferences().some(record=>record.id===id))throw new Error('参考图片不存在，请恢复对应目录。');
      view.referenceUseId=id;view.studioReferenceId='';view.previewOpen=false;referencePreview=null;render();return true;
    }
    if(act==='studio-reference-use-close'){view.referenceUseId='';render();return true;}
    if(act==='studio-reference-use-edit'){const current=view.referenceUseId;view.referenceUseId='';view.tab='references';editReference(current);return true;}
    if(['studio-reference-use-all','studio-reference-use-none','studio-reference-use-group','studio-reference-use-enable'].includes(act)){
      const config=studioUiConfig(),profile=config.referenceProfiles.find(item=>item.referenceId===view.referenceUseId);
      if(profile){
        if(act==='studio-reference-use-enable')profile.enabled=true;
        else if(act==='studio-reference-use-group'){
          if(!Object.hasOwn(STUDIO_COMBINATION_GROUPS,id))return true;
          profile.poolFields=STUDIO_COMBINATION_GROUPS[id].fields.slice();
        }else profile.poolFields=act==='studio-reference-use-all'?Object.keys(STUDIO_FIELDS):[];
        commitStudio(config);
      }return true;
    }
    return false;
  }
  function onReferenceUseChange(target){
    const d=target.dataset||{};
    if(d.referenceWhole||d.referencePool){
      const id=d.referenceWhole||d.referencePool,config=studioUiConfig(),profile=config.referenceProfiles.find(item=>item.referenceId===id);
      if(profile){profile[d.referenceWhole?'wholeEnabled':'poolEnabled']=!!target.checked;commitStudio(config);}return true;
    }
    if(d.studioPoolAllocation){
      const key={count:'poolCount',weight:'poolWeight'}[d.studioPoolAllocation];if(!key)return true;
      const config=studioUiConfig();config[key]=Number(target.value);commitStudio(config);return true;
    }
    const key=d.referenceUseField;if(!key)return false;
    if(!Object.hasOwn(STUDIO_FIELDS,key))return true;
    const config=studioUiConfig(),profile=config.referenceProfiles.find(item=>item.referenceId===view.referenceUseId);
    if(profile){const selected=new Set(profile.poolFields);target.checked?selected.add(key):selected.delete(key);profile.poolFields=[...selected];commitStudio(config);}
    return true;
  }

  function studioRandomUsage(config){
    const selected=config.referenceProfiles.filter(profile=>profile.enabled);
    const whole=selected.filter(profile=>profile.wholeEnabled);
    const pool=selected.filter(profile=>profile.poolEnabled&&Object.keys(STUDIO_FIELDS).some(key=>studioPoolFieldValues(profile,key).length));
    return {selected,whole,pool,slots:whole.length+(pool.length?1:0)};
  }
  function studioSelectedSummary(config){
    if(config.mode==='manual')return '使用所选组合、手动设定与关键词库';
    const {selected,whole,pool,slots}=studioRandomUsage(config),total=Number(lib.selection.quantity);
    if(!selected.length)return '尚未勾选参考图片';
    const usage=`整套 ${whole.length} 张参考图 · 混合池 ${pool.length} 张参考图`;
    if(!slots)return usage+' · 请开启至少一种用途并填写相应内容';
    if(config.distribution==='counts'){
      const sum=whole.reduce((n,profile)=>n+profile.count,0)+(pool.length?config.poolCount:0);
      return `${usage} · 共生成 ${sum} 张${sum===total?'':'（需等于总数量 '+total+'）'}`;
    }
    if(config.distribution==='weighted')return usage+' · 按整套来源与混合池的权重分配';
    const base=Math.floor(total/slots),extra=total%slots;
    return `${usage} · ${slots} 个来源各 ${base} 张${extra?'，其中 '+extra+' 个来源多 1 张':''}`;
  }
  function renderStudioPoolSummary(config){
    const {selected,pool}=studioRandomUsage(config),requested=selected.filter(profile=>profile.poolEnabled);
    if(!requested.length)return '';
    const fields=Object.keys(STUDIO_FIELDS).filter(key=>pool.some(profile=>studioPoolFieldValues(profile,key).length));
    const control=config.distribution==='counts'?`<label>混合生成张数 <input type="number" min="1" max="100" step="1" data-studio-pool-allocation="count" value="${config.poolCount}" ${pool.length?'':'disabled'}></label>`:config.distribution==='weighted'?`<label>混合池权重 <input type="number" min="1" max="100" step="1" data-studio-pool-allocation="weight" value="${config.poolWeight}" ${pool.length?'':'disabled'}></label>`:'';
    return `<div class="studio-mixed-pool-summary"><div class="row"><strong>本批混合池</strong><span class="hint">${pool.length} 张参考图 · ${fields.length} 类有效字段</span></div>${pool.length?`<p class="hint">混合池作为一个来源参与张数分配；从已选字段与启用的关键词抽取。整套任务不会从这里补充内容。</p><p class="hint">${esc(fields.map(key=>STUDIO_FIELDS[key].label).join('、'))}</p>`:'<p class="hint">当前入池参考图还没有有效字段，请点卡片上的“混合字段”选择，或在“信息”中填写组合。</p>'}${control?`<div class="studio-pool-allocation">${control}</div>`:''}</div>`;
  }
  function filterStudioReferences(config,references){
    const query=(view.studioRefSearch||'').trim().toLowerCase();
    const selectedIds=view.studioRefSelectedOnly?new Set(config.referenceProfiles.filter(profile=>profile.enabled).map(profile=>profile.referenceId)):null;
    return filterReferencesBySource(references,'studio').filter(record=>{
      if(selectedIds&&!selectedIds.has(record.id))return false;
      return [record.title,record.notes,record.fileName,record.relativePath].filter(Boolean).join(' ').toLowerCase().includes(query);
    });
  }

  function renderStudioReferences(config,references){
    const byId=new Map(config.referenceProfiles.map(profile=>[profile.referenceId,profile])),available=new Set(references.map(record=>record.id));
    const missing=config.referenceProfiles.filter(profile=>profile.enabled&&!available.has(profile.referenceId));
    const filtered=filterStudioReferences(config,references);
    const page=referencePage(filtered,'studio');
    const cards=page.items.map(record=>{
      const profile=byId.get(record.id)||{enabled:false,wholeEnabled:true,poolEnabled:false,poolFields:Object.keys(STUDIO_FIELDS),count:2,weight:1,fields:record.fields||{}},count=Object.keys(STUDIO_FIELDS).filter(key=>profile.fields[key]?.length).length,poolCount=Object.keys(STUDIO_FIELDS).filter(key=>studioPoolFieldValues(profile,key).length).length,title=record.title||record.fileName||'未命名参考图';
      const ready=!!String(record.prompt||'').trim()||count>0,active=profile.enabled&&profile.wholeEnabled;
      const control=config.distribution==='counts'?`<label>整套张数 <input type="number" min="1" max="100" step="1" data-studio-ref-count="${esc(record.id)}" value="${profile.count}" ${active?'':'disabled'}></label>`:config.distribution==='weighted'?`<label>整套权重 <input type="number" min="1" max="100" step="1" data-studio-ref-weight="${esc(record.id)}" value="${profile.weight}" ${active?'':'disabled'}></label>`:'';
      const content=[String(record.prompt||'').trim()?'有原始提示词':'',count?count+' 项组合':''].filter(Boolean).join(' · ');
      return `<article class="studio-reference-card ${profile.enabled?'selected':''}"><label class="studio-reference-choice"><input type="checkbox" data-studio-ref-check="${esc(record.id)}" aria-label="选择${esc(title)}" ${profile.enabled?'checked':''}><span class="studio-reference-thumbnail">${referenceImageMarkup(record,`class="studio-reference-image" alt="${esc(title)}" loading="lazy"`)}</span><strong>${esc(title)}</strong></label><div class="studio-reference-meta">${esc(ready?content:'尚未填写提示词或组合')}</div>${studioReferenceUsageControls(profile,record.id,{compact:true})}<div class="studio-reference-control">${button('studio-reference-use:'+record.id,'混合字段'+(profile.poolEnabled?'（'+poolCount+'）':''),'link-button')}${control}</div>${profile.enabled&&!profile.wholeEnabled&&!profile.poolEnabled?'<div class="studio-reference-warning">两种用途均关闭，本图不参与随机。</div>':''}<div class="reference-origin">${esc(referenceFolderLabel(record))}</div>${referencePairStatus(record)}${record.warning?`<div class="studio-reference-warning">${esc(record.warning)}</div>`:''}</article>`;
    }).join('');
    return `<div class="row"><strong>本批参考图片</strong><div class="buttons" style="margin:0">${button('studio-ref-all','全选筛选结果','link-button')}${button('studio-ref-none','取消全选','link-button')}${button('studio-open-archive','管理参考图片','link-button')}</div></div><p class="hint">每张参考图可同时用于整套随机和混合池；默认仅整套随机。先勾选图片，再选择用途。</p>${renderReferenceSourceFilter(references,'studio')}${references.length?`<input data-studio-ref-search value="${esc(view.studioRefSearch||'')}" placeholder="搜索参考图名称、备注或文件名" style="margin-top:9px">`:''}<div class="studio-reference-list">${cards}</div>${!references.length?'<div class="studio-empty">请先到“参考图片”导入图片与 MD。这里直接勾选已载入的参考图。</div>':!filtered.length?'<div class="studio-empty">当前筛选下没有参考图片。</div>':''}${renderReferencePager(page,'studio')}${missing.length?`<p class="error">有 ${missing.length} 个已选来源不在当前图库。${button('studio-drop-missing','取消失效来源','link-button')}</p>`:''}${renderStudioPoolSummary(config)}<div class="studio-reference-selector-status">${esc(studioSelectedSummary(config))}</div>`;
  }

  function renderStudioBuild(){
    let references=[],config=normalizeStudio(lib.studio),error='';if(config.mode!=='manual')try{references=getReferences();config=activeStudioConfig(config,references);}catch(e){error=e.message||String(e);}
    const usesReferences=config.mode!=='manual',usesManual=config.mode!=='references';
    const manualCount=Object.values(config.manual).filter(setting=>setting.mode!=='inherit').length;
    const priority=config.mode==='manual'?'手动设定优先；未指定的项目使用所选组合和已启用关键词。':config.mode==='mixed'?'手动设定 → 所选组合 → 本张随机结果。整套只取一张参考图；混合池按选定字段抽取。':'整套保持单图完整设定；混合池只抽选定字段。若要固定元素，请切换到“参考图 + 手动”。';
    return `<div class="studio-modes">${Object.entries(STUDIO_UI_MODES).map(([key,label])=>button('studio-mode:'+key,label,config.mode===key?'active':'')).join('')}</div><div class="build-page"><div class="panel build-panel"><div class="build-topline"><h3>${esc(STUDIO_UI_MODES[config.mode])}</h3><span class="build-hint">${usesManual?'手动调整优先':'整套与混合池可同时参与'}</span></div><div class="studio-priority">${esc(priority)}</div><label for="shobu-studio-common">通用要求</label><textarea id="shobu-studio-common" data-studio-common maxlength="12000" rows="3" placeholder="所有图片共用的摄影质感、人物整体要求等。要固定发色、姿势、服装，请在手动设定中选择。">${esc(config.common)}</textarea><div class="studio-options"><label>生成数量<input type="number" min="1" max="100" step="1" data-studio-setting="quantity" value="${lib.selection.quantity}"></label>${usesReferences?`<label>来源分配<select data-studio-setting="distribution">${opt('balanced','各来源均分',config.distribution)}${opt('weighted','按权重分配',config.distribution)}${opt('counts','指定生成张数',config.distribution)}</select></label><label style="display:flex;align-items:center;align-self:end;gap:6px"><input type="checkbox" data-studio-setting="shuffle" ${config.shuffle?'checked':''} style="width:auto">打乱顺序</label>`:''}</div>${error?`<p class="error">${esc(error)}</p>`:''}${usesReferences?renderStudioReferences(config,references):''}${usesManual?renderStudioCombinationSelectors(config)+renderStudioManual(config):''}</div>
    <div class="studio-build-sidebar"><div class="panel"><h3>本批组合</h3><div class="studio-summary"><div>方式：${esc(STUDIO_UI_MODES[config.mode])}</div><div>${esc(studioSelectedSummary(config))}</div><div>手动调整：${usesManual?manualCount+' 项':'本模式不参与'}</div></div><div class="buttons">${button('studio-library','关键词库')}${button('studio-open-archive','管理参考图片')}${button('studio-import','导入 JSON')}</div><p class="hint">原始提示词可直接用于整套随机。拆分组合用来提供混合字段或局部替换。参考图片仅在本地查看，不自动上传。</p></div>${renderGenerationProgress()}
      <div class="panel studio-generation-actions">
        <div class="buttons">${button('preview','预览整批提示词')}${button('run-main',run.running?'正在运行':run.queue.length&&run.phase!=='done'?'继续当前批次':'开始生成','primary')}</div><p class="hint">先检查整批预览，再生成。修改仅影响新队列；当前已有队列时，可用“重建队列”应用新设定。</p>
      </div>
    </div></div>`;
  }

  function studioPoolField(){if(!Object.hasOwn(STUDIO_FIELDS,view.studioPoolField||''))view.studioPoolField='clothingType';return view.studioPoolField;}
  function renderStudioKeywordLibrary(){
    const config=normalizeStudio(lib.studio),key=studioPoolField(),field=STUDIO_FIELDS[key],rows=config.pools[key];
    const draft=Object.hasOwn(view.studioPoolDrafts||{},key)?view.studioPoolDrafts[key]:rows.map(row=>row.value).join('\n');
    return `<div class="row" style="margin-bottom:12px"><div><h3 style="margin:0">关键词库</h3><p class="hint">启用的关键词参与手动模式与混合池随机。整套参考图任务不从关键词库补充设定。</p></div>${button('studio-build','返回生成')}</div><div class="studio-library"><div class="panel"><h4>分类</h4><div class="library-menu">${studioGroups().map(group=>button('studio-pool-group:'+group,group,group===field.group?'active':'')).join('')}</div><p class="hint">新增词条默认不勾选。启用后才参与通用随机。</p></div><div class="panel"><div class="studio-pool-fields">${Object.entries(STUDIO_FIELDS).filter(([,item])=>item.group===field.group).map(([id,item])=>button('studio-pool-field:'+id,item.label,id===key?'active':'')).join('')}</div><div class="row"><h4>${esc(field.label)} <span class="small">${rows.filter(row=>row.enabled).length}/${rows.length}</span></h4><div class="buttons" style="margin:0">${button('studio-pool-all:'+key,'全选','link-button')}${button('studio-pool-none:'+key,'取消全选','link-button')}</div></div><div class="chips studio-pool-choices">${rows.map((row,index)=>`<label class="chip"><input type="checkbox" data-studio-pool-check="${esc(key)}" data-index="${index}" ${row.enabled?'checked':''}><span>${esc(row.value)}</span></label>`).join('')||'<p class="hint">目前没有候选，可以在下方粘贴添加。</p>'}</div><form data-form="studio-pool" class="studio-pool-edit"><label>编辑候选（每行一个）<textarea name="studioPoolTerms" data-studio-pool-draft="${esc(key)}" maxlength="2400000">${esc(draft)}</textarea></label><p class="hint">保留已有词条的勾选状态；新增词条默认不勾选。发型与发色、款式与配色请分别填写。</p><div class="buttons"><button type="submit" class="primary">保存词条</button><span class="studio-save-status">${view.studioPoolDirty?.[key]?'有未保存的修改':'已保存'}</span></div></form></div></div>`;
  }

  function studioReferenceDraft(){return view.studioReferenceId?view.studioReferenceDrafts?.[view.studioReferenceId]||null:null;}

  function markStudioReferenceDirty(){const id=view.studioReferenceId;if(!id)return;view.studioReferenceDirty ||= {};view.studioReferenceDirty[id]=true;const status=shadow&&$('[data-studio-reference-status]',shadow);if(status)status.textContent='有未保存的修改';}
  function validateStudioReferenceFields(fields){
    if(!fields||typeof fields!=='object'||Array.isArray(fields))throw new Error('生成设定应包含 fields 对象。');
    for(const key of Object.keys(fields))if(!Object.hasOwn(STUDIO_FIELDS,key))throw new Error('不支持的设定字段：'+key+'。请使用“复制图片分析指令”中的字段名。');
    const config=studioUiConfig(),id=view.studioReferenceId,index=config.referenceProfiles.findIndex(profile=>profile.referenceId===id);if(index<0)throw new Error('参考图片已不存在。');
    config.referenceProfiles[index].fields=clone(fields);
    return normalizeStudio(config).referenceProfiles[index].fields;
  }
  function applyStudioReferenceJson(text){
    let raw=String(text||'').trim();if(/^```(?:json)?\s*\n/i.test(raw)&&/\n```\s*$/.test(raw))raw=raw.replace(/^```(?:json)?\s*\n/i,'').replace(/\n```\s*$/,'');
    if(!raw||raw.length>2*1024*1024)throw new Error('请粘贴有效 JSON，大小不超过 2MB。');
    const value=JSON.parse(raw);
    if(value.application!==undefined&&(!['shobu-reference-settings','shobu-local-reference'].includes(value.application)||value.schemaVersion!==1))throw new Error('此文件不是参考图生成设定。');
    const fields=validateStudioReferenceFields(value.fields||value);
    view.studioReferenceDrafts[view.studioReferenceId]=fields;updateReferenceCombinationFromFields(view.studioReferenceId,fields);if(view.studioReferenceJsonDrafts)delete view.studioReferenceJsonDrafts[view.studioReferenceId];view.studioReferenceJson='';markStudioReferenceDirty();view.studioReferenceMessage='已填入下方，请检查后点击“保存组合”。';view.studioShowReferenceJson=false;render();
  }
  function importStudioReferenceFile(){
    const id=view.studioReferenceId;if(!id)throw new Error('请先打开一张参考图的生成设定。');
    const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.addEventListener('change',async()=>{
      try{const file=input.files?.[0];if(!file)return;if(file.size>2*1024*1024)throw new Error('设定文件超过 2MB。');const text=await file.text();if(view.studioReferenceId!==id)throw new Error('当前参考图已切换，请为这张图片重新选择文件。');applyStudioReferenceJson(text);}
      catch(error){alert('导入设定失败：'+(error.message||String(error)));}finally{input.remove();}
    },{once:true});input.addEventListener('cancel',()=>input.remove(),{once:true});document.body.appendChild(input);input.click();
  }

  function saveStudioPool(form){
    const key=studioPoolField(),values=lines(form.elements.namedItem('studioPoolTerms').value),config=normalizeStudio(lib.studio),existing=new Map(config.pools[key].map(row=>[row.value,row.enabled]));
    config.pools[key]=values.map(value=>({value,enabled:existing.get(value)??false}));commitStudio(config,{redraw:false});
    if(view.studioPoolDrafts)delete view.studioPoolDrafts[key];if(view.studioPoolDirty)delete view.studioPoolDirty[key];render();
  }

  function studioPreviewText(jobs){
    const labels={'manual-fixed':'手动固定','manual-random':'手动范围随机','manual-omit':'手动不描述','manual-derived':'手动推导',combination:'所选组合','combination-omit':'组合中留空','combination-derived':'组合推导',reference:'整套参考图','pooled-reference':'参考混合池',keyword:'关键词库',pool:'关键词库',default:'默认',omitted:'留空',suppressed:'随手动调整移除'};
    return jobs.map((job,index)=>{
      const resolved=Object.entries(job.studioFields||{}).filter(([key,value])=>value||job.studioSources?.[key]==='manual-omit').map(([key,value])=>{const raw=job.studioSources?.[key],source=typeof raw==='string'?raw:raw?.source||raw?.kind||'';return (STUDIO_FIELDS[key]?.label||key)+'：'+(value||'不描述')+' ['+(labels[source]||source||'组合')+']';});
      const suppressed=(job.studioSuppressed||[]).map(item=>(STUDIO_FIELDS[item.field]?.label||item.field)+'：'+item.reason);
      if(suppressed.length)resolved.push('因手动调整移除的旧设定：'+suppressed.join('；'));
      return '第'+(index+1)+'张 · '+job.template+'\n'+'本张方式：'+({whole:'整套随机',pool:'混合池随机',manual:'手动设定'}[job.studioStrategy]||'历史设定')+'\n'+(resolved.length?'采用的设定：\n'+resolved.join('\n')+'\n\n':'')+'最终提示词：\n'+job.prompt;
    }).join('\n\n────────────────────────\n\n');
  }
  function onStudioClick(act,id){
    if(onReferenceUseClick(act,id))return true;
    if(!act.startsWith('studio-'))return false;
    if(act==='studio-mode'){if(!Object.hasOwn(STUDIO_UI_MODES,id))throw new Error('生成模式无效。');const config=normalizeStudio(lib.studio);config.mode=id;config.active=true;commitStudio(config);return true;}
    if(act==='studio-enable'||act==='studio-activate'){const config=normalizeStudio(lib.studio);config.active=true;commitStudio(config);return true;}
    if(act==='studio-build'){view.tab='build';render();return true;}
    if(act==='studio-library'){view.tab='library';render();return true;}
    if(act==='studio-open-archive'){view.tab='references';referenceImages=null;render();return true;}
    if(act==='studio-add-reference'){view.tab='references';render();chooseReferenceFile();return true;}
    if(act==='studio-import'){importData();return true;}
    if(act==='studio-ref-all'){
      const records=getReferences(),config=activeStudioConfig(lib.studio,records);
      const ids=new Set(filterStudioReferences(config,records).map(record=>record.id));
      for(const profile of config.referenceProfiles)if(ids.has(profile.referenceId))profile.enabled=true;
      commitStudio(config);return true;
    }
    if(act==='studio-ref-none'||act==='studio-drop-missing'){
      const records=getReferences(),config=ensureStudioProfiles(lib.studio,records),ids=new Set(records.map(record=>record.id));
      for(const profile of config.referenceProfiles)if(act==='studio-ref-none'||!ids.has(profile.referenceId))profile.enabled=false;
      commitStudio(config);return true;
    }
    if(act==='studio-open-reference'||act==='studio-ref'){openStudioReference(id);return true;}
    if(act==='studio-close-reference'){if(view.studioReferenceBusy)return true;view.studioReferenceId='';view.studioReferenceMessage='';view.studioShowReferenceJson=false;render();return true;}
    if(act==='studio-save-reference'){saveStudioReference();return true;}
    if(act==='studio-toggle-json'){view.studioShowReferenceJson=!view.studioShowReferenceJson;render();return true;}
    if(act==='studio-parse-json'){applyStudioReferenceJson(view.studioReferenceJson||'');return true;}
    if(act==='studio-import-ref-file'){importStudioReferenceFile();return true;}
    if(act==='studio-export-ref-file'){const record=getReferences().find(item=>item.id===view.studioReferenceId);if(!record)throw new Error('参考图已不存在。');downloadJSON({application:'shobu-reference-settings',schemaVersion:1,fields:validateStudioReferenceFields(studioReferenceDraft())},'菖蒲_参考图生成设定_'+record.id+'.json');return true;}
    if(act==='studio-analysis-instruction'){copy(studioAnalysisInstruction());return true;}
    if(act==='studio-remove-manual'){if(!Object.hasOwn(STUDIO_FIELDS,id))return true;const config=normalizeStudio(lib.studio);config.manual[id]={mode:'inherit',value:'',values:[]};if(view.studioManualCustom)delete view.studioManualCustom[id];commitStudio(config);return true;}
    if(act==='studio-load-manual-pool'){if(!Object.hasOwn(STUDIO_FIELDS,id))return true;const config=normalizeStudio(lib.studio);config.manual[id]={mode:'random',value:'',values:studioManualCandidates(config,id,{enabledOnly:true})};commitStudio(config);return true;}
    if(act==='studio-pool-group'){const key=Object.keys(STUDIO_FIELDS).find(key=>STUDIO_FIELDS[key].group===id);if(key){view.studioPoolField=key;render();}return true;}
    if(act==='studio-pool-field'){if(Object.hasOwn(STUDIO_FIELDS,id)){view.studioPoolField=id;render();}return true;}
    if(act==='studio-pool-all'||act==='studio-pool-none'){if(!Object.hasOwn(STUDIO_FIELDS,id))return true;const config=normalizeStudio(lib.studio);for(const row of config.pools[id])row.enabled=act==='studio-pool-all';commitStudio(config);return true;}
    return false;
  }
  function onStudioInput(target){
    const d=target.dataset;
    if(Object.hasOwn(d,'studioCommon')){const config=normalizeStudio(lib.studio);config.common=target.value;commitStudio(config,{redraw:false});return true;}
    if(d.studioManualValue||d.studioManualValues){const key=d.studioManualValue||d.studioManualValues;if(!Object.hasOwn(STUDIO_FIELDS,key))return true;const config=normalizeStudio(lib.studio);if(d.studioManualValue)config.manual[key].value=target.value;else config.manual[key].values=lines(target.value);commitStudio(config,{redraw:false});return true;}
    if(Object.hasOwn(d,'studioRefSearch')){view.studioRefSearch=target.value;view.referencePages ||= {};view.referencePages.studio=1;render();return true;}
    if(d.studioReferenceField){const draft=studioReferenceDraft();if(draft&&Object.hasOwn(STUDIO_FIELDS,d.studioReferenceField)){draft[d.studioReferenceField]=lines(target.value);markStudioReferenceDirty();}return true;}
    if(Object.hasOwn(d,'studioReferenceJson')){view.studioReferenceJson=target.value;view.studioReferenceJsonDrafts ||= {};if(view.studioReferenceId)view.studioReferenceJsonDrafts[view.studioReferenceId]=target.value;const status=shadow&&$('[data-studio-reference-status]',shadow);if(status)status.textContent=target.value.trim()?'JSON尚未填入设定表':'有未保存的修改';return true;}
    if(d.studioPoolDraft){const key=d.studioPoolDraft;if(!Object.hasOwn(STUDIO_FIELDS,key))return true;view.studioPoolDrafts ||= {};view.studioPoolDirty ||= {};view.studioPoolDrafts[key]=target.value;view.studioPoolDirty[key]=true;const status=shadow&&$('.studio-pool-edit .studio-save-status',shadow);if(status)status.textContent='有未保存的修改';return true;}
    return false;
  }
  function onStudioChange(target){
    if(onReferenceUseChange(target))return true;
    const d=target.dataset;
    if(d.studioManualSelect){
      const key=d.studioManualSelect;if(!Object.hasOwn(STUDIO_FIELDS,key))return true;
      const config=normalizeStudio(lib.studio),prior=config.manual[key],value=String(target.value);view.studioManualCustom ||= {};
      if(value==='@inherit'){config.manual[key]={mode:'inherit',value:'',values:[]};delete view.studioManualCustom[key];}
      else if(value==='@omit'){config.manual[key]={mode:'omit',value:'',values:[]};delete view.studioManualCustom[key];}
      else if(value==='@custom'){config.manual[key]={mode:'fixed',value:prior.mode==='fixed'?prior.value:'',values:[]};view.studioManualCustom[key]=true;}
      else if(value==='@random'){config.manual[key]={mode:'random',value:'',values:prior.values.length?prior.values:prior.mode==='fixed'&&prior.value?[prior.value]:studioManualCandidates(config,key,{enabledOnly:true})};delete view.studioManualCustom[key];}
      else if(value.startsWith('value:')){config.manual[key]={mode:'fixed',value:value.slice(6),values:[]};delete view.studioManualCustom[key];}
      else return true;
      commitStudio(config);return true;
    }
    if(Object.hasOwn(d,'studioRefSelectedOnly')){
      view.studioRefSelectedOnly=target.checked;
      view.referencePages ||= {};view.referencePages.studio=1;
      render();return true;
    }
    if(d.studioRefCheck||d.studioRefCount||d.studioRefWeight){
      const id=d.studioRefCheck||d.studioRefCount||d.studioRefWeight,config=studioUiConfig(),profile=config.referenceProfiles.find(item=>item.referenceId===id);if(!profile)throw new Error('参考图已不存在。');
      if(d.studioRefCheck)profile.enabled=target.checked;else if(d.studioRefCount)profile.count=Number(target.value);else profile.weight=Number(target.value);commitStudio(config);return true;
    }
    if(d.studioPoolCheck){const key=d.studioPoolCheck;if(!Object.hasOwn(STUDIO_FIELDS,key))return true;const config=normalizeStudio(lib.studio),row=config.pools[key][Number(d.index)];if(row){row.enabled=target.checked;commitStudio(config);}return true;}
    if(d.studioSetting){const config=normalizeStudio(lib.studio);let quantity=lib.selection.quantity;if(d.studioSetting==='quantity')quantity=Number(target.value);else if(d.studioSetting==='distribution')config.distribution=target.value;else if(d.studioSetting==='shuffle')config.shuffle=target.checked;else return false;commitStudio(config,{quantity});return true;}
    return false;
  }
  function onStudioSubmit(form){if(form.dataset.form==='studio-pool'){saveStudioPool(form);return true;}return false;}

  function renderBuild(){return renderStudioBuild();}
  function renderLibrary(){return renderKeywordTools()+renderStudioLibrary();}
  // Reference images are a manual archive, separate from both vocabulary and queue state.
  const REFERENCE_KEY='shobu_v101_reference_images';
  const REFERENCE_MAX_DATA=1500*1024,REFERENCE_TOTAL_DATA=12*1024*1024;
  let referenceImages=null,referenceDraft=null,referenceDirty=false,referenceBusy=false,referencePreview=null,referenceMessage='',referenceSearch='';
  let referenceCatalogResult=null;
  function openReferenceCatalog(id){addReferenceFieldsToKeywords(id);}
  function showReferenceCatalog(){
    const target=referenceCatalogResult;if(!target||!Object.hasOwn(STUDIO_FIELDS,target.field))return;
    view.studioPoolField=target.field;view.tab='library';referencePreview=null;render();
  }

  function referenceDataInfo(data){
    if(typeof data!=='string'||data.length>REFERENCE_MAX_DATA)throw new Error('单张存档图片超过大小限制。');
    const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
    if(!match||match[2].length%4)throw new Error('参考图片必须是 PNG、JPEG 或 WebP 格式。');
    const header=atob(match[2].slice(0,64));
    const valid=match[1]==='png'?header.startsWith('\x89PNG\r\n\x1a\n'):match[1]==='jpeg'?header.startsWith('\xff\xd8\xff'):header.startsWith('RIFF')&&header.slice(8,12)==='WEBP';
    if(!valid)throw new Error('参考图片内容与格式不匹配。');
    return {mime:'image/'+match[1],extension:match[1]==='jpeg'?'jpg':match[1],bytes:match[2].length/4*3-(match[2].endsWith('==')?2:match[2].endsWith('=')?1:0)};
  }
  function referenceSource(value){
    if(typeof value!=='string'||value.length>2048)throw new Error('图片来源地址过长。');
    if(!value.trim())return '';
    let parsed;try{parsed=new URL(value.trim());}catch{throw new Error('图片来源请填写完整的 http 或 https 地址。');}
    if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw new Error('图片来源仅支持不含账号密码的 http 或 https 地址。');
    return parsed.href;
  }
  function normalizeReference(record){
    if(!record||typeof record!=='object'||Array.isArray(record))throw new Error('参考图片记录无效。');
    if(typeof record.id!=='string'||!/^ref-[a-z0-9-]{1,90}$/.test(record.id))throw new Error('参考图片编号无效。');
    const text=(key,max,required=false)=>{const value=record[key];if(typeof value!=='string'||value.length>max||(required&&!value.trim()))throw new Error('参考图片的'+({title:'名称',prompt:'提示词',notes:'备注',fileName:'文件名'}[key]||key)+'无效或过长。');return key==='prompt'?value:value.trim();};
    const title=text('title',120,true),prompt=text('prompt',64000),notes=text('notes',4000),fileName=text('fileName',255);
    const combinationText=record.combinationText??'';if(typeof combinationText!=='string'||combinationText.length>2*1024*1024)throw new Error('组合文字格式无效或超过2MB。');
    let fields;if(Object.hasOwn(record,'fields')){studioMapKeys(record.fields,'参考图组合');fields=Object.fromEntries(Object.keys(STUDIO_FIELDS).map(key=>[key,studioOptions(record.fields[key]??[],STUDIO_FIELDS[key].label)]));}
    for(const key of ['width','height','originalWidth','originalHeight'])if(!Number.isInteger(record[key])||record[key]<1||record[key]>(key.startsWith('original')?100000:1600))throw new Error('参考图片尺寸无效。');
    if(record.originalWidth*record.originalHeight>80000000)throw new Error('参考图片原始尺寸过大。');
    for(const key of ['createdAt','updatedAt'])if(typeof record[key]!=='string'||record[key].length>40||!Number.isFinite(Date.parse(record[key])))throw new Error('参考图片存档日期无效。');
    const info=referenceDataInfo(record.dataUrl);
    return {id:record.id,title,prompt,notes,combinationText,...(fields?{fields}:{}),sourceUrl:referenceSource(record.sourceUrl),fileName,width:record.width,height:record.height,originalWidth:record.originalWidth,originalHeight:record.originalHeight,createdAt:new Date(record.createdAt).toISOString(),updatedAt:new Date(record.updatedAt).toISOString(),dataUrl:record.dataUrl,mime:info.mime,bytes:info.bytes};
  }
  function normalizeReferences(value){
    if(!Array.isArray(value))throw new Error('参考图片存档列表无效。');
    const next=value.map(normalizeReference),ids=new Set();let total=0;
    for(const record of next){if(ids.has(record.id))throw new Error('参考图片编号重复。');ids.add(record.id);total+=record.dataUrl.length;}
    if(total>REFERENCE_TOTAL_DATA)throw new Error('浏览器存档容量不足；请选择本地文件夹保存更多原图。已有存档未修改。');
    return next;
  }
  function getStoredReferences(refresh=false){
    if(referenceImages===null||refresh){
      let raw;try{raw=GM_getValue(REFERENCE_KEY,[]);if(typeof raw==='string')raw=JSON.parse(raw);}catch{throw new Error('参考图片存档读取失败，原数据尚未修改。');}
      referenceImages=normalizeReferences(raw==null?[]:raw);
    }
    return referenceImages;
  }
  function commitReferences(value){
    const next=normalizeReferences(value);
    try{store(REFERENCE_KEY,next);}catch{throw new Error('图片存档保存失败，可能是浏览器存储空间不足。请先导出备份并释放空间。');}
    referenceImages=next;
  }
  function referenceBackupFields(){
    try{return {referenceSchemaVersion:1,referenceImages:getStoredReferences(true)};}
    catch(error){
      const recovery={error:error.message||String(error),rawAvailable:false};
      try{recovery.raw=GM_getValue(REFERENCE_KEY,[]);recovery.rawAvailable=true;}catch{}
      return {referenceRecovery:recovery};
    }
  }
  function decodeReferenceImage(source){
    return new Promise((resolve,reject)=>{
      const image=new Image();let settled=false;
      const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);image.onload=null;image.onerror=null;if(error){image.src='';reject(error);}else resolve(image);};
      const timer=setTimeout(()=>finish(new Error('图片读取超时，请换一张图片重试。')),15000);
      image.onload=()=>finish();image.onerror=()=>finish(new Error('浏览器无法解码此图片。可以在文件夹图库中保留图片与 MD 卡片；单独添加存档需使用浏览器能够预览的格式。'));image.src=source;
    });
  }
  async function encodeReferenceFile(file){
    if(!file||!isReferenceImageName(file.name))throw new Error('请选择支持的图片文件：'+REFERENCE_IMAGE_FORMAT_LABEL+'。');
    if(file.size>20*1024*1024)throw new Error('原图超过20MB，请缩小后再添加。');
    const url=URL.createObjectURL(file);let image;
    try{image=await decodeReferenceImage(url);}finally{URL.revokeObjectURL(url);}
    const originalWidth=image.naturalWidth,originalHeight=image.naturalHeight;
    if(!originalWidth||!originalHeight||originalWidth*originalHeight>80000000)throw new Error('图片尺寸过大或无法读取，请缩小后再添加。');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)throw new Error('当前浏览器无法处理图片。');
    let scale=Math.min(1,1600/Math.max(originalWidth,originalHeight)),dataUrl='';
    for(let attempt=0;attempt<7;attempt++){
      canvas.width=Math.max(1,Math.round(originalWidth*scale));canvas.height=Math.max(1,Math.round(originalHeight*scale));
      ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      dataUrl=canvas.toDataURL('image/webp',Math.max(.65,.86-attempt*.035));
      if(dataUrl.length<=REFERENCE_MAX_DATA)break;scale*=.8;
    }
    const info=referenceDataInfo(dataUrl);
    return {dataUrl,width:canvas.width,height:canvas.height,originalWidth,originalHeight,fileName:file.name.slice(0,255),mime:info.mime,bytes:info.bytes};
  }
  async function verifyImportedReferences(records){
    if(records===null)return;
    for(const record of records){const image=await decodeReferenceImage(record.dataUrl);if(image.naturalWidth!==record.width||image.naturalHeight!==record.height)throw new Error('参考图片「'+record.title+'」的尺寸与存档信息不一致。');}
  }
  function referenceSize(bytes){return bytes>=1024*1024?(bytes/1024/1024).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1024))+' KB';}
  function discardReferenceDraft(){
    if(referenceBusy)return false;
    if(referenceDirty&&!confirm('当前图片信息尚未保存，放弃修改？'))return false;
    referenceDraft=null;referenceDirty=false;return true;
  }
  function chooseReferenceFile(replace=false){
    if(referenceBusy)return;
    if(!replace&&referenceDirty&&!confirm('当前图片信息尚未保存，改为添加另一张图片？'))return;
    const previous=referenceDraft;
    if(replace&&!previous)return;
    const input=document.createElement('input');input.type='file';input.accept=REFERENCE_IMAGE_ACCEPT;input.style.display='none';
    const cleanup=()=>input.remove();input.addEventListener('cancel',cleanup,{once:true});
    input.addEventListener('change',async()=>{
      const file=input.files?.[0];cleanup();if(!file)return;
      referenceBusy=true;referenceMessage='正在处理图片…';render();
      try{
        const content=await encodeReferenceFile(file),stamp=new Date().toISOString();
        referenceDraft=replace?{...previous,...content,updatedAt:stamp}:{id:uid('ref'),title:file.name.replace(/\.[^.]+$/,'').slice(0,120)||'参考图片',prompt:'',notes:'',sourceUrl:'',createdAt:stamp,updatedAt:stamp,...content};
        referenceDirty=true;referencePreview=null;referenceMessage='图片已载入，填写信息后点击「保存存档」。';
      }catch(error){referenceMessage='';alert(error.message||String(error));}
      finally{referenceBusy=false;render();}
    },{once:true});shadow.appendChild(input);input.click();
  }

  function lookupReference(id){return referenceDraft?.id===id?referenceDraft:getReferences().find(x=>x.id===id);}
  function downloadReference(id){
    const record=lookupReference(id);if(!record)return;
    if(record.source==='folder'){void downloadLocalReference(record);return;}
    const info=referenceDataInfo(record.dataUrl),binary=atob(record.dataUrl.slice(record.dataUrl.indexOf(',')+1));
    const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:info.mime}));
    const a=document.createElement('a');a.href=url;a.download=(record.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100)||'参考图片')+'.'+info.extension;
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
  }
  // Clearing content is explicit and backed up; installing an update never erases saved data.
  const CLEAN_BACKUP_KEY='shobu_v110_clean_backup';
  const CLEAN_BACKUP_LIMIT=3;
  function parseStoredContent(value){return typeof value==='string'?JSON.parse(value):value;}
  function readCleanBackups(){
    let value=GM_getValue(CLEAN_BACKUP_KEY,null);value=parseStoredContent(value);
    if(value===null||value===undefined)return {application:'shobu-content-backups',schemaVersion:1,backups:[]};
    if(value?.application!=='shobu-content-backups'||value.schemaVersion!==1||!Array.isArray(value.backups)||value.backups.length>CLEAN_BACKUP_LIMIT||value.backups.some(x=>!x||typeof x.id!=='string'||typeof x.createdAt!=='string'||!validLibrary(x.data?.library)))throw new Error('清空前备份格式异常，不能覆盖。请先导出备份。');
    return clone(value);
  }
  function exportCleanBackup(){
    let archive;
    try{archive=readCleanBackups();}
    catch(error){const raw=GM_getValue(CLEAN_BACKUP_KEY,null);downloadJSON({application:'shobu-content-backup-recovery',raw},'菖蒲_清空前备份原数据.json');alert('已发起下载原始备份，请保留此文件；原存档未改动。');return;}
    const latest=archive.backups.at(-1);
    if(!latest)throw new Error('还没有清空前备份。');
    const data={...clone(latest.data),...(archive.backups.length>1?{priorClearBackups:archive.backups.slice(0,-1)}:{})};
    downloadJSON(data,`菖蒲_清空前备份_${latest.createdAt.replace(/[:.]/g,'-')}.json`);
    const exportedAt=new Date().toISOString();for(const item of archive.backups)item.exportedAt=exportedAt;
    try{store(CLEAN_BACKUP_KEY,archive);}catch{alert('下载已发起，备份仍保留；未能保存导出状态，请在再次清空前重试导出。');}
  }
  function renderCleanContentTools(){
    return `<div class="panel"><h3>清空内容数据</h3><p class="hint">清空浏览器中的关键词、参考存档、发送记录与队列，并解除文件夹关联。本地文件夹中的图片和 JSON / TXT 保留。间隔和界面设置保留。清空前自动保留备份，最多 3 份。</p><div class="buttons">${button('clear-content','清空内容数据（先备份）','warn')}${button('export-clean-backup','导出清空前备份')}</div></div>`;
  }
  function restoreContentValue(key,value){
    if(value===undefined&&typeof GM_deleteValue==='function')GM_deleteValue(key);
    else store(key,value===undefined?null:value);
  }
  function clearContentDataBase(){
    if(!runner)throw new Error('任务尚未初始化，请先重试初始化。');
    if(run.running)throw new Error('请先停止自动任务，再清空内容。');
    if(referenceBusy)throw new Error('图片正在保存，请完成后再清空内容。');
    const keys=[LIB_KEY,HISTORY_KEY,REFERENCE_KEY,LEGACY_KEY,LEGACY_IMPORT_KEY];
    const originals=Object.fromEntries(keys.map(key=>[key,GM_getValue(key,undefined)]));
    const savedControl=GM_getValue(CONTROL_KEY,null),controlData=parseStoredContent(savedControl);
    const queueStorageKey=controlData?.nonce?RUN_KEY+':'+controlData.nonce:RUN_KEY;
    const savedRun=GM_getValue(queueStorageKey,null),legacyRun=queueStorageKey===RUN_KEY?null:GM_getValue(RUN_KEY,null);
    const runData=parseStoredContent(savedRun);
    const currentRun=controlData?.nonce?(runData?.controlNonce===controlData.nonce?runData:controlData.snapshot):runData;
    if(currentRun?.running)throw new Error('另一个页面仍在运行任务，请先停止，再清空内容。');
    const savedLibrary=parseStoredContent(originals[LIB_KEY]);
    const savedHistory=parseStoredContent(originals[HISTORY_KEY]);
    const savedReferences=parseStoredContent(originals[REFERENCE_KEY]);
    const backupLibrary=validLibrary(savedLibrary)?clone(savedLibrary):clone(lib);
    const backupReferences=normalizeReferences(savedReferences==null?[]:savedReferences);
    const createdAt=new Date().toISOString();
    const data={application:'shobu-art-factory',schemaVersion:6,exportedAt:createdAt,library:backupLibrary,history:Array.isArray(savedHistory)?clone(savedHistory):clone(history),intervalSettings:clone(intervalSettings),referenceSchemaVersion:1,referenceImages:backupReferences,clearedContentRecovery:{queue:currentRun,queueStorageKey,control:savedControl,legacyRun,legacyLibrary:originals[LEGACY_KEY],legacyImport:originals[LEGACY_IMPORT_KEY]}};
    const archive=readCleanBackups();
    if(archive.backups.length>=CLEAN_BACKUP_LIMIT){
      const expired=archive.backups.findIndex(item=>typeof item.exportedAt==='string'&&item.exportedAt);
      if(expired<0)throw new Error('已有 3 份尚未导出的清空前备份。请先点“导出清空前备份”，再清空。');
      archive.backups.splice(expired,1);
    }
    archive.backups.push({id:uid('clean-backup'),createdAt,exportedAt:'',data});
    try{store(CLEAN_BACKUP_KEY,archive);}catch(error){throw new Error('备份保存失败，未清空任何数据：'+(error.message||String(error)));}
    const next=normalizeLibrary(defaultLibrary());
    next.studio=emptyStudio();
    let queueTouched=false;
    try{
      store(LIB_KEY,next);store(HISTORY_KEY,[]);store(REFERENCE_KEY,[]);
      store(LEGACY_KEY,null);store(LEGACY_IMPORT_KEY,null);
      queueTouched=true;runner.clear();
    }catch(error){
      const failed=[];
      for(const key of keys){try{restoreContentValue(key,originals[key]);}catch{failed.push(key);}}
      if(queueTouched){try{runner.syncExternal();}catch{}}
      const restoredLib=read(LIB_KEY,null);if(validLibrary(restoredLib))lib=normalizeLibrary(restoredLib);
      const restoredHistory=read(HISTORY_KEY,null);if(Array.isArray(restoredHistory))history=restoredHistory;
      referenceImages=null;resetPreview();render();
      throw new Error('清空未完成：'+(error.message||String(error))+'。'+(failed.length?'部分内容自动恢复失败；清空前备份已保留，请导出后恢复。':'原内容已恢复，清空前备份已保留。')+(queueTouched?'队列可能已重置，原队列提示词保存在备份中。':''));
    }
    lib=next;history=[];referenceImages=[];referenceDraft=null;referenceDirty=false;referencePreview=null;referenceCatalogResult=null;referenceSearch='';referenceMessage='';
    view.expandedBatch='';
    resetPreview();resetStudioUi();render({resetScroll:true});
    alert('内容数据已清空。清空前备份已保留，可点“导出清空前备份”下载；间隔与界面设置保持不变。');
  }

  function renderHistory(){
    const groups=[];const map=new Map();for(const h of history){const key=h.batchId||'legacy';if(!map.has(key)){const g={id:key,entries:[]};map.set(key,g);groups.push(g);}map.get(key).entries.push(h);}
    return `<div class="panel"><div class="row"><h3 style="margin:0">发送记录与备份</h3><div class="buttons" style="margin:0">${button('export','导出JSON')}${button('import','导入JSON')}${read(PHOTO_UPGRADE_BACKUP_KEY,null)?button('export-upgrade','导出升级前备份'):''}${read(LEGACY_KEY,null)||read(LEGACY_IMPORT_KEY,null)?button('export-legacy','导出旧词库'):''}</div></div><p class="hint">按批次查看已点击发送的请求。此记录不等同于已成功生成的图片，不抓取图片文件。</p>
      ${groups.length?groups.slice(0,30).map(g=>`<div class="item" style="display:block"><div class="row"><div><div class="item-title">${esc(g.entries[0].time)} · ${g.entries.length} 条</div><div class="item-desc">${esc([...new Set(g.entries.map(x=>x.theme))].join(' / '))}</div></div>${button('expand:'+g.id,view.expandedBatch===g.id?'收起':'展开')}</div>${view.expandedBatch===g.id?g.entries.map(x=>`<div class="item"><div><div class="item-title">${esc(x.category)} · ${esc(x.template)}</div><div class="item-desc">${esc(x.time)}</div></div><div class="item-actions">${button('copy-history:'+x.id,'复制')}${button('txt-history:'+x.id,'写入图片TXT')}${button('save-history:'+x.id,x.favorite?'已收藏':'收藏')}${/^https:\/\/(chatgpt\.com|chat\.openai\.com)(\/|$)/.test(x.chatUrl||'')?button('open-history:'+x.id,'原聊天'):''}</div></div>`).join(''):''}</div>`).join(''):'<p class="hint">暂时没有发送记录。</p>'}<div class="divider"></div><div class="row"><span class="hint">本地保存最多500条发送记录；请定期备份。</span>${button('clear-history','清空记录','warn')}</div></div>${renderCleanContentTools()}`;
  }
  // Replacing the shadow contents must not send a checkbox edit back to the top.
  let renderedViewKey='';
  function uiViewKey(){return JSON.stringify([view.open,view.tab,lib.studio.mode,view.studioReferenceId||'',view.tab==='library'?studioPoolField():'']);}
  function captureUiPosition(){
    const scroll=[];
    for(const selector of ['.reference-use-editor .preview-scroll','.combination-editor .preview-scroll','.image-txt-modal .preview-scroll','.body','.reference-fields textarea','.studio-reference-editor .preview-scroll','.studio-manual-values textarea','.studio-reference-fields textarea','.studio-json-box textarea','.studio-pool-choices','.studio-pool-edit textarea']){
      $$(selector,shadow).forEach((node,index)=>scroll.push({selector,index,top:node.scrollTop,left:node.scrollLeft}));
    }
    const node=shadow.activeElement;let focus=null;
    if(node&&['INPUT','SELECT','TEXTAREA'].includes(node.tagName)){
      const attrs=['data-index','data-input','data-change','data-ref-field','data-reference-source-filter','data-combination-text','data-reference-combination-text','data-combination-select','data-txt-search','data-txt-record','data-txt-target','data-studio-common','data-studio-manual-select','data-studio-add-manual','data-studio-manual-mode','data-studio-manual-value','data-studio-manual-values','data-studio-manual-pick','data-studio-ref-search','data-studio-ref-selected-only','data-studio-ref-check','data-reference-use-field','data-reference-whole','data-reference-pool','data-studio-pool-allocation','data-studio-ref-count','data-studio-ref-weight','data-studio-setting','data-studio-pool-check','data-studio-reference-field','data-studio-reference-json','data-studio-pool-draft','name'];
      const identity=attrs.filter(name=>node.hasAttribute(name)).map(name=>[name,node.getAttribute(name)]);
      if(node.type==='checkbox'&&node.hasAttribute('value'))identity.push(['value',node.getAttribute('value')]);
      if(identity.length)focus={tag:node.tagName,identity,start:node.selectionStart,end:node.selectionEnd,direction:node.selectionDirection};
    }
    return {scroll,focus};
  }
  function restoreUiPosition(position){
    if(!position)return;
    if(position.focus){
      const f=position.focus,node=$$('input,select,textarea',shadow).find(el=>el.tagName===f.tag&&f.identity.every(([name,value])=>el.getAttribute(name)===value));
      if(node){
        node.focus({preventScroll:true});
        if(Number.isInteger(f.start)&&Number.isInteger(f.end)&&typeof node.setSelectionRange==='function'){
          try{node.setSelectionRange(f.start,f.end,f.direction||'none');}catch{}
        }
      }
    }
    for(const saved of position.scroll){const node=$$(saved.selector,shadow)[saved.index];if(node){node.scrollTop=saved.top;node.scrollLeft=saved.left;}}
  }
  function render(options={}){
    if(!shadow)return false;
    try{renderInterface(options);interfaceRenderIssue='';return true;}
    catch(error){
      interfaceRenderIssue=error?.message||String(error);
      console.warn('[菖蒲] 面板显示失败，保留独立恢复入口。',error);
      renderRecoveryDock(interfaceRenderIssue);return false;
    }
  }
  function renderInterface(options={}){
    if(!shadow)return;
    const viewKey=uiViewKey();
    const position=!options.resetScroll&&renderedViewKey===viewKey?captureUiPosition():null;
    const statusLabel=!startupReady?(startupError?'初始化受阻':'正在初始化'):run.queue.length?`已发送 ${run.done}/${run.queue.length}`:'待命';
    shadow.innerHTML=`<style>${CSS}${extraCSS}${STUDIO_CSS}${REFERENCE_STRATEGY_CSS}${FOLDER_CSS}${REFERENCE_INPUT_CSS}${IMAGE_TXT_CSS}${COMBINATION_UI_CSS}${REFERENCE_MD_CSS}</style><div class="dock"><button class="dock-main" data-act="open">✦ 菖蒲美术工坊 · 三次元版 <span class="small">v${VERSION}</span></button><span class="dock-small">${esc(statusLabel)}</span><span class="dock-state" hidden></span>${button('stop','停止','smallbtn dock-stop')}</div>
    ${view.open?`<div class="overlay"><section class="window ${view.tab==='build'?'compact-window':''}" role="dialog" aria-label="菖蒲美术工坊 · 三次元版"><div class="header"><div class="brand"><div class="brand-icon">✦</div><div><div class="header-title">菖蒲美术工坊 · 三次元版</div><div class="small">v${VERSION}</div></div></div><div class="header-tools"><label class="zoom-label">界面大小 <select data-change="uiZoom" aria-label="界面大小">${ZOOM_LEVELS.map(n=>opt(String(n),n+'%',String(uiZoom))).join('')}</select></label>${button('close','收起面板')}</div></div>
    ${renderStartupNotice()}
    <nav class="nav">${[['build','生成'],['library','关键词库'],['references','参考图片'],['history','记录与备份'],['interval','间隔设置']].map(([id,n])=>button('tab:'+id,n,view.tab===id?'active':'')).join('')}</nav>
    <div class="body ${view.tab==='build'?'build-body':''}">${view.tab==='build'?renderBuild():view.tab==='library'?renderLibrary():view.tab==='history'?renderHistory():view.tab==='references'?renderReferences():renderInterval()}</div><div class="footer-line"><span>● ${esc(run.status||'待命')}</span><span>独立词库 / 自然语言组合</span></div></section></div>`:''}
    ${view.previewOpen?`<div class="preview-overlay"><section class="preview-modal" role="dialog" aria-modal="true" aria-label="提示词预览"><div class="preview-title"><div><strong>提示词预览</strong><div class="hint">${studioEnabled()?'整批预览；新建队列将沿用本次抽取结果。':'独立随机抽取，仅预览，不会提交生成。'}</div></div>${button('close-preview','关闭')}</div><div class="preview-scroll"><pre class="preview-text">${esc(view.preview)}</pre></div><div class="preview-footer">${button('preview','重新随机')}${button('copy-preview','复制提示词','primary')}${studioEnabled()&&view.studioPreview?.length?button('txt-preview','写入图片TXT'):''}${button('close-preview','返回')}</div></section></div>`:''}${renderReferencePreview()}${renderReferenceUseEditor()}${renderStudioReferenceEditor()}${renderImageTxtExport()}${renderCombinationEditor()}`;
    updateStatus();applyUiZoom();
    renderedViewKey=viewKey;restoreUiPosition(position);hydrateReferenceImages();
    if(options.focusReferenceAdd)$('[data-act="ref-add"]',shadow)?.focus({preventScroll:true});
  }
  function downloadJSON(obj,name){const blob=new Blob([JSON.stringify(obj,null,2)],{type:'application/json;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);}
  function exportData(){const references=referenceBackupFields();downloadJSON({application:'shobu-art-factory',schemaVersion:6,exportedAt:new Date().toISOString(),library:lib,history,intervalSettings,...references},`菖蒲_词库记录与参考图片_${new Date().toISOString().slice(0,10)}.json`);if(references.referenceRecovery)alert(references.referenceRecovery.rawAvailable?'词库与记录已导出。参考图片存档校验失败，其原数据已保留在备份的 referenceRecovery 字段中，未覆盖本机存档。':'词库与记录已导出，但参考图片存档暂时无法读取，未包含图片；本机存档未被覆盖。');}
  // Reference archive and its editable field settings are committed together.
  function commitReferenceAndStudio(records){
    const nextReferences=normalizeReferences(records);
    const ids=new Set(nextReferences.map(record=>record.id)),removed=new Set(getStoredReferences(true).filter(record=>!ids.has(record.id)).map(record=>record.id));
    const studio=ensureStudioProfiles(lib.studio,nextReferences);studio.referenceProfiles=studio.referenceProfiles.filter(profile=>!removed.has(profile.referenceId));
    const nextLibrary={...lib,studio};
    const previousLibrary=GM_getValue(LIB_KEY,undefined),previousReferences=GM_getValue(REFERENCE_KEY,undefined);
    const memoryLibrary=lib,memoryReferences=referenceImages;let referenceTouched=false,libraryTouched=false;
    try{
      referenceTouched=true;store(REFERENCE_KEY,nextReferences);
      libraryTouched=true;store(LIB_KEY,nextLibrary);
    }catch(error){
      const failed=[];
      if(libraryTouched)try{restorePhotoMixStorage(LIB_KEY,previousLibrary);}catch{failed.push('分类设定');}
      if(referenceTouched)try{restorePhotoMixStorage(REFERENCE_KEY,previousReferences);}catch{failed.push('参考图片');}
      lib=memoryLibrary;referenceImages=failed.length?null:memoryReferences;
      throw new Error('保存失败：'+(error.message||String(error))+(failed.length?'；'+failed.join('和')+'恢复失败，请保留备份后重试。':'；图片与分类设定已恢复到保存前。'));
    }
    lib=nextLibrary;referenceImages=nextReferences;resetPreview();
    return nextReferences;
  }
  function studioImportGuard(){return JSON.stringify({library:lib,quantity:lib.selection.quantity});}
  function dropStudioReferenceUi(id){
    for(const key of ['studioReferenceDrafts','studioReferenceDirty','studioReferenceJsonDrafts'])if(view[key])delete view[key][id];
    if(view.studioReferenceId===id){view.studioReferenceId='';view.studioReferenceMessage='';view.studioReferenceJson='';view.studioShowReferenceJson=false;}
  }
  function mergeImportedStudioConfig(incoming,current,references){
    // Missing combination properties mean an older package, not a request to clear
    // the user's separately managed reusable combinations.
    const specifiedSelections=studioObject(incoming?.combinationSelections)?new Set(Object.keys(incoming.combinationSelections)):new Set();
    const next=normalizeStudio(incoming),prior=normalizeStudio(current);
    const profiles=new Map(prior.referenceProfiles.map(profile=>[profile.referenceId,{...profile,enabled:false}]));
    for(const profile of next.referenceProfiles)profiles.set(profile.referenceId,profile);
    next.referenceProfiles=[...profiles.values()];
    for(const key of Object.keys(STUDIO_FIELDS)){
      const rows=new Map(prior.pools[key].map(row=>[row.value,row]));
      for(const row of next.pools[key])rows.set(row.value,row);
      next.pools[key]=[...rows.values()];
    }
    const combinations=new Map(prior.combinations.map(item=>[item.id,item]));
    for(const item of next.combinations)combinations.set(item.id,item);
    next.combinations=[...combinations.values()];
    for(const group of Object.keys(STUDIO_COMBINATION_GROUPS)){
      const id=specifiedSelections.has(group)?next.combinationSelections[group]:prior.combinationSelections[group];
      next.combinationSelections[group]=id&&next.combinations.some(item=>item.id===id&&combinationHasGroup(item,group))?id:'';
    }
    return ensureStudioProfiles(next,references);
  }

  function isStudioPackage(value){return value?.application==='shobu-reference-studio';}
  async function prepareStudioPackage(value){
    if(!isStudioPackage(value)||value.schemaVersion!==1)throw new Error('参考图库设定文件版本不支持。');
    const studio=normalizeStudio(value.studio);
    // Validate first, but retain which slots the package actually specified.
    // Normalization fills all missing slots with ''. Passing that filled map to
    // mergeImportedStudioConfig would incorrectly clear existing selections
    // when an older or partially specified package is imported.
    if(studioObject(value.studio.combinationSelections)){
      studio.combinationSelections=Object.fromEntries(Object.keys(value.studio.combinationSelections).map(group=>[group,studio.combinationSelections[group]]));
    }else delete studio.combinationSelections;
    const prepared=await preparePhotoMixPackage({application:'shobu-photo-mix',schemaVersion:1,photoMix:emptyPhotoMix(),quantity:value.quantity,referenceImages:value.referenceImages});
    return {studio,quantity:prepared.quantity,referenceImages:prepared.referenceImages};
  }


  async function importStudioBundle(value,prepare){
    if(run.running)throw new Error('请先停止任务后导入。');
    if(referenceBusy)throw new Error('参考图片正在处理，请完成后再导入。');
    const before=studioImportGuard(),prepared=await prepare(value);
    if(run.running)throw new Error('任务正在运行，请先停止。');
    if(referenceBusy)throw new Error('参考图片正在处理，请完成后再导入。');
    if(before!==studioImportGuard())throw new Error('导入期间设定已改动，请重新导入。');
    if((referenceDirty||hasDirtyStudioDraft())&&!confirm('有尚未保存的图片或生成设定，导入后放弃这些修改？'))return null;
    const currentReferences=getStoredReferences(true),merged=new Map(currentReferences.map(record=>[record.id,record]));
    for(const record of prepared.referenceImages){const previous=merged.get(record.id);merged.set(record.id,previous?{...record,createdAt:previous.createdAt}:record);}
    const nextReferences=normalizeReferences([...merged.values()]),ids=new Set(nextReferences.map(record=>record.id));
    for(const profile of prepared.studio.referenceProfiles)if(!ids.has(profile.referenceId))throw new Error('设定关联的参考图片不存在：'+profile.referenceId);
    const studio=mergeImportedStudioConfig({...prepared.studio,active:true},lib.studio,nextReferences);
    const nextLibrary={...lib,studio,selection:{...lib.selection,mode:'3d',quantity:prepared.quantity},...(prepared.photoMix?{photoMix:prepared.photoMix}:{})};
    const previousLibrary=GM_getValue(LIB_KEY,undefined),previousReferences=GM_getValue(REFERENCE_KEY,undefined);
    const memoryLibrary=lib,memoryReferences=referenceImages;let referenceTouched=false,libraryTouched=false;
    try{
      if(prepared.referenceImages.length){referenceTouched=true;store(REFERENCE_KEY,nextReferences);}
      libraryTouched=true;store(LIB_KEY,nextLibrary);
    }catch(error){
      const failed=[];
      if(libraryTouched)try{restorePhotoMixStorage(LIB_KEY,previousLibrary);}catch{failed.push('分类设定');}
      if(referenceTouched)try{restorePhotoMixStorage(REFERENCE_KEY,previousReferences);}catch{failed.push('参考图片');}
      lib=memoryLibrary;referenceImages=failed.length?null:memoryReferences;
      throw new Error('导入保存失败：'+(error.message||String(error))+(failed.length?'；'+failed.join('和')+'恢复失败，请保留原备份。':'；已恢复导入前的数据。'));
    }
    lib=nextLibrary;referenceImages=nextReferences;localFolderActive=false;try{store(LOCAL_FOLDER_ACTIVE_KEY,false);}catch{}referenceDraft=null;referenceDirty=false;referencePreview=null;
    referenceCatalogResult=null;referenceMessage='已导入参考图库与分类设定，可继续添加新图片。';
    resetPreview();resetStudioUi();view.tab='build';render();
    return {references:prepared.referenceImages.length,profiles:studio.referenceProfiles.length,categories:prepared.photoMix?.categories?.length||0};
  }
  async function importStudioPackage(value){return importStudioBundle(value,prepareStudioPackage);}
  async function importLegacyPhotoMixPackage(value){
    return importStudioBundle(value,async data=>{
      const prepared=await preparePhotoMixPackage(data),studio=migratePhotoMixToStudio(prepared.photoMix,lib.catalog);
      // A legacy clothing package had no reusable-combination selections.
      delete studio.combinationSelections;
      return {...prepared,studio};
    });
  }



/* Folder-backed reference images. All filesystem operations are initiated by the caller.
 * Test injection: storage.get(key)/set(key,value)/delete(key), window, document,
 * indexedDB, urlAPI and maxObjectURLs. No image data is placed in public records.
 */
function createLocalReferenceFolder(options = {}) {
  const REFERENCE_IMAGE_MIME=Object.freeze({
    jpg:'image/jpeg',jpeg:'image/jpeg',jpe:'image/jpeg',jfif:'image/jpeg',pjpeg:'image/jpeg',pjp:'image/jpeg',
    png:'image/png',apng:'image/apng',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',
    avif:'image/avif',svg:'image/svg+xml',ico:'image/x-icon',cur:'image/x-icon',
    tif:'image/tiff',tiff:'image/tiff',heic:'image/heic',heif:'image/heif',jxl:'image/jxl'
  });
  const REFERENCE_IMAGE_EXTENSIONS=Object.keys(REFERENCE_IMAGE_MIME);
  const REFERENCE_IMAGE_PATTERN=new RegExp('\\.('+REFERENCE_IMAGE_EXTENSIONS.join('|')+')$','i');
  const REFERENCE_IMAGE_ACCEPT=REFERENCE_IMAGE_EXTENSIONS.map(extension=>'.'+extension).join(',');
  const REFERENCE_IMAGE_FORMAT_LABEL='JPG / JPEG / JFIF、PNG / APNG、WebP、GIF、BMP、AVIF、SVG、ICO、TIFF、HEIC / HEIF、JXL';
  function isReferenceImageName(name){return REFERENCE_IMAGE_PATTERN.test(String(name||''));}
  function referenceImageMime(name){return REFERENCE_IMAGE_MIME[String(name||'').split('.').pop().toLowerCase()]||'application/octet-stream';}
  function referenceImagePickerTypes(){
    const accept={};for(const extension of REFERENCE_IMAGE_EXTENSIONS)(accept[REFERENCE_IMAGE_MIME[extension]] ||= []).push('.'+extension);
    return [{description:'图片',accept}];
  }

  const root = options.window || globalThis.window || globalThis;
  const doc = options.document || root.document;
  const urlAPI = options.urlAPI || root.URL || globalThis.URL;
  const definitions = options.fields || {
    person:{label:'人物设定'},body:{label:'体型与身材'},face:{label:'五官与妆容'},skin:{label:'肤色'},
    hairStyle:{label:'发型'},hairColor:{label:'发色'},eyeColor:{label:'瞳色'},hairAccessory:{label:'发饰与配饰'},expression:{label:'表情'},pose:{label:'姿势'},
    clothingType:{label:'服装类别'},clothingStyle:{label:'款式与形制'},clothingColor:{label:'服装配色'},clothingMaterial:{label:'面料'},clothingDetails:{label:'服装细节'},
    scene:{label:'场景'},lighting:{label:'光线'},photoStyle:{label:'摄影风格'},ratio:{label:'画幅比例'},composition:{label:'构图与镜头'}
  };
  const MAX_META_BYTES = 2 * 1024 * 1024, MAX_OPTIONS = 200, MAX_TEXT = 12000, MAX_PROMPT = 64000;
  const cacheTimeout = Math.max(10, Math.min(10000, Number(options.cacheTimeoutMs) || 2500));
  const cacheLimit = Math.max(1, Math.min(512, Number(options.maxObjectURLs) || 96));
  const storageKey = 'active-directory';
  const aliases = new Map();
  for (const [key, value] of Object.entries(definitions)) {
    aliases.set(key.toLowerCase(), key);
    if (value && value.label) aliases.set(value.label, key);
  }
  const specialAliases = new Map([
    ['title','title'],['name','title'],['名称','title'],['名字','title'],
    ['notes','notes'],['备注','notes'],['说明','notes'],
    ['prompt','prompt'],['提示词','prompt'],['原始提示词','prompt'],
    ['提示词json','promptJSON'],['promptjson','promptJSON'],['生成信息json','generationJSON'],
    ['image','image'],['图片','image'],['图片文件','image']
  ]);
  let state = {status:'idle',phase:'',lastError:'',lastNativeError:null,folderName:'',records:[],warnings:[],writable:false,source:'',revision:0,scanSummary:{images:0,paired:0,configured:0,invalid:0,missing:0}};
  let directory = null, folderId = '', index = new Map(), snapshotFiles = null, busy = false, epoch = 0;
  let cache = new Map(), pendingURLs = new Map();
  const own = (obj,key) => Object.prototype.hasOwnProperty.call(obj,key);
  const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
  const message = error => error && error.message ? error.message : String(error || '未知错误');
  const storage = options.storage || makeIDBStorage(options.indexedDB || root.indexedDB);
  const imagePattern = REFERENCE_IMAGE_PATTERN;
  const mimeFor = referenceImageMime;
  const stampOf = file => String(file.size) + ':' + String(file.lastModified || 0);
  const basename = name => String(name).replace(/\.[^.]+$/, '');
  const isSafeName = name => typeof name === 'string' && !!name && name !== '.' && name !== '..' && !/[\\/\0]/.test(name);
  const ignored = name => !isSafeName(name) || name.startsWith('.') || /^(?:__MACOSX|System Volume Information|\$RECYCLE\.BIN|Thumbs\.db|desktop\.ini)$/i.test(name);
  const hash = value => {
    let a = 2166136261, b = 2246822507;
    for (let i = 0; i < value.length; i++) {
      a = Math.imul(a ^ value.charCodeAt(i), 16777619);
      b = Math.imul(b ^ value.charCodeAt(i), 3266489909);
    }
    return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
  };
  const randomId = () => root.crypto?.randomUUID?.() || 'dir-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const resultState = () => ({...state,records:state.records.slice(),warnings:state.warnings.slice()});
  function emit(patch = {}) {
    state = {...state,...patch};
    try {
      const result = options.onChange?.(resultState());
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch (_) { /* A UI error must not turn a completed disk write into a reported write failure. */ }
  }
  async function cacheCall(action,label) {
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(action),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+'超时；本次目录仍可使用。')),cacheTimeout);})
      ]);
    } finally {clearTimeout(timer);}
  }
  function revokeAll() {
    epoch++;
    for (const value of cache.values()) { try { urlAPI.revokeObjectURL(value.url); } catch (_) {} }
    cache.clear();pendingURLs.clear();
  }
  function summarize(records){
    const result={images:records.length,paired:0,configured:0,invalid:0,missing:0};
    for(const record of records){if(record.metadataPath)result.paired++;else result.missing++;if(record.metadataState==='ready')result.configured++;if(record.metadataState==='invalid')result.invalid++;}
    return result;
  }
  function commit(scan, extra = {}) {
    const nextIndex = scan.index;
    for (const [id,value] of cache) {
      if (!nextIndex.has(id) || nextIndex.get(id).imageStamp !== value.stamp) {
        try { urlAPI.revokeObjectURL(value.url); } catch (_) {}
        cache.delete(id);
      }
    }
    index = nextIndex;
    const scanSummary={...summarize(scan.records),skippedWithoutMD:scan.skippedWithoutMD||0};
    emit({...extra,status:'ready',phase:'',lastError:'',records:scan.records,warnings:scan.warnings,scanSummary,revision:state.revision + 1});
    return resultState();
  }
  async function operation(action) {
    if (busy) throw new Error('文件夹正在处理中，请稍后再试。');
    busy = true;
    try { return await action(); }
    finally { busy = false; }
  }
  async function permission(handle, mode) {
    if (typeof handle?.queryPermission !== 'function') return 'prompt';
    try { return await handle.queryPermission({mode}); }
    catch (_) { return 'prompt'; }
  }
  function makeIDBStorage(idb) {
    async function open() {
      if (!idb) throw new Error('浏览器不支持保存目录授权；本次选择仍可使用。');
      return new Promise((resolve,reject) => {
        let request, settled = false;
        const timer=setTimeout(()=>fail(new Error('目录授权缓存打开超时。')),cacheTimeout);
        const fail = error => { if (!settled) {settled=true;clearTimeout(timer);reject(error);} };
        try { request = idb.open('shobu-reference-folder-v130',1); } catch (error) {fail(error);return;}
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('handles')) request.result.createObjectStore('handles');
        };
        request.onerror = () => fail(request.error || new Error('无法打开目录授权存储。'));
        request.onblocked = () => fail(new Error('目录授权存储被其他页面占用，请关闭旧页面后重试。'));
        request.onsuccess = () => {if (settled) request.result.close();else {settled=true;clearTimeout(timer);resolve(request.result);}};
      });
    }
    async function transact(method,key,value) {
      const db = await open();
      try {
        return await new Promise((resolve,reject) => {
          let output;
          const tx = db.transaction('handles',method === 'get' ? 'readonly' : 'readwrite');
          const timer=setTimeout(()=>{try{tx.abort();}catch{}reject(new Error('目录授权缓存操作超时。'));},cacheTimeout);
          const store = tx.objectStore('handles');
          const req = method === 'get' ? store.get(key) : method === 'set' ? store.put(value,key) : store.delete(key);
          req.onsuccess = () => {output=req.result;};
          tx.oncomplete = () => {clearTimeout(timer);resolve(output);};
          tx.onabort = tx.onerror = () => {clearTimeout(timer);reject(tx.error || req.error || new Error('目录授权保存失败。'));};
        });
      } finally { db.close(); }
    }
    return {get:key=>transact('get',key),set:(key,value)=>transact('set',key,value),delete:key=>transact('delete',key)};
  }
  function textValue(value, max, label, fallback = '') {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== 'string' || value.length > max) throw new Error(label + '应为不超过' + max + '字的文字。');
    return value.trim();
  }
  function normalizeValues(value,label) {
    const list = typeof value === 'string' ? value.split(/[|｜\r\n]+/) : value;
    if (!Array.isArray(list) || list.length > MAX_OPTIONS) throw new Error(label + '应为文字或最多200条的文字数组。');
    const out=[];
    for (const item of list) {
      if (typeof item !== 'string') throw new Error(label + '的每个候选都必须是文字。');
      const text=textValue(item,MAX_TEXT,label);
      if (text && !out.includes(text)) out.push(text);
    }
    return out;
  }
  function normalizeMetadata(raw, imageName, requireFields = false) {
    if (!isObject(raw)) throw new Error('JSON应为包含fields的对象。');
    if (raw.application !== undefined && !['shobu-local-reference','shobu-reference-settings'].includes(raw.application)) throw new Error('无法识别此JSON的application。');
    if ((raw.application !== undefined || raw.schemaVersion !== undefined) && raw.schemaVersion !== 1) throw new Error('参考图JSON版本应为1。');
    if (requireFields && !own(raw,'fields')) throw new Error('JSON缺少fields，未将其作为生成设定。');
    if (raw.image !== undefined && (!isSafeName(raw.image) || raw.image.toLowerCase() !== imageName.toLowerCase())) throw new Error('JSON/TXT中的image须为当前图片文件名，不能是其他文件、路径或网址。');
    const fields = raw.fields === undefined ? {} : raw.fields;
    if (!isObject(fields)) throw new Error('fields应为分类对象。');
    const normalized={};
    for (const key of Object.keys(fields)) {
      if (!own(definitions,key)) throw new Error('未知的生成分类：' + key);
      normalized[key]=normalizeValues(fields[key],definitions[key]?.label || key);
    }
    const prompt=raw.prompt===undefined||raw.prompt===null?'':raw.prompt;
    if(typeof prompt!=='string'||prompt.length>MAX_PROMPT)throw new Error('原始提示词应为不超过'+MAX_PROMPT+'字的文字。');
    let generation;
    if(raw.generation!==undefined){
      if(!isObject(raw.generation))throw new Error('生成信息应为JSON对象。');
      let encoded;try{encoded=JSON.stringify(raw.generation);}catch{throw new Error('生成信息不可序列化。');}
      if(encoded.length>128000)throw new Error('生成信息过大。');
      generation=JSON.parse(encoded);
    }
    return {
      title:textValue(raw.title,120,'名称',basename(imageName).slice(0,120)) || basename(imageName).slice(0,120),
      notes:textValue(raw.notes,4000,'备注'),prompt,fields:normalized,sourceUrl:normalizeSourceUrl(raw.sourceUrl),...(generation?{generation}:{})
    };
  }
  function normalizeSourceUrl(value) {
    const text=textValue(value,2048,'来源链接');if(!text)return '';
    let url;try{url=new URL(text);}catch{throw new Error('来源链接须为完整的 http:// 或 https:// 地址。');}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('来源链接只支持不含账号密码的 HTTP / HTTPS 地址。');
    return text;
  }
  function parseCombination(text,imageName) {
    if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_META_BYTES)throw new Error('组合内容无效或超过2MiB。');
    if(!text.trim())return {name:'',fields:{}};
    if(typeof options.parseCombinationText==='function'){
      const result=options.parseCombinationText(text);
      return {name:textValue(result.name,120,'组合名称'),fields:normalizeMetadata({fields:result.fields},imageName).fields};
    }
    const fields={},seen=new Set();let name='';
    for(const [i,line] of text.replace(/^\uFEFF/,'').split(/\r?\n/).entries()){
      if(!line.trim()||/^\s*#/.test(line))continue;
      const match=line.match(/^\s*([^=＝：:]+?)\s*[=＝：:]\s*(.*)$/);if(!match)throw new Error('组合第'+(i+1)+'行应为“属性=内容”。');
      const label=match[1].trim(),key=['名称','组合名称','name','Name','title'].includes(label)?'title':aliases.get(label.toLowerCase());
      if(!key)throw new Error('组合第'+(i+1)+'行包含未知属性：'+label);
      if(seen.has(key))throw new Error('组合第'+(i+1)+'行重复属性：'+label);seen.add(key);
      if(key==='title'){name=textValue(match[2],120,'组合名称');continue;}
      fields[key]=normalizeValues(match[2],definitions[key]?.label||key);
    }
    return {name,fields};
  }
  function formatCombination(metadata) {
    if(typeof options.formatCombinationText==='function')return options.formatCombinationText({name:metadata.title,fields:metadata.fields},{includeEmpty:false});
    return ['名称='+metadata.title,...Object.entries(definitions).filter(([key])=>metadata.fields[key]?.length).map(([key,definition])=>(definition.label||key)+'='+metadata.fields[key].join('|'))].join('\n');
  }
  const emptyReferenceCombinationText="名称=\n人物设定=\n体型与身材=\n五官与妆容=\n肤色=\n发型=\n发色=\n瞳色=\n发饰与配饰=\n表情=\n姿势=\n服装类别=\n款式与形制=\n服装配色=\n面料=\n服装细节=\n场景=\n光线=\n摄影风格=\n画幅比例=\n构图与镜头=";
  const referenceRandomNote="|分割随机取一个；留空表示不设置。";
  const mdSectionNames={prompt:'提示词',combinationText:'组合',notes:'备注',sourceUrl:'来源（链接）'};
  function mdHeader(line){
    const match=String(line).match(/^\s*(#{1,6}\s*)?(提示词|原始提示词|完整提示词|组合|组合设定|备注|来源(?:\s*[（(]\s*链接\s*[）)])?|来源链接|名称)\s*(?:([：:])\s*(.*))?$/);
    if(!match||(!match[1]&&!match[3]))return null;
    const label=match[2],key=/提示词$/.test(label)?'prompt':/^组合/.test(label)?'combinationText':label==='备注'?'notes':label==='名称'?'title':'sourceUrl';
    return {key,inline:match[4]||''};
  }
  function mdLayout(source){
    const normalized=source.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n'),lines=normalized.split('\n'),sections=[];let fence=null;
    for(let i=0;i<lines.length;i++){
      const mark=lines[i].match(/^\s*(`{3,}|~{3,})/);
      if(mark){if(!fence)fence={char:mark[1][0],length:mark[1].length};else if(fence.char===mark[1][0]&&mark[1].length>=fence.length)fence=null;continue;}
      if(fence)continue;
      const header=mdHeader(lines[i]);if(!header)continue;
      if(sections.some(section=>section.key===header.key))throw new Error('MD重复区块：'+(mdSectionNames[header.key]||header.key));
      sections.push({...header,start:i,end:lines.length});
    }
    for(let i=0;i<sections.length-1;i++)sections[i].end=sections[i+1].start;
    if(!sections.length)throw new Error('MD未找到“提示词：”“组合：”“备注：”或“来源（链接）：”区块。');
    return {lines,sections};
  }
  function mdSectionValue(layout,section){
    const body=layout.lines.slice(section.start+1,section.end);
    // Blank lines separating sections are Markdown framing; preserve all internal lines.
    while(body.length&&!body[body.length-1].trim())body.pop();
    let lines=section.inline?[section.inline,...body]:body;
    const opening=lines[0]?.match(/^\s*(`{3,}|~{3,})(?:text|txt|prompt|md|markdown)?\s*$/i);
    if(opening&&lines.at(-1)?.trim()===opening[1])lines=lines.slice(1,-1);
    return lines.join('\n');
  }
  function parseMD(source,imageName){
    const layout=mdLayout(source),raw={fields:{}},provided=[],warnings=[];let combinationText='';
    for(const section of layout.sections){
      const value=mdSectionValue(layout,section);provided.push(section.key);
      if(section.key==='combinationText'){
        combinationText=value;
        try{const parsed=parseCombination(value,imageName);raw.fields=parsed.fields;if(parsed.name&&!provided.includes('title'))raw.title=parsed.name;}
        catch(error){warnings.push('组合尚未载入：'+message(error));raw.fields={};}
      }else if(section.key==='sourceUrl'){
        const url=value.trim();const link=url.match(/^\[[^\]]*\]\((https?:\/\/[^\s]+)\)$/);
        try{raw.sourceUrl=normalizeSourceUrl(link?link[1]:url);}catch(error){raw.sourceUrl='';warnings.push('来源链接未载入：'+message(error));}
      }else raw[section.key]=value;
    }
    if(provided.includes('combinationText'))provided.push('fields');
    if(raw.title!==undefined&&!provided.includes('title'))provided.push('title');
    return {metadata:{...normalizeMetadata(raw,imageName),combinationText},provided,promptDefined:provided.includes('prompt'),promptFormat:'markdown',warning:warnings.join('；'),layout};
  }
  function markdownFor(metadata,existingText=''){
    const values={prompt:metadata.prompt,combinationText:metadata.combinationText?.trim()?metadata.combinationText:emptyReferenceCombinationText,notes:metadata.notes||(!metadata.combinationText?.trim()&&!existingText?referenceRandomNote:''),sourceUrl:metadata.sourceUrl||''};
    const encode=value=>{
      value=String(value||'');
      if(!value)return '';
      if(value.startsWith('\n')||value.endsWith('\n')||value.split('\n').some(line=>mdHeader(line))||/^\s*(`{3,}|~{3,})/m.test(value)){
        const longest=Math.max(2,...Array.from(value.matchAll(/`+/g),match=>match[0].length)),fence='`'.repeat(longest+1);
        return fence+'text\n'+value+'\n'+fence;
      }
      return value;
    };
    let text='';
    if(existingText){
      const layout=mdLayout(existingText),seen=new Set();let cursor=0;
      for(const section of layout.sections){
        text+=layout.lines.slice(cursor,section.start).join('\n')+(section.start>cursor?'\n':'');
        const key=section.key;seen.add(key);
        text+=(mdSectionNames[key]||'名称')+'：\n'+encode(key==='title'?metadata.title:values[key])+'\n\n';cursor=section.end;
      }
      if(cursor<layout.lines.length)text+=layout.lines.slice(cursor).join('\n');
      for(const [key,label]of Object.entries(mdSectionNames))if(!seen.has(key))text+=label+'：\n'+encode(values[key])+'\n\n';
    }else text=Object.entries(mdSectionNames).map(([key,label])=>label+'：\n'+encode(values[key])).join('\n\n')+'\n';
    let parsedName='';try{parsedName=parseCombination(metadata.combinationText||'',metadata.fileName||'image.jpg').name;}catch{}
    if(metadata.title&&metadata.title!==parsedName&&!mdLayout(text).sections.some(section=>section.key==='title'))text+='\n名称：\n'+metadata.title+'\n';
    if(new TextEncoder().encode(text).length>MAX_META_BYTES)throw new Error('MD内容超过2MiB。');
    return text;
  }
  function parseTXT(source,imageName) {
    source=source.replace(/^\uFEFF/,'');
    const identify=key=>aliases.get(key.trim().toLowerCase()) || specialAliases.get(key.trim().toLowerCase());
    const lines=source.split(/\r?\n/);
    const explicitLegacy=/^\s*#\s*shobu-(?:generation|metadata)-txt-v1\s*$/m.test(source);
    const legacyLines=lines.filter(line=>{
      const section=line.trim().match(/^\[([^\]]+)\]$/);
      if(section)return !!identify(section[1]);
      const pair=line.trim().match(/^([^=：:]+?)\s*[=：:]\s*(.*)$/);
      return !!(pair&&identify(pair[1]));
    });
    // Original prose is the normal format. Legacy keyed/section files remain readable.
    const hasLegacyShape=legacyLines.some(line=>line.includes('=') || /^\s*\[/.test(line)) || legacyLines.length>1 || (legacyLines.length===1&&lines.filter(line=>line.trim()).length===1&&!/[，。；,;]/.test(legacyLines[0]));
    if(explicitLegacy)return parseLegacyTXT(source,imageName);
    const plain={metadata:normalizeMetadata({prompt:source},imageName),warning:'',promptDefined:true,promptFormat:'plain',provided:['prompt']};
    // Unwrapped TXT is always the complete original prompt, including tagged lines.
    // Legacy attributes may still be reused, but must never consume or replace that text.
    if(hasLegacyShape){try{const legacy=parseLegacyTXT(source,imageName);plain.metadata={...legacy.metadata,notes:legacy.explicitNotes,prompt:source};plain.provided=[...new Set([...legacy.provided,'prompt'])];}catch{}}
    return plain;
  }
  function parseLegacyTXT(source,imageName) {
    const raw={fields:{}}, unknown=[], looseNotes=[];
    const serialized=/^\s*#\s*shobu-(?:generation|metadata)-txt-v1\s*$/m.test(source);
    const fullPrompt=source.match(/^\[完整提示词\]\r?$/m);
    let fullPromptText;
    if(fullPrompt){
      const offset=fullPrompt.index+fullPrompt[0].length;
      fullPromptText=source.slice(offset).replace(/^\r?\n/,'');source=source.slice(0,fullPrompt.index);
    }
    let section='';
    const identify=key=>aliases.get(key.trim().toLowerCase()) || specialAliases.get(key.trim().toLowerCase());
    function assign(key,value) {
      if(key==='promptJSON'){const parsed=JSON.parse(value);if(typeof parsed!=='string')throw new Error('提示词JSON应为JSON字符串。');raw.prompt=parsed;return;}
      if(key==='generationJSON'){raw.generation=JSON.parse(value);return;}
      if(serialized&&/^[\["]/.test(value.trim()))value=JSON.parse(value);
      if (own(definitions,key)) raw.fields[key]=[...(raw.fields[key] || []),...normalizeValues(value,definitions[key]?.label || key)];
      else if (key === 'notes' || key === 'prompt') {if(typeof value!=='string')throw new Error('备注和提示词应为文字。');raw[key]=(raw[key] ? raw[key]+'\n' : '')+value.trim();}
      else {if(typeof value!=='string')throw new Error('名称和图片文件名应为文字。');raw[key]=value.trim();}
    }
    const lines=source.replace(/^\uFEFF/,'').split(/\r?\n/);
    for (let i=0;i<lines.length;i++) {
      const line=lines[i].trim();
      if (!line || /^(?:#|\/\/)/.test(line)) continue;
      const sectionMatch=line.match(/^\[([^\]]+)\]$/);
      if (sectionMatch) {
        section=identify(sectionMatch[1]) || '';
        if (!section) unknown.push('第'+(i+1)+'行未知分类 '+sectionMatch[1]);
        continue;
      }
      const pair=line.match(/^([^=：:]+?)\s*[=：:]\s*(.*)$/);
      const key=pair ? identify(pair[1]) : '';
      if (key) {assign(key,pair[2]);section='';continue;}
      if (pair && /[=：]|[A-Za-z\u3400-\u9fff]/.test(pair[1] + (line.includes('=') ? '=' : ''))) {
        unknown.push('第'+(i+1)+'行未知属性 '+pair[1]);looseNotes.push(line);continue;
      }
      if (section) {assign(section,line);continue;}
      unknown.push('第'+(i+1)+'行未识别');looseNotes.push(line);
    }
    const explicitNotes=raw.notes||'';
    if (looseNotes.length) raw.notes=[raw.notes,...looseNotes].filter(Boolean).join('\n').slice(0,4000);
    if(fullPromptText!==undefined)raw.prompt=fullPromptText;
    const metadata=normalizeMetadata(raw,imageName);
    const warning=unknown.length ? unknown.slice(0,8).join('；')+(unknown.length>8?'；另有'+(unknown.length-8)+'行未识别':'')+'（保留为备注，不参与生成）' : '';
    return {metadata,warning,explicitNotes,promptDefined:own(raw,'prompt'),promptFormat:'legacy',provided:Object.keys(raw)};
  }
  async function readMetadataText(file) {
    if(file.size>MAX_META_BYTES)throw new Error('设定文件超过2MiB，请缩减此文件。');
    const bytes=new Uint8Array(await file.arrayBuffer());
    let encoding='utf-8',offset=0;
    if(bytes[0]===0xFF&&bytes[1]===0xFE){encoding='utf-16le';offset=2;}
    else if(bytes[0]===0xFE&&bytes[1]===0xFF){encoding='utf-16be';offset=2;}
    else if(bytes[0]===0xEF&&bytes[1]===0xBB&&bytes[2]===0xBF)offset=3;
    try{return new TextDecoder(encoding,{fatal:true}).decode(bytes.subarray(offset));}
    catch{throw new Error('设定文件编码无法读取，请用UTF-8或带BOM的UTF-16保存。');}
  }
  async function readSidecar(entry,imageEntry,isStem,stemImageCount) {
    const file=await entry.getFile();
    if (file.size>MAX_META_BYTES) throw new Error('设定文件超过2MiB，请缩减此文件。');
    const text=await readMetadataText(file);
    const format=/\.json$/i.test(entry.name)?'json':/\.md$/i.test(entry.name)?'md':'txt';
    let parsed;
    if (format==='json') {
      const raw=JSON.parse(text.replace(/^\uFEFF/,''));
      if (isStem && stemImageCount>1 && !raw?.image) throw new Error('同名不同格式图片共用此JSON；请填写image或改用完整图片文件名.json。');
      parsed={metadata:normalizeMetadata(raw,imageEntry.name,true),warning:'',promptDefined:own(raw,'prompt'),promptFormat:'json',provided:Object.keys(raw)};
    } else {
      if (isStem && stemImageCount>1) throw new Error('同名不同格式图片共用此'+format.toUpperCase()+'；请改用完整图片文件名.'+format+'。');
      parsed=format==='md'?parseMD(text,imageEntry.name):parseTXT(text,imageEntry.name);
    }
    return {...parsed,format,stamp:stampOf(file),checksum:hash(text),lastModified:file.lastModified || 0};
  }
  function selectSidecars(imageEntry, folded, stemCounts) {
    if ((folded.get(imageEntry.name.toLowerCase()) || []).length>1) return {warnings:['图片文件名大小写重名，设定关联不明确；请先重命名。']};
    const stem=basename(imageEntry.name), stemImageCount=stemCounts.get(stem.toLowerCase()) || 0;
    const result={warnings:[]};
    for(const format of ['md','json','txt']) {
      for (const [candidate,isStem] of [[imageEntry.name+'.'+format,false],[stem+'.'+format,true]]) {
        const matches=folded.get(candidate.toLowerCase()) || [];
        if(matches.length>1){result.warnings.push('设定文件大小写重名：'+candidate+'，请保留唯一文件。');break;}
        if(matches.length===1){
          if(matches[0].kind!=='file')result.warnings.push('设定名称被文件夹占用：'+candidate);
          else result[format]={entry:matches[0],isStem,stemImageCount};
          break;
        }
      }
    }
    return result;
  }
  async function buildScan(groups, id, scanWarnings = [], rootName='') {
    const records=[], nextIndex=new Map(), warnings=scanWarnings.slice();let skippedWithoutMD=0;
    for (const group of groups) {
      const entries=group.entries.filter(entry=>!ignored(entry.name));
      const folded=new Map(),stemCounts=new Map();
      for (const entry of entries) {
        const key=entry.name.toLowerCase();
        if (!folded.has(key)) folded.set(key,[]);
        folded.get(key).push(entry);
        if (entry.kind==='file' && imagePattern.test(entry.name)) {
          const stem=basename(entry.name).toLowerCase();stemCounts.set(stem,(stemCounts.get(stem) || 0)+1);
        }
      }
      for (const imageEntry of entries) {
        if (imageEntry.kind!=='file' || !imagePattern.test(imageEntry.name)) continue;
        const relativePath=group.path ? group.path+'/'+imageEntry.name : imageEntry.name;
        const selected=selectSidecars(imageEntry,folded,stemCounts);
        if(!selected.md?.entry){
          skippedWithoutMD++;
          if(selected.warnings.length)warnings.push(relativePath+'：'+selected.warnings.join('；'));
          continue;
        }
        const record={id:'ref-local-'+hash(id+'\0'+relativePath),source:'folder',relativePath,fileName:imageEntry.name,folderId:id,
          originFolder:rootName,sourceGroup:[rootName,group.path].filter(Boolean).join('/'),relativeDirectory:group.path,
          title:basename(imageEntry.name).slice(0,120),notes:'',prompt:'',combinationText:'',sourceUrl:'',fields:{},updatedAt:'',bytes:0,mime:mimeFor(imageEntry.name),metadataPath:'',metadataPaths:[],promptPath:'',settingsPath:'',mdPath:'',promptFormat:'none',metadataState:'missing',format:'none',dataUrl:'',width:0,height:0};
        const privateEntry={imageEntry,parent:group.handle,relativePath,imageStamp:'',meta:null,metas:{md:null,json:null,txt:null},validMetadata:false};
        let modified=0;
        const warn=[];
        try { const file=await imageEntry.getFile();record.bytes=file.size;modified=file.lastModified || 0;privateEntry.imageStamp=stampOf(file); }
        catch (error) { privateEntry.imageWarning='图片不可读取：'+message(error);warn.push(privateEntry.imageWarning); }
        const parsedByFormat={};
        warn.push(...selected.warnings);
        let invalid=false;
        for(const format of ['md','json','txt']) {
          const chosen=selected[format];
          if(!chosen?.entry)continue;
          const metadataPath=group.path ? group.path+'/'+chosen.entry.name : chosen.entry.name;
          record.metadataPaths.push(metadataPath);
          if(!record.metadataPath){record.metadataPath=metadataPath;record.format=format;}
          if(format==='json')record.settingsPath=metadataPath;
          if(format==='md')record.mdPath=metadataPath;
          privateEntry.metas[format]={entry:chosen.entry,valid:false};
          try {
            const parsed=await readSidecar(chosen.entry,imageEntry,chosen.isStem,chosen.stemImageCount);
            parsedByFormat[format]=parsed;
            modified=Math.max(modified,parsed.lastModified);
            privateEntry.metas[format]={entry:chosen.entry,stamp:parsed.stamp,checksum:parsed.checksum,valid:true,promptDefined:parsed.promptDefined,promptFormat:parsed.promptFormat};
            if(parsed.warning)warn.push(chosen.entry.name+'：'+parsed.warning);
          } catch (error) {invalid=true;warn.push(chosen.entry.name+' 未载入：'+message(error));}
        }
        const txt=parsedByFormat.txt, json=parsedByFormat.json,md=parsedByFormat.md;
        if(txt)Object.assign(record,txt.metadata);
        if(json){
          record.fields={...(txt?.metadata.fields||{}),...json.metadata.fields};
          for(const key of ['title','notes','sourceUrl'])if(json.provided.includes(key)||!txt?.provided.includes(key))record[key]=json.metadata[key];
          if(json.metadata.generation)record.generation=json.metadata.generation;
          if(!txt?.promptDefined)record.prompt=json.metadata.prompt;
        }
        if(txt?.promptDefined){record.prompt=txt.metadata.prompt;record.promptPath=group.path?group.path+'/'+selected.txt.entry.name:selected.txt.entry.name;record.promptFormat=txt.promptFormat;}
        else if(json?.promptDefined){record.promptPath=record.settingsPath;record.promptFormat='json';}
        if(md){
          for(const key of ['title','notes','prompt','sourceUrl','fields','combinationText'])if(md.provided.includes(key))record[key]=md.metadata[key];
          if(md.provided.includes('prompt')){record.promptPath=record.mdPath;record.promptFormat='markdown';}
          if(md.provided.includes('fields'))record.settingsPath=record.mdPath;
        }
        if(!md?.provided.includes('combinationText')&&Object.values(record.fields).some(values=>values.length))record.combinationText=formatCombination(record);
        const usable=!!record.prompt.trim()||Object.values(record.fields).some(values=>values.length);
        record.metadataState=usable?'ready':(invalid?'invalid':record.metadataPaths.length?'empty':'missing');
        privateEntry.meta=privateEntry.metas.md||privateEntry.metas.json||privateEntry.metas.txt;
        privateEntry.validMetadata=!!privateEntry.meta?.valid;
        record.updatedAt=new Date(Number.isFinite(modified)?modified:0).toISOString();
        if (warn.length) {record.warning=warn.join('；');warnings.push(relativePath+'：'+record.warning);}
        records.push(record);nextIndex.set(record.id,privateEntry);
      }
    }
    records.sort((a,b)=>a.relativePath.localeCompare(b.relativePath,'zh-CN',{numeric:true}));
    return {records,index:nextIndex,warnings,skippedWithoutMD};
  }
  async function scanHandle(handle,id) {
    const groups=[], warnings=[], stack=[{handle,path:''}];
    while (stack.length) {
      const group=stack.pop(), entries=[];
      try {
        for await (const entry of group.handle.values()) {
          if (ignored(entry.name)) continue;
          entries.push(entry);
          if (entry.kind==='directory') stack.push({handle:entry,path:group.path?group.path+'/'+entry.name:entry.name});
        }
      } catch (error) {
        if (!group.path) throw error;
        warnings.push(group.path+'：无法读取子文件夹（'+message(error)+'）');
      }
      groups.push({...group,entries});
    }
    return buildScan(groups,id,warnings,handle.name);
  }
  async function scanFiles(files,id,rootName='') {
    const groups=new Map(), warnings=[];
    for (const file of files) {
      let path=String(file.webkitRelativePath || file.name).replace(/\\/g,'/');
      const pieces=path.split('/');
      if (pieces.some(piece=>!isSafeName(piece))) {warnings.push(file.name+'：已忽略不安全的相对路径。');continue;}
      if (pieces.length>1) pieces.shift();
      if (pieces.some(ignored)) continue;
      const name=pieces.pop();
      if (!name) continue;
      const directoryPath=pieces.join('/');
      if (!groups.has(directoryPath)) groups.set(directoryPath,{path:directoryPath,handle:null,entries:[]});
      groups.get(directoryPath).entries.push({name,kind:'file',getFile:async()=>file});
    }
    return buildScan([...groups.values()],id,warnings,rootName);
  }
  async function loadCurrent() {
    if (!directory) throw new Error('请先选择本地参考图片文件夹。');
    if (await permission(directory,'read')!=='granted') {
      emit({status:'permission',writable:false});
      throw new Error('文件夹需要重新授权，请点击“重新连接”。');
    }
    const writable=await permission(directory,'readwrite')==='granted';
    emit({status:'loading',phase:'正在扫描图片与设定文件',lastError:''});
    try {return commit(await scanHandle(directory,folderId),{writable,source:'handle',folderName:directory.name});}
    catch (error) {emit({status:'error',phase:'',lastError:message(error),warnings:[...state.warnings,'扫描失败：'+message(error)]});throw error;}
  }
  async function choose({mode='read',handle=null}={}) {
    return operation(async()=>{
      if(!['read','readwrite'].includes(mode))throw new TypeError('目录权限模式无效。');
      if (!handle && typeof root.showDirectoryPicker!=='function') {const error=new Error('此浏览器不支持记住目录，请使用“选择本地文件夹”。');error.name='NotSupportedError';emit({lastError:error.message,lastNativeError:{name:error.name,message:error.message,mode}});throw error;}
      const previous=resultState();
      let chosen;
      try {const request=handle?Promise.resolve(handle):root.showDirectoryPicker({id:'shobu-references',mode});emit({status:'loading',phase:'等待选择文件夹',lastError:'',lastNativeError:null});chosen=await request;}
      catch (error) {const failure=error&&typeof error==='object'?error:new Error(message(error)),diagnostic={name:failure.name||'Error',message:message(failure),mode};emit({...previous,phase:'',lastError:'目录接口未返回文件夹（'+diagnostic.name+'）：'+diagnostic.message,lastNativeError:diagnostic});throw failure;}
      if(!chosen||chosen.kind!=='directory'||typeof chosen.values!=='function'){const error=new Error('浏览器没有返回可读取的目录，请重新选择或使用只读选择。');emit({...previous,lastError:error.message,phase:''});throw error;}
      emit({status:'loading',phase:'正在确认目录关联',lastError:''});
      let nextId=typeof options.folderId==='string'&&options.folderId?options.folderId:randomId(), persistenceWarning='';
      const prior=directory ? {handle:directory,folderId} : await cacheCall(()=>storage.get(storageKey),'读取目录授权缓存').catch(error=>{persistenceWarning=message(error);return null;});
      try {if (prior?.handle && await chosen.isSameEntry(prior.handle)) nextId=prior.folderId || nextId;} catch (_) {}
      emit({status:'loading',phase:'正在扫描图片与设定文件'});
      try {
        const scanned=await scanHandle(chosen,nextId);
        const writable=await permission(chosen,'readwrite')==='granted';
        try {await cacheCall(()=>storage.set(storageKey,{handle:chosen,folderId:nextId}),'保存目录授权缓存');}
        catch (error) {persistenceWarning='目录授权未能记住，刷新页面后需重新选择：'+message(error);}
        directory=chosen;folderId=nextId;snapshotFiles=null;revokeAll();
        if (persistenceWarning) scanned.warnings.push(persistenceWarning);
        return commit(scanned,{source:'handle',folderName:chosen.name,writable,lastNativeError:null});
      } catch (error) {emit({...previous,status:previous.source?'error':'idle',phase:'',lastError:message(error),warnings:[...previous.warnings,'读取文件夹失败：'+message(error)]});throw error;}
    });
  }
  async function restore() {
    return operation(async()=>{
      emit({status:'loading',phase:'正在恢复已关联文件夹',lastError:''});
      let saved;
      try {saved=await cacheCall(()=>storage.get(storageKey),'恢复目录授权缓存');}
      catch (error) {emit({status:'idle',phase:'',lastError:message(error),warnings:[...state.warnings,'未恢复目录授权：'+message(error)]});return resultState();}
      if (!saved?.handle || saved.handle.kind!=='directory' || typeof saved.folderId!=='string') {emit({status:'idle',phase:''});return resultState();}
      directory=saved.handle;folderId=saved.folderId;snapshotFiles=null;
      revokeAll();index=new Map();
      emit({source:'handle',folderName:directory.name,records:[],warnings:[],writable:false,status:'permission',phase:'',lastError:''});
      if (await permission(directory,'read')!=='granted') return resultState();
      try {return await loadCurrent();}
      catch (_) {return resultState();}
    });
  }
  async function reconnect({mode='read'}={}) {
    return operation(async()=>{
      if(!['read','readwrite'].includes(mode))throw new TypeError('目录权限模式无效。');
      if (!directory) throw new Error('没有可重新连接的目录，请先选择文件夹。');
      if (typeof directory.requestPermission!=='function') throw new Error('此浏览器需要重新选择文件夹。');
      let grant;
      try {grant=await directory.requestPermission({mode});}
      catch (error) {const failure=error&&typeof error==='object'?error:new Error(message(error)),diagnostic={name:failure.name||'Error',message:message(failure),mode};emit({lastError:'目录授权失败（'+diagnostic.name+'）：'+diagnostic.message,lastNativeError:diagnostic});throw failure;}
      if (grant!=='granted' && await permission(directory,'read')!=='granted') {
        emit({status:'permission',writable:false});throw new Error('未获得目录读取权限，请点击重新连接并允许访问。');
      }
      return loadCurrent();
    });
  }
  async function refresh() {
    return operation(async()=>{
      if (state.source==='files') throw new Error('只读选择是本次文件快照；新增或修改文件后，请重新选择该文件夹。');
      return loadCurrent();
    });
  }
  async function forget() {
    return operation(async()=>{
      directory=null;folderId='';snapshotFiles=null;index=new Map();revokeAll();
      let warnings=[];
      try {await cacheCall(()=>storage.delete(storageKey),'清理目录授权缓存');} catch (error) {warnings=['本次已断开，但目录授权记录未能清除；下次打开可能仍显示原目录：'+message(error)];}
      emit({status:'idle',phase:'',lastError:'',folderName:'',source:'',records:[],warnings,writable:false,scanSummary:{images:0,paired:0,configured:0,invalid:0,missing:0},revision:state.revision+1});
      return resultState();
    });
  }
  async function takeFiles(files, name, identity={}) {
    return operation(async()=>{
      const selected=Array.from(files || []);
      if (!selected.length) return null;
      const requestedId=identity?.folderId;
      if(requestedId!==undefined&&(typeof requestedId!=='string'||!requestedId||requestedId.length>200))throw new Error('文件夹标识无效。');
      const nextId=requestedId||randomId();
      emit({status:'loading',phase:'正在扫描只读目录',lastError:''});
      const displayName=name || String(selected[0].webkitRelativePath || '').split('/')[0] || '只读文件夹';
      const scanned=await scanFiles(selected,nextId,displayName);
      directory=null;folderId=nextId;snapshotFiles=null;revokeAll();
      try {await cacheCall(()=>storage.delete(storageKey),'清理旧目录授权缓存');} catch (error) {scanned.warnings.push('旧目录授权未清除：'+message(error));}
      scanned.warnings.push(options.snapshotPersistent?'图库已保留此次导入的副本；源文件有变动时请重新读取。需要同步回原目录时，请将导出的 MD 放到图片旁。':'普通读取：不保存图片副本；刷新后保留卡片与文字。使用目录关联或拖入文件夹可恢复原图访问。修改信息后，请将下载的 MD 放回原图旁。');
      return commit(scanned,{source:'files',folderName:name || String(selected[0].webkitRelativePath || '').split('/')[0] || '只读文件夹',writable:false});
    });
  }
  function chooseReadOnly() {
    if (!doc?.createElement) return Promise.reject(new Error('此环境无法打开文件选择器。'));
    return new Promise((resolve,reject)=>{
      const input=doc.createElement('input');input.type='file';input.multiple=true;input.webkitdirectory=true;
      input.setAttribute('webkitdirectory','');input.style.display='none';
      const cleanup=()=>input.remove();
      input.addEventListener('change',()=>{const files=Array.from(input.files || []);cleanup();takeFiles(files).then(resolve,reject);},{once:true});
      input.addEventListener('cancel',()=>{cleanup();resolve(null);},{once:true});
      (doc.body || doc.documentElement).appendChild(input);
      input.click();
    });
  }
  async function fileFor(id) {
    const entry=index.get(id);
    if (!entry) throw new Error('此参考图片已不在当前文件夹，请刷新列表。');
    return entry.imageEntry.getFile();
  }
  async function url(id) {
    const entry=index.get(id);
    if (!entry) throw new Error('此参考图片已不在当前文件夹。');
    if (cache.has(id)) {const value=cache.get(id);cache.delete(id);cache.set(id,value);return value.url;}
    if (pendingURLs.has(id)) return pendingURLs.get(id);
    const started=epoch;
    const task=(async()=>{
      const file=await fileFor(id);
      if (started!==epoch || index.get(id)!==entry) throw new Error('文件夹已更新，请重新载入缩略图。');
      const objectURL=urlAPI.createObjectURL(file);
      cache.set(id,{url:objectURL,stamp:entry.imageStamp});
      while (cache.size>cacheLimit) {
        const oldest=cache.keys().next().value;
        const removed=cache.get(oldest);cache.delete(oldest);
        try {urlAPI.revokeObjectURL(removed.url);} catch (_) {}
      }
      return objectURL;
    })();
    pendingURLs.set(id,task);
    try {return await task;} finally {if (pendingURLs.get(id)===task) pendingURLs.delete(id);}
  }
  async function existing(parent,name) {
    try {return await parent.getFileHandle(name,{create:false});}
    catch (error) {if (error?.name==='NotFoundError') return null;throw error;}
  }
  async function write(handle,value) {
    let stream;
    try {stream=await handle.createWritable();await stream.write(value);await stream.close();}
    catch (error) {try {await stream?.abort?.();} catch (_) {}throw error;}
  }
  function jsonFor(metadata,imageName,{includePrompt=true}={}) {
    const content={...metadata};if(!includePrompt)delete content.prompt;
    const text=JSON.stringify({application:'shobu-local-reference',schemaVersion:1,image:imageName,...content},null,2)+'\n';
    if(new TextEncoder().encode(text).length>MAX_META_BYTES) throw new Error('此图片设定超过2MiB，请缩减候选文字后再保存。');
    return text;
  }
  async function prepareSaveTarget(entry,format,name,text) {
    const matches=[];
    for await(const sibling of entry.parent.values())if(sibling.name.toLowerCase()===name.toLowerCase())matches.push(sibling);
    if(matches.length>1||matches[0]?.kind==='directory')throw new Error('目标文件名大小写重名或被文件夹占用，请先整理 '+name+' 后刷新。');
    const target=matches[0]||null,known=entry.metas[format];
    let previous=null;
    if(target){
      if(known?.entry.name!==target.name||!known.valid)throw new Error('目标'+format.toUpperCase()+'已经存在且不是当前已识别的设定，已保留原文件。请检查 '+name+' 后刷新。');
      previous=await target.getFile();
      if(previous.size>MAX_META_BYTES||hash(await readMetadataText(previous))!==known.checksum)throw new Error('此文件已在外部修改，请刷新文件夹后再保存：'+name);
    }
    return {format,name:target?.name||name,text,handle:target,previous,created:false};
  }
  async function saveSettings(id,raw) {
    return operation(async()=>{
      const entry=index.get(id), record=state.records.find(item=>item.id===id);
      if(!entry||!record)throw new Error('参考图片已移除，请刷新列表。');
      if(!isObject(raw))throw new Error('图片信息格式无效。');
      const metadata=normalizeMetadata({...record,...raw},record.fileName);
      let combinationText=record.combinationText||'';
      if(own(raw,'combinationText')){
        combinationText=raw.combinationText;
        const combination=parseCombination(combinationText,record.fileName);metadata.fields=combination.fields;
        if(combination.name&&!own(raw,'title'))metadata.title=combination.name;
      }else if(own(raw,'fields')){
        let name=metadata.title;
        try{name=parseCombination(combinationText,record.fileName).name||name;}catch{}
        combinationText=Object.values(metadata.fields).some(values=>values.length)?formatCombination({...metadata,title:name}):'';
      }
      metadata.combinationText=combinationText;
      const mdName=entry.metas.md?.entry.name||record.fileName+'.md';
      let previousText='';
      if(entry.metas.md?.valid)previousText=await readMetadataText(await entry.metas.md.entry.getFile());
      const text=markdownFor(metadata,previousText),download={name:mdName,text,type:'text/markdown;charset=utf-8'};
      if(state.source==='files'||!state.writable)return {download,downloads:[download],record:{...record,...metadata}};
      if(!entry.parent||await permission(directory,'readwrite')!=='granted'){emit({writable:false,status:'permission'});throw new Error('目录写入权限已失效，请重新连接后保存。');}
      const target=await prepareSaveTarget(entry,'md',mdName,text);let touched=false;
      try{
        if(!target.handle){
          if(await existing(entry.parent,target.name))throw new Error('同名文件刚被创建，已停止保存，请刷新后重试：'+target.name);
          target.handle=await entry.parent.getFileHandle(target.name,{create:true});target.created=true;
        }else{
          const current=await target.handle.getFile();
          if(hash(await readMetadataText(current))!==entry.metas.md.checksum)throw new Error('此文件在保存前被修改，请刷新后重试：'+target.name);
        }
        touched=true;await write(target.handle,text);
      }catch(error){
        let rollback='';
        if(touched){
          try{
            const currentText=await readMetadataText(await target.handle.getFile());
            if(target.created){if(currentText!==text&&currentText!=='')throw new Error('新文件被外部修改，已保留');await entry.parent.removeEntry(target.name);}
            else{
              const oldText=await readMetadataText(target.previous);
              if(currentText!==oldText){if(currentText!==text)throw new Error('原文件被外部修改，已保留');await write(target.handle,target.previous);}
            }
          }catch(restoreError){rollback='；未能回退 '+target.name+'：'+message(restoreError);}
        }
        throw new Error('MD保存失败：'+message(error)+rollback);
      }
      try{await loadCurrent();return state.records.find(item=>item.id===id);}
      catch(error){
        const prefix=record.relativePath.slice(0,-record.fileName.length),warning='MD已保存，目录刷新失败，请手动刷新：'+message(error);
        const next={...record,...metadata,metadataPath:prefix+mdName,mdPath:prefix+mdName,settingsPath:prefix+mdName,promptPath:prefix+mdName,promptFormat:'markdown',format:'md',metadataState:metadata.prompt.trim()||Object.values(metadata.fields).some(values=>values.length)?'ready':'empty',updatedAt:new Date().toISOString(),warning};
        const records=state.records.map(item=>item.id===id?next:item);emit({records,warnings:[...state.warnings,warning],scanSummary:summarize(records),revision:state.revision+1});return next;
      }
    });
  }

  async function writeTextSidecar(id,payload,{overwrite=false}={}) {
    return operation(async()=>{
      const entry=index.get(id),record=state.records.find(item=>item.id===id);
      if(!entry||!record)throw new Error('参考图片已移除，请刷新列表。');
      const name=payload?.name||basename(record.fileName)+'.txt',text=payload?.text;
      const allowed=[record.fileName+'.txt',basename(record.fileName)+'.txt'].map(value=>value.toLowerCase());
      if(!isSafeName(name)||!allowed.includes(name.toLowerCase()))throw new Error('TXT必须与当前图片同目录同名，不能指定其他文件或路径。');
      if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_META_BYTES)throw new Error('TXT内容无效或超过2MiB。');
      // Validate before touching a file; the full prompt is archival text, never inferred as fields.
      parseTXT(text,record.fileName);
      if(state.source!=='handle'||!entry.parent||!state.writable){const error=new Error('此目录为只读，未写入TXT；请下载后放到对应图片旁，或重新授权可写目录。');error.code='READ_ONLY';throw error;}
      if(await permission(directory,'readwrite')!=='granted'){emit({status:'permission',phase:'',writable:false});const error=new Error('文件夹写入权限已失效，请重新授权后保存TXT。');error.code='READ_ONLY';throw error;}
      const matches=[];
      for await(const sibling of entry.parent.values())if(sibling.name.toLowerCase()===name.toLowerCase())matches.push(sibling);
      if(matches.length>1||matches[0]?.kind==='directory'){const error=new Error('TXT文件名大小写重名或被文件夹占用，请先整理后刷新。');error.code='SIDECAR_NAME_CONFLICT';throw error;}
      let target=matches[0]||null,created=false;
      const relativePrefix=record.relativePath.slice(0,-record.fileName.length);
      if(target&&!overwrite){const error=new Error('同名TXT已经存在：'+relativePrefix+target.name);error.code='SIDECAR_EXISTS';error.fileName=target.name;error.relativePath=relativePrefix+target.name;throw error;}
      if(!target){target=await entry.parent.getFileHandle(name,{create:true});created=true;}
      try{await write(target,text);}
      catch(error){
        let leftover='';if(created)try{await entry.parent.removeEntry(target.name);}catch{leftover='；本次新建TXT未能清理，请检查 '+relativePrefix+target.name;}
        throw new Error('TXT保存失败：'+message(error)+leftover);
      }
      const warnings=[];let refreshed=true;
      try{await loadCurrent();}catch(error){refreshed=false;warnings.push('TXT已经保存，但目录刷新失败，请稍后刷新：'+message(error));}
      const current=state.records.find(item=>item.id===id)||record;
      const shadowedBy=current.promptPath&&current.promptPath!==relativePrefix+target.name?current.promptPath:'';
      if(shadowedBy)warnings.push('另有优先读取的原始提示词文件：'+shadowedBy+'；该文件的提示词仍优先生效。');
      return {name:target.name,relativePath:relativePrefix+target.name,record:current,shadowedBy,warnings,refreshed};
    });
  }
  function safeImportName(name) {
    const cleaned=String(name || '').replace(/[\\/\0<>:"|?*]/g,'_').replace(/^\.+/,'').trim();
    if (!cleaned || !imagePattern.test(cleaned)) throw new Error('不支持此图片扩展名。支持：'+REFERENCE_IMAGE_FORMAT_LABEL+'。');
    const ext=cleaned.match(/\.[^.]+$/)[0];
    return basename(cleaned).slice(0,120)+ext;
  }
  async function addFiles(files,metadataArray = []) {
    return operation(async()=>{
      if (!directory || state.source!=='handle' || !state.writable) throw new Error('请先关联可写的本地文件夹，再添加图片。');
      if (await permission(directory,'readwrite')!=='granted') {emit({status:'permission',writable:false});throw new Error('请重新连接文件夹并允许写入。');}
      const occupied=new Set();
      for await (const entry of directory.values()) occupied.add(entry.name.toLowerCase());
      const addedPaths=[], failed=[], supplied=Array.from(files || []);
      for (let i=0;i<supplied.length;i++) {
        const file=supplied[i];let name='';const created=[];
        try {
          const original=safeImportName(file.name), ext=original.match(/\.[^.]+$/)[0], stem=basename(original);
          const raw=metadataArray[i]||{},metadata=normalizeMetadata(raw,original);
          if(own(raw,'combinationText')){const parsed=parseCombination(raw.combinationText,original);metadata.combinationText=raw.combinationText;metadata.fields=parsed.fields;if(parsed.name&&!own(raw,'title'))metadata.title=parsed.name;}
          else metadata.combinationText=Object.values(metadata.fields).some(values=>values.length)?formatCombination(metadata):'';
          name=original;let suffix=2;
          const namesFor=value=>[value,value+'.md',basename(value)+'.md',value+'.json',value+'.txt',basename(value)+'.json',basename(value)+'.txt'];
          while(namesFor(name).some(value=>occupied.has(value.toLowerCase())))name=stem+' ('+(suffix++)+')'+ext;
          const planned=[{name,value:file},{name:name+'.md',value:markdownFor(metadata)}];
          for(const item of planned)if(await existing(directory,item.name))throw new Error('同名文件刚被创建，请重试添加。');
          for(const value of namesFor(name))occupied.add(value.toLowerCase());
          for(const item of planned){const handle=await directory.getFileHandle(item.name,{create:true});created.push(item.name);await write(handle,item.value);}
          addedPaths.push(name);
        } catch (error) {
          const leftovers=[];
          for(const createdName of created.reverse())try{await directory.removeEntry(createdName);}catch(_){leftovers.push(createdName);}
          failed.push({name:file?.name || '未命名图片',error:message(error)+(leftovers.length?'；未能清理本次新建文件：'+leftovers.join('、'):'')});
        }
      }
      let scanned;
      try {scanned=await scanHandle(directory,folderId);}
      catch(error) {
        const reason='已写入'+addedPaths.length+'张图片，'+failed.length+'张失败；更新目录列表失败，请重新连接后刷新：'+message(error);
        emit({status:'error',warnings:[...state.warnings,reason,...failed.map(item=>item.name+'：'+item.error)]});
        const failure=new Error(reason);failure.addedPaths=addedPaths;failure.failed=failed;throw failure;
      }
      if (failed.length) scanned.warnings.push(...failed.map(item=>'添加失败 '+item.name+'：'+item.error));
      commit(scanned,{status:'ready'});
      const addedSet=new Set(addedPaths);
      return {added:state.records.filter(item=>addedSet.has(item.relativePath)),failed,folderName:state.folderName};
    });
  }
  return {
    get state() {return resultState();},choose,restore,reconnect,refresh,forget,chooseReadOnly,takeFiles,
    getRecords:()=>state.records.slice(),url,file:fileFor,saveSettings,writeTextSidecar,addFiles,
    parseMD:(text,imageName='image.jpg')=>parseMD(text,imageName),
    buildMD:record=>{const metadata=normalizeMetadata(record,record.fileName||'image.jpg');metadata.combinationText=record.combinationText??(Object.values(metadata.fields).some(values=>values.length)?formatCombination(metadata):'');parseCombination(metadata.combinationText,record.fileName||'image.jpg');return markdownFor(metadata);}
  };
}

function createReferenceCollection(options={}){
  const REFERENCE_IMAGE_MIME=Object.freeze({
    jpg:'image/jpeg',jpeg:'image/jpeg',jpe:'image/jpeg',jfif:'image/jpeg',pjpeg:'image/jpeg',pjp:'image/jpeg',
    png:'image/png',apng:'image/apng',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',
    avif:'image/avif',svg:'image/svg+xml',ico:'image/x-icon',cur:'image/x-icon',
    tif:'image/tiff',tiff:'image/tiff',heic:'image/heic',heif:'image/heif',jxl:'image/jxl'
  });
  const REFERENCE_IMAGE_EXTENSIONS=Object.keys(REFERENCE_IMAGE_MIME);
  const REFERENCE_IMAGE_PATTERN=new RegExp('\\.('+REFERENCE_IMAGE_EXTENSIONS.join('|')+')$','i');
  const REFERENCE_IMAGE_ACCEPT=REFERENCE_IMAGE_EXTENSIONS.map(extension=>'.'+extension).join(',');
  const REFERENCE_IMAGE_FORMAT_LABEL='JPG / JPEG / JFIF、PNG / APNG、WebP、GIF、BMP、AVIF、SVG、ICO、TIFF、HEIC / HEIF、JXL';
  function isReferenceImageName(name){return REFERENCE_IMAGE_PATTERN.test(String(name||''));}
  function referenceImageMime(name){return REFERENCE_IMAGE_MIME[String(name||'').split('.').pop().toLowerCase()]||'application/octet-stream';}
  function referenceImagePickerTypes(){
    const accept={};for(const extension of REFERENCE_IMAGE_EXTENSIONS)(accept[REFERENCE_IMAGE_MIME[extension]] ||= []).push('.'+extension);
    return [{description:'图片',accept}];
  }

  const root=options.window||globalThis.window||globalThis,doc=options.document||root.document;
  const createFolder=options.createFolder||(typeof createLocalReferenceFolder==='function'?createLocalReferenceFolder:null);
  if(typeof createFolder!=='function')throw new Error('参考文件夹读取模块不可用。');
  const maxWait=Math.max(20,Math.min(15000,Number(options.cacheTimeoutMs)||6000));
  const cache=options.storage||makeCollectionStorage(options.indexedDB||root.indexedDB);
  const entries=new Map(),manifestKey='manifest';
  let activeId='',phase='',lastError='',lastNativeError=null,busy=false,pickerPending=false,revision=0,extraWarnings=[],restored=false;
  let collectionAliases=Object.create(null),referenceAliases=Object.create(null),mergedCount=0,refreshed=false;
  const textError=error=>error?.message||String(error||'未知错误');
  const idOK=id=>typeof id==='string'&&/^folder-[a-z0-9-]{1,90}$/.test(id);
  const randomID=()=>('folder-'+(root.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))).toLowerCase();
  const snapshot=entry=>entry.folder.state;
  const cleanName=value=>String(value||'未命名文件夹').replace(/[\0\r\n]/g,' ').slice(0,160)||'未命名文件夹';
  function uniqueName(name,except=''){
    const used=new Set([...entries.values()].filter(entry=>entry.id!==except).map(entry=>entry.name));
    const base=cleanName(name);let value=base,n=2;while(used.has(value))value=base+' ('+(n++)+')';return value;
  }
  function describe(entry){
    const state=snapshot(entry),pending=!!entry.needsRelink;
    return {id:entry.id,name:entry.name,rootName:entry.rootName,source:state.source||entry.source||'files',status:pending?'relink':state.status,writable:!pending&&!!state.writable,count:entryRecords(entry).length,cached:!!entry.cached,warning:entry.cacheWarning||'',active:entry.id===activeId,needsRelink:pending||state.status==='permission',legacyCache:!!entry.legacyCache,remembered:!!entry.nativeData};
  }
  function unavailable(entry){return entry.needsRelink||['permission','error'].includes(snapshot(entry).status);}
  function entryRecords(entry){const live=entry.folder.getRecords();return live.length||!unavailable(entry)?live:entry.savedRecords;}
  function decorate(record,entry,liveIds=null){
    const relative=String(record.relativePath||record.fileName||''),parent=relative.includes('/')?relative.slice(0,relative.lastIndexOf('/')):'';
    const label=entry.name+(parent?'/'+parent:'');
    const imageAvailable=!unavailable(entry)&&(liveIds?liveIds.has(record.id):entry.folder.getRecords().some(item=>item.id===record.id));
    return {...record,...entry.overlays[record.id],source:'folder',collectionId:entry.id,collectionName:entry.name,rootName:entry.rootName,relativeDirectory:parent,sourceGroup:entry.id+(parent?'/'+parent:''),sourceFolder:label,sourceLabel:label,imageAvailable,needsRelink:!imageAvailable};
  }
  function records(){return [...entries.values()].flatMap(entry=>{const liveIds=new Set(entry.folder.getRecords().map(record=>record.id));return entryRecords(entry).map(record=>decorate(record,entry,liveIds));});}
  function state(){
    const list=records(),current=entries.get(activeId)||entries.values().next().value;
    const warnings=[...extraWarnings];
    for(const entry of entries.values()){
      if(entry.cacheWarning)warnings.push(entry.name+'：'+entry.cacheWarning);
      for(const warning of snapshot(entry).warnings||[])warnings.push(entry.name+'：'+(typeof warning==='string'?warning:warning.message||String(warning)));
    }
    const summary={images:list.length,paired:0,configured:0,invalid:0,missing:0,skippedWithoutMD:0};
    for(const entry of entries.values())summary.skippedWithoutMD+=Number(snapshot(entry).scanSummary?.skippedWithoutMD)||0;
    for(const record of list){if(record.metadataPath)summary.paired++;else summary.missing++;if(record.metadataState==='ready')summary.configured++;if(record.metadataState==='invalid')summary.invalid++;}
    return {status:busy||pickerPending?'loading':'ready',phase,lastError,lastNativeError:lastNativeError?{...lastNativeError}:null,folderName:current?.name||'',records:list,warnings,writable:!!(current&&snapshot(current).writable),source:current?(snapshot(current).source||current.source||'files'):'',revision,scanSummary:summary,collections:[...entries.values()].map(describe),activeCollectionId:current?.id||'',cached:[...entries.values()].every(entry=>entry.cached),deduplication:{collectionAliases:{...collectionAliases},referenceAliases:{...referenceAliases},mergedCount,refreshed}};
  }
  function emit(){revision++;try{const result=options.onChange?.(state());if(result?.catch)result.catch(()=>{});}catch{}}
  async function limited(action,label){
    let timer;try{return await Promise.race([Promise.resolve().then(action),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+'超时，本次已载入的图片仍可使用。')),maxWait);})]);}finally{clearTimeout(timer);}
  }
  function makeCollectionStorage(idb){
    async function open(){
      if(!idb)throw new Error('浏览器未提供本地图库缓存，本次导入仍可使用。');
      return new Promise((resolve,reject)=>{
        let settled=false,request;const timer=setTimeout(()=>finish(new Error('打开图库缓存超时。')),maxWait);
        function finish(error){if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(request.result);}
        try{request=idb.open('shobu-reference-collections-v150',1);}catch(error){finish(error);return;}
        request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('catalog'))request.result.createObjectStore('catalog');};
        request.onerror=()=>finish(request.error||new Error('无法打开图库缓存。'));
        request.onblocked=()=>finish(new Error('图库缓存被其他页面占用。'));
        request.onsuccess=()=>{if(settled)request.result.close();else finish();};
      });
    }
    async function transact(method,key,value){
      const db=await open();try{return await new Promise((resolve,reject)=>{
        let tx,request,output,settled=false;
        const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(output);};
        const timer=setTimeout(()=>{try{tx?.abort();}catch{}finish(new Error('图库缓存操作超时。'));},maxWait);
        try{tx=db.transaction('catalog',method==='get'?'readonly':'readwrite');const store=tx.objectStore('catalog');request=method==='get'?store.get(key):method==='set'?store.put(value,key):store.delete(key);}
        catch(error){finish(error);return;}
        request.onsuccess=()=>{output=request.result;};
        tx.oncomplete=()=>finish();tx.onerror=tx.onabort=()=>finish(tx.error||request.error||new Error('图库缓存保存失败。'));
      });}finally{db.close();}
    }
    return {get:key=>transact('get',key),set:(key,value)=>transact('set',key,value),delete:key=>transact('delete',key)};
  }
  const textKeys=['title','notes','prompt','sourceUrl','combinationText','updatedAt'];
  function textPatch(raw){
    const out={};if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
    for(const key of textKeys)if(typeof raw[key]==='string')out[key]=raw[key];
    if(raw.fields&&typeof raw.fields==='object'&&!Array.isArray(raw.fields)){
      out.fields={};for(const [key,values]of Object.entries(raw.fields)){
        if(['__proto__','prototype','constructor'].includes(key)||!Array.isArray(values))continue;
        out.fields[key]=values.filter(value=>typeof value==='string');
      }
    }
    return out;
  }
  function textRecords(values){
    if(!Array.isArray(values))return [];
    return values.filter(row=>row&&typeof row==='object'&&typeof row.id==='string').map(row=>{
      const out={...textPatch(row)};
      for(const key of ['id','relativePath','fileName','mdPath','metadataPath','metadataState','mime'])if(typeof row[key]==='string')out[key]=row[key];
      for(const key of ['bytes','width','height'])if(Number.isFinite(row[key]))out[key]=row[key];
      return out;
    });
  }
  function safeOverlays(raw){
    const out=Object.create(null);if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
    for(const [id,value]of Object.entries(raw))if(/^ref-[a-z0-9-]{1,150}$/.test(id))out[id]=textPatch(value);
    return out;
  }
  function safeNativeData(value,fallbackId){
    return value?.handle?.kind==='directory'?{handle:value.handle,folderId:typeof value.folderId==='string'&&value.folderId?value.folderId:fallbackId}:null;
  }
  function safeIdentity(value){
    if(value?.version!==1||!Array.isArray(value.images))return null;
    const images=value.images.filter(row=>Array.isArray(row)&&row.length===3&&typeof row[0]==='string'&&row[0]&&!/^(?:\/|\\)|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(row[0])&&Number.isFinite(row[1])&&row[1]>=0&&Number.isFinite(row[2])).map(row=>[row[0],row[1],row[2]]).sort((a,b)=>a[0].localeCompare(b[0]));
    return images.length?{version:1,images}:null;
  }
  function safeAliases(value,kind){
    const out=Object.create(null),pattern=kind==='collection'?/^folder-[a-z0-9-]{1,90}$/:/^ref-[a-z0-9-]{1,150}$/;
    if(value&&typeof value==='object'&&!Array.isArray(value))for(const [from,to]of Object.entries(value))if(pattern.test(from)&&typeof to==='string'&&pattern.test(to)&&from!==to)out[from]=to;
    return out;
  }
  function resolveAlias(aliases,id){const seen=new Set();while(aliases[id]&&!seen.has(id)){seen.add(id);id=aliases[id];}return id;}
  function beginMutation(){mergedCount=0;refreshed=false;}
  async function captureIdentity(entry){
    const images=[];
    for(const record of entry.folder.getRecords())try{const file=await entry.folder.file(record.id);images.push([record.relativePath||record.fileName,file.size,Number(file.lastModified)||0]);}catch{}
    entry.sourceIdentity=safeIdentity({version:1,images});return entry.sourceIdentity;
  }
  function identityMatches(left,right){
    if(!left?.images.length||!right?.images.length)return false;
    const known=new Map(left.images.map(row=>[row[0],row]));let shared=0;
    for(const row of right.images){const prior=known.get(row[0]);if(!prior)continue;if(prior[1]!==row[1]||prior[2]!==row[2])return false;shared++;}
    return shared>0&&shared===Math.min(left.images.length,right.images.length);
  }
  function stableText(value){
    if(Array.isArray(value))return value.map(stableText);
    if(value&&typeof value==='object'){const result={};for(const key of Object.keys(value).sort())result[key]=stableText(value[key]);return result;}
    return value;
  }
  function recordSignature(entry){
    const rows=entryRecords(entry);if(!rows.length)return '';
    return JSON.stringify(rows.map(record=>{const row={...record,...entry.overlays[record.id]};return [row.relativePath||row.fileName,row.bytes||0,row.mdPath||row.metadataPath||'',row.title||'',row.prompt||'',row.combinationText||'',row.notes||'',row.sourceUrl||'',stableText(row.fields||{})];}).sort((a,b)=>a[0].localeCompare(b[0])));
  }
  async function sameSource(left,right){
    const a=left.nativeData?.handle,b=right.nativeData?.handle;
    if(a&&b){try{return await a.isSameEntry(b);}catch{return false;}}
    if(left.rootName!==right.rootName)return false;
    if(left.sourceIdentity&&right.sourceIdentity)return identityMatches(left.sourceIdentity,right.sourceIdentity);
    const first=recordSignature(left);return !!first&&first===recordSignature(right);
  }
  async function matchingEntries(entry){
    const matches=[];for(const other of entries.values())if(other.id!==entry.id&&!other.legacyCache&&await sameSource(entry,other))matches.push(other);return matches;
  }
  async function mergeEntries(canonical,duplicates){
    duplicates=duplicates.filter(entry=>entry.id!==canonical.id&&entries.get(entry.id)===entry&&!entry.legacyCache);if(!duplicates.length)return;
    const targetRows=new Map(entryRecords(canonical).map(row=>[row.relativePath||row.fileName,row]));
    const previousCollections={...collectionAliases},previousReferences={...referenceAliases},previousOverlays=safeOverlays(canonical.overlays),priorActive=activeId;
    for(const duplicate of duplicates){
      collectionAliases[duplicate.id]=canonical.id;
      if(!canonical.nativeData&&duplicate.nativeData)canonical.nativeData=safeNativeData({...duplicate.nativeData,folderId:referenceFolderId(canonical)},canonical.id);
      for(const row of entryRecords(duplicate)){
        const target=targetRows.get(row.relativePath||row.fileName);if(!target)continue;
        if(row.id!==target.id)referenceAliases[row.id]=target.id;
        const other=duplicate.overlays[row.id],current=canonical.overlays[target.id];
        if(other){
          const newer=!current||String(other.updatedAt||'')>String(current.updatedAt||'');
          canonical.overlays[target.id]=textPatch(newer?{...current,...other}:{...other,...current});
          if(current&&JSON.stringify(current)!==JSON.stringify(other))extraWarnings.push('已合并重复来源「'+duplicate.name+'」，保留双方已保存字段，同字段采用较新的修改。');
        }
      }
      entries.delete(duplicate.id);if(activeId===duplicate.id)activeId=canonical.id;
    }
    for(const from of Object.keys(collectionAliases))collectionAliases[from]=resolveAlias(collectionAliases,collectionAliases[from]);
    for(const from of Object.keys(referenceAliases))referenceAliases[from]=resolveAlias(referenceAliases,referenceAliases[from]);
    // Persist the survivor before removing duplicate metadata. No original file is deleted.
    const saved=await persist(canonical),manifestSaved=saved&&canonical.cached;
    if(!manifestSaved){
      collectionAliases=safeAliases(previousCollections,'collection');referenceAliases=safeAliases(previousReferences,'reference');canonical.overlays=previousOverlays;activeId=priorActive;
      for(const duplicate of duplicates)entries.set(duplicate.id,duplicate);
      extraWarnings.push('重复来源暂未清理：来源记录保存失败，保留原记录供下次重试。');emit();return;
    }
    mergedCount+=duplicates.length;
    for(const duplicate of duplicates){try{await limited(()=>cache.delete('collection:'+duplicate.id),'清理重复来源记录');}catch(error){extraWarnings.push(textError(error));}if(!duplicate.legacy)try{await duplicate.folder.forget();}catch{}}
    emit();
  }
  async function consolidateRestored(){
    for(const entry of [...entries.values()]){
      if(entries.get(entry.id)!==entry||entry.legacyCache)continue;
      const paths=JSON.stringify(entryRecords(entry).map(row=>row.relativePath||row.fileName).sort()),signature=recordSignature(entry);
      // A disk reread can legitimately add/remove images. Restore alone must not
      // discard a larger old snapshot or divergent text from an unlinked source.
      const matches=(await matchingEntries(entry)).filter(other=>paths===JSON.stringify(entryRecords(other).map(row=>row.relativePath||row.fileName).sort())&&(signature===recordSignature(other)||entry.nativeData&&other.nativeData));
      if(matches.length){
        let canonical=entry;
        const donor=matches.find(other=>other.nativeData&&!unavailable(other)&&other.folder.getRecords().length);
        if(unavailable(entry)&&donor){
          const promoted=createEntry({id:entry.id,referenceFolderId:referenceFolderId(entry),name:entry.name,rootName:entry.rootName,source:'handle',nativeData:{handle:donor.nativeData.handle,folderId:referenceFolderId(entry)}});
          try{
            await promoted.folder.restore();
            if(snapshot(promoted).status==='ready'){
              promoted.overlays=safeOverlays(entry.overlays);promoted.savedRecords=textRecords(entry.savedRecords);await captureIdentity(promoted);
              entries.set(entry.id,promoted);canonical=promoted;if(!entry.legacy)await entry.folder.forget();
            }
          }catch(error){extraWarnings.push('合并来源时原图暂未恢复：'+textError(error));}
        }
        await mergeEntries(canonical,matches);
      }
    }
  }
  function createEntry({id=randomID(),name='',rootName='',source='files',nativeData=null,legacy=false,referenceFolderId='',sourceIdentity=null}={}){
    if(!idOK(id))throw new Error('图库来源编号无效。');
    const stableId=typeof nativeData?.folderId==='string'&&nativeData.folderId?nativeData.folderId:typeof referenceFolderId==='string'&&referenceFolderId?referenceFolderId:id;
    const entry={id,referenceFolderId:stableId,name:cleanName(name||rootName),rootName:cleanName(rootName||name),source,nativeData:safeNativeData(nativeData,stableId),sourceIdentity:safeIdentity(sourceIdentity),legacy,overlays:Object.create(null),cached:false,cacheWarning:'',folder:null,needsRelink:false,legacyCache:false,relinkValidated:false,protectedPaths:[],savedRecords:[]};
    const storage={get:async key=>key==='active-directory'?entry.nativeData:null,set:async(key,value)=>{if(key==='active-directory')entry.nativeData=safeNativeData(value,entry.id);},delete:async key=>{if(key==='active-directory')entry.nativeData=null;}};
    const child={...options,createFolder:undefined,window:root,document:doc,folderId:entry.referenceFolderId,snapshotPersistent:false,onChange:()=>{if(entries.get(entry.id)===entry)emit();}};
    if(!legacy)child.storage=storage;else delete child.storage;
    entry.folder=createFolder(child);return entry;
  }
  function manifest(){return {application:'shobu-reference-collections',schemaVersion:2,activeCollectionId:activeId,collectionAliases:{...collectionAliases},referenceAliases:{...referenceAliases},collections:[...entries.values()].map(entry=>({id:entry.id,name:entry.name,rootName:entry.rootName,source:snapshot(entry).source||entry.source,legacy:entry.legacy}))};}
  function legacyPairedPaths(payload){
    const known=new Set(textRecords(payload.records).filter(row=>row.mdPath).map(row=>row.relativePath||row.fileName));
    const paths=Array.isArray(payload.files)?payload.files.map(file=>{
      const parts=String(file?.relativePath||file?.name||'').replace(/\\/g,'/').split('/');if(parts.length>1)parts.shift();return parts.join('/');
    }).filter(Boolean):[];
    const folded=new Map();for(const path of paths){const key=path.toLowerCase();folded.set(key,(folded.get(key)||0)+1);}
    for(const path of paths){
      if(!isReferenceImageName(path)||folded.get(path.toLowerCase())!==1)continue;
      const full=(path+'.md').toLowerCase(),stem=path.replace(/\.[^.]+$/,'').toLowerCase();
      if(folded.get(full)===1)known.add(path);
      else if(!folded.has(full)&&folded.get(stem+'.md')===1&&paths.filter(name=>isReferenceImageName(name)&&name.replace(/\.[^.]+$/,'').toLowerCase()===stem).length===1)known.add(path);
    }
    return [...known];
  }
  function referenceFolderId(entry){return entry?.nativeData?.folderId||entry?.folder.getRecords()[0]?.folderId||entry?.referenceFolderId||entry?.id;}
  function entryPayload(entry){
    const live=entry.folder.getRecords();if(live.length||!unavailable(entry))entry.savedRecords=textRecords(live);
    return {schemaVersion:2,id:entry.id,referenceFolderId:referenceFolderId(entry),name:entry.name,rootName:entry.rootName,source:snapshot(entry).source||entry.source,sourceIdentity:safeIdentity(entry.sourceIdentity),legacy:entry.legacy,nativeData:safeNativeData(entry.nativeData,entry.id),overlays:safeOverlays(entry.overlays),records:textRecords(entry.savedRecords),savedAt:new Date().toISOString()};
  }
  async function persist(entry){
    // Never overwrite a legacy bitmap payload merely because the page loaded.
    if(entry.legacyCache&&!entry.relinkValidated)return false;
    let payloadSaved=false;
    try{
      await limited(()=>cache.set('collection:'+entry.id,entryPayload(entry)),'保存目录关联');payloadSaved=true;
      entry.legacyCache=false;entry.relinkValidated=false;entry.protectedPaths=[];
      await limited(()=>cache.set(manifestKey,manifest()),'保存图库来源');entry.cached=true;entry.cacheWarning='';
    }catch(error){entry.cached=false;entry.cacheWarning='目录关联未能保存，刷新页面后请重新选择：'+textError(error)+(entry.legacyCache?'；旧版图片副本仍保留。':'');}
    emit();return payloadSaved;
  }
  async function persistManifest(){
    try{await limited(()=>cache.set(manifestKey,manifest()),'保存图库来源');return true;}
    catch(error){extraWarnings.push('未能记住图库来源变更：'+textError(error));emit();return false;}
  }
  function getEntryForReference(id){
    id=resolveAlias(referenceAliases,id);
    for(const entry of entries.values())if(entryRecords(entry).some(record=>record.id===id))return entry;
    throw new Error('这张参考图已不在已载入图库中，请重新导入对应文件夹。');
  }
  function activeEntry(id=activeId){id=resolveAlias(collectionAliases,id);const entry=entries.get(id)||(!id?entries.values().next().value:null);if(!entry)throw new Error('请先在参考图片中导入本地文件夹。');return entry;}
  async function prepareReplacement(entry,old){
    if(!old)return;
    entry.overlays=old.legacyCache||old.needsRelink?safeOverlays(old.overlays):Object.create(null);entry.savedRecords=textRecords(old.savedRecords);
    entry.legacyCache=old.legacyCache;entry.protectedPaths=old.protectedPaths.slice();
    if(!old.legacyCache)return;
    let sameHandle=false;
    try{sameHandle=!!(entry.nativeData?.handle&&old.nativeData?.handle&&await entry.nativeData.handle.isSameEntry(old.nativeData.handle));}catch{}
    if(!sameHandle&&entry.rootName!==old.rootName)throw new Error('请选择原文件夹「'+old.rootName+'」；此次未替换旧图库副本。');
    const live=entry.folder.getRecords(),paths=new Set(live.map(row=>row.relativePath||row.fileName));
    if(!live.length||old.protectedPaths.some(path=>!paths.has(path)))throw new Error('所选目录缺少原先配套 MD 的图片；请检查原图与同名 MD，旧图库副本保持不变。');
    entry.relinkValidated=true;
  }
  async function updateEntry(entry,old){
    await prepareReplacement(entry,old);
    entry.needsRelink=false;lastNativeError=null;entries.set(entry.id,entry);activeId=entry.id;emit();const saved=await persist(entry);
    if(old&&old!==entry&&(!old.legacy||saved)){try{await old.folder.forget();}catch{}}
    return state();
  }
  async function takeFiles(files,name,settings={}){
    if(busy)throw new Error('图库正在处理中，请稍后再试。');
    const supplied=Array.from(files||[]);if(!supplied.length){lastError='没有选择到文件；请选择包含图片的文件夹。';emit();return null;}
    const collectionId=resolveAlias(collectionAliases,typeof settings==='string'?settings:settings?.collectionId);
    let old=collectionId?entries.get(collectionId):null;if(collectionId&&!old)throw new Error('要更新的图库来源已不存在。');
    const relativePath=String(supplied[0].webkitRelativePath||'');
    const rootName=cleanName(name||(relativePath.includes('/')?relativePath.split('/')[0]:'')||'本地文件夹');
    let entry=createEntry({id:old?.id||randomID(),referenceFolderId:referenceFolderId(old),rootName,name:old?.name||uniqueName(rootName),source:'files'});
    beginMutation();busy=true;phase='正在读取图片与同名说明文件';lastError='';emit();
    try{
      // File objects live only in the child's in-memory index, never in persistent payloads.
      const selected=supplied.filter(file=>isReferenceImageName(file.name)||/\.(?:md|txt|json)$/i.test(file.name||''));
      const readable=selected.length?selected:[new (root.File||globalThis.File)([''],'__empty__.txt',{type:'text/plain'})];
      await entry.folder.takeFiles(readable,rootName,{folderId:entry.referenceFolderId});await captureIdentity(entry);
      let matches=await matchingEntries(entry);
      if(!old&&matches.length){
        old=matches[0];const temporary=entry;
        entry=createEntry({id:old.id,referenceFolderId:referenceFolderId(old),rootName,name:old.name,source:'files'});
        await entry.folder.takeFiles(readable,rootName,{folderId:entry.referenceFolderId});entry.sourceIdentity=temporary.sourceIdentity;
        await temporary.folder.forget();
      }
      if(old?.nativeData&&await sameSource(entry,old))entry.nativeData=safeNativeData({...old.nativeData,folderId:referenceFolderId(entry)},entry.id);
      refreshed=!!old;
      await updateEntry(entry,old);
      matches=matches.filter(match=>match.id!==entry.id);await mergeEntries(entry,matches);
    }catch(error){lastError='导入文件夹失败：'+textError(error);throw error;}
    finally{busy=false;phase='';emit();}
    return state();
  }
  function chooseReadOnly(settings={}){
    if(pickerPending||busy)return Promise.reject(new Error('图库正在读取或选择中，请稍候。'));
    if(!doc?.createElement)return Promise.reject(new Error('此浏览器无法打开文件夹选择器。'));
    pickerPending=true;phase='等待选择本地文件夹';lastError='';emit();
    return new Promise((resolve,reject)=>{
      let input,settled=false,reading=false;
      const cleanup=()=>{if(!input)return;input.removeEventListener?.('change',changed);input.removeEventListener?.('cancel',cancelled);input.remove();};
      const finish=(error,value)=>{if(settled)return;settled=true;cleanup();pickerPending=false;if(!busy)phase='';if(error)lastError=textError(error);emit();error?reject(error):resolve(value);};
      const read=()=>{
        if(settled||reading)return;let selected;
        try{selected=Array.from(input.files||[]);}catch(error){finish(error);return;}
        if(!selected.length){lastError='已取消文件夹选择，现有图库保留。';finish(null,null);return;}
        reading=true;cleanup();pickerPending=false;
        takeFiles(selected,undefined,settings).then(value=>finish(null,value),error=>finish(error));
      };
      function changed(){read();}
      function cancelled(){if(reading||settled)return;if(input.files?.length)read();else{lastError='已取消文件夹选择，现有图库保留。';finish(null,null);}}
      try{input=doc.createElement('input');input.type='file';input.multiple=true;input.webkitdirectory=true;input.setAttribute?.('webkitdirectory','');input.style.display='none';input.addEventListener('change',changed);input.addEventListener('cancel',cancelled);(doc.body||doc.documentElement).appendChild(input);input.click();}
      catch(error){finish(error);}
    });
  }
  function recordNativeFailure(error,mode,collectionId,operation='choose'){
    const failure=error&&typeof error==='object'?error:new Error(textError(error));
    lastNativeError={name:failure.name||'Error',message:textError(failure),mode,collectionId:collectionId||'',operation,at:new Date().toISOString()};
    lastError='目录关联失败（'+lastNativeError.name+'）：'+lastNativeError.message;
    return failure;
  }
  async function chooseDirectory(settings={},mode='read',handle=null){
    if(busy||pickerPending)throw new Error('图库正在处理中，请稍候。');
    const collectionId=resolveAlias(collectionAliases,typeof settings==='string'?settings:settings?.collectionId);let old=collectionId?entries.get(collectionId):null;
    if(collectionId&&!old)throw new Error('要更新的图库来源已不存在。');
    if(!handle&&typeof root.showDirectoryPicker!=='function'){
      const error=new Error('此浏览器不能记住目录，请使用“选择本地文件夹”；图片不会另存副本。');error.name='NotSupportedError';
      recordNativeFailure(error,mode,old?.id);emit();throw error;
    }
    let entry=createEntry({id:old?.id||randomID(),referenceFolderId:referenceFolderId(old),name:old?.name||'本地文件夹',rootName:old?.rootName||'本地文件夹',source:'handle',nativeData:old?.nativeData||null});
    beginMutation();busy=true;phase=handle?'正在读取拖入的本地文件夹':'等待选择本地原图文件夹';lastError='';lastNativeError=null;
    // Native association is optional. Start in the user click, and never fall back
    // by opening a second picker after an asynchronous native error.
    try{
      const request=entry.folder.choose({mode,handle});emit();const chosen=await request;
      if(!chosen){const error=new Error('目录接口没有返回可读取的文件夹。');error.name='AbortError';throw error;}
      entry.rootName=cleanName(chosen.folderName);entry.name=old?.name||uniqueName(entry.rootName);entry.source='handle';await captureIdentity(entry);
      let matches=await matchingEntries(entry);
      if(!old&&matches.length){
        old=matches[0];const temporary=entry,selectedHandle=entry.nativeData?.handle;
        entry=createEntry({id:old.id,referenceFolderId:referenceFolderId(old),name:old.name,rootName:temporary.rootName,source:'handle'});
        await entry.folder.choose({mode:'read',handle:selectedHandle});entry.sourceIdentity=temporary.sourceIdentity;
        await temporary.folder.forget();
      }
      refreshed=!!old;await updateEntry(entry,old);matches=matches.filter(match=>match.id!==entry.id);await mergeEntries(entry,matches);
    }catch(error){throw recordNativeFailure(error,mode,old?.id);}
    finally{busy=false;phase='';emit();}
    return state();
  }
  function chooseNative(settings={}){return chooseDirectory(settings,'read');}
  function chooseWritable(settings={}){return chooseDirectory(settings,'readwrite');}
  function takeHandle(handle,settings={}){if(handle?.kind!=='directory'||typeof handle.values!=='function')return Promise.reject(new Error('请拖入一个可读取的文件夹。'));return chooseDirectory(settings,'read',handle);}
  async function restore(){
    if(restored)return state();if(busy||pickerPending)return state();restored=true;busy=true;phase='正在恢复目录关联';lastError='';emit();
    try{
      let saved,cacheFailed=false;try{saved=await limited(()=>cache.get(manifestKey),'读取图库来源');}catch(error){cacheFailed=true;extraWarnings.push(textError(error));}
      if(saved?.application==='shobu-reference-collections'&&[1,2].includes(saved.schemaVersion)&&Array.isArray(saved.collections)){
        collectionAliases=safeAliases(saved.collectionAliases,'collection');referenceAliases=safeAliases(saved.referenceAliases,'reference');
        for(const item of saved.collections){
          if(!idOK(item?.id)||entries.has(item.id))continue;
          try{
            const payload=await limited(()=>cache.get('collection:'+item.id),'读取目录关联');
            const entry=createEntry({...item,referenceFolderId:payload?.referenceFolderId,sourceIdentity:payload?.sourceIdentity,name:payload?.name||item.name,rootName:payload?.rootName||item.rootName,source:['files','handle'].includes(payload?.source)?payload.source:item.source,legacy:typeof payload?.legacy==='boolean'?payload.legacy:!!item.legacy,nativeData:payload?.nativeData||null});
            entry.savedRecords=textRecords(payload?.records);entry.overlays=safeOverlays(payload?.overlays);
            if(payload&&Array.isArray(payload.files)){
              // Do not reconstruct Files or use stored bitmap copies for thumbnails.
              entry.legacyCache=true;entry.needsRelink=true;entry.protectedPaths=legacyPairedPaths(payload);
            }else if(entry.nativeData||entry.legacy&&entry.source==='handle'){
              await entry.folder.restore();
              entry.needsRelink=snapshot(entry).source!=='handle';
              if(entry.folder.getRecords().length){entry.source='handle';await captureIdentity(entry);}
            }else entry.needsRelink=true;
            if(!payload)entry.cacheWarning='目录关联信息缺失，请重新选择原文件夹。';
            entry.cached=!!payload;entries.set(entry.id,entry);emit();
          }catch(error){extraWarnings.push(cleanName(item.name)+'：'+textError(error));}
        }
        activeId=entries.has(saved.activeCollectionId)?saved.activeCollectionId:entries.keys().next().value||'';
        await consolidateRestored();
      }else if(!cacheFailed&&options.migrateLegacy!==false){
        try{
          const entry=createEntry({name:'旧版本地文件夹',source:'handle',legacy:true});
          const prior=await entry.folder.restore();
          if(prior.source==='handle'&&prior.folderName){entry.rootName=cleanName(prior.folderName);entry.name=uniqueName(entry.rootName);entries.set(entry.id,entry);activeId=entry.id;await persist(entry);}
        }catch(error){extraWarnings.push('旧版目录暂未恢复：'+textError(error));}
      }
    }finally{busy=false;phase='';emit();}
    return state();
  }
  function refresh(collectionId=activeId){
    const entry=activeEntry(collectionId);
    if(entry.needsRelink)return reconnect(entry.id);
    if((snapshot(entry).source||entry.source)==='files')return chooseReadOnly({collectionId:entry.id});
    return runForEntry(entry,async()=>{const result=await entry.folder.refresh();entry.overlays=Object.create(null);return result;},'正在刷新本地原文件');
  }
  function reconnect(collectionId=activeId){
    const entry=activeEntry(collectionId);
    if(entry.needsRelink)return chooseReadOnly({collectionId:entry.id});
    if((snapshot(entry).source||entry.source)==='files')return chooseReadOnly({collectionId:entry.id});
    return runForEntry(entry,async()=>{try{const result=await entry.folder.reconnect({mode:'read'});lastNativeError=null;return result;}catch(error){throw recordNativeFailure(error,'read',entry.id,'reconnect');}},'正在重新连接目录');
  }
  async function runForEntry(entry,action,label){
    if(busy||pickerPending)throw new Error('图库正在处理中，请稍候。');busy=true;phase=label;lastError='';
    let pending;try{pending=action();emit();const result=await pending;await persist(entry);return result;}
    catch(error){lastError=textError(error);throw error;}finally{busy=false;phase='';emit();}
  }
  async function forget(collectionId){
    if(busy||pickerPending)throw new Error('图库正在处理中，请稍候。');
    const removed=collectionId?[activeEntry(collectionId)]:[...entries.values()];
    for(const entry of removed)entries.delete(entry.id);if(!entries.has(activeId))activeId=entries.keys().next().value||'';
    emit();const stored=await persistManifest();
    for(const entry of removed){try{await entry.folder.forget();}catch{}if(stored)try{await limited(()=>cache.delete('collection:'+entry.id),'清理已移除图库缓存');}catch(error){extraWarnings.push(textError(error));}}
    emit();return state();
  }
  function setActiveCollection(id){activeEntry(id);activeId=id;emit();void persistManifest();return state();}
  function buildMD(record){const entry=entries.values().next().value;const folder=entry?.folder||createEntry({name:'模板'}).folder;if(typeof folder.buildMD!=='function')throw new Error('MD 模板模块不可用。');return folder.buildMD(record);}
  function saveSettings(id,raw){
    id=resolveAlias(referenceAliases,id);
    const entry=getEntryForReference(id);
    return runForEntry(entry,async()=>{
      const combined={...(entry.overlays[id]||{}),...(raw||{})};
      if(Object.hasOwn(raw||{},'fields')&&!Object.hasOwn(raw||{},'combinationText'))delete combined.combinationText;
      let result;
      if(!unavailable(entry)&&entry.folder.getRecords().some(record=>record.id===id))result=await entry.folder.saveSettings(id,combined);
      else{
        const record=entryRecords(entry).find(row=>row.id===id);if(!record)throw new Error('参考图文字记录已不存在。');
        const draft={...record,...combined};if(Object.hasOwn(raw||{},'fields')&&!Object.hasOwn(raw||{},'combinationText'))delete draft.combinationText;
        const text=entry.folder.buildMD(draft),parsed=entry.folder.parseMD(text,record.fileName).metadata;
        const normalized={...record,...parsed,title:Object.hasOwn(raw||{},'title')?raw.title:parsed.title||record.title};
        const download={name:(record.mdPath||record.metadataPath||record.fileName+'.md').split('/').pop(),text,type:'text/markdown;charset=utf-8'};
        result={download,downloads:[download],record:normalized};
      }
      if(result?.downloads?.length||result?.download){
        const normalized=result.record||{},patch={...(entry.overlays[id]||{})};
        for(const key of ['title','notes','prompt','sourceUrl','combinationText','fields'])if(Object.hasOwn(raw||{},key))patch[key]=Object.hasOwn(normalized,key)?normalized[key]:raw[key];
        if(Object.hasOwn(raw||{},'fields')&&typeof normalized.combinationText==='string')patch.combinationText=normalized.combinationText;
        if(Object.hasOwn(raw||{},'combinationText')&&normalized.fields)patch.fields=normalized.fields;
        patch.updatedAt=new Date().toISOString();entry.overlays[id]=patch;
        return {...result,record:decorate({...entryRecords(entry).find(record=>record.id===id),...normalized},entry),appliedToLibrary:true};
      }
      delete entry.overlays[id];return result;
    },'正在保存图片信息');
  }
  function readOriginal(id,method){id=resolveAlias(referenceAliases,id);const entry=getEntryForReference(id);if(unavailable(entry)||!entry.folder.getRecords().some(record=>record.id===id))return Promise.reject(new Error('图片原文件尚未关联，请重新选择原目录；提示词与组合仍可使用。'));return entry.folder[method](id);}
  return {get state(){return state();},get activeCollectionId(){return activeId;},choose:chooseReadOnly,chooseReadOnly,chooseNative,chooseWritable,takeHandle,takeFiles,restore,reconnect,refresh,forget,setActiveCollection,
    getRecords:records,getCollectionForReference:id=>describe(getEntryForReference(typeof id==='object'?id.id:id)),canWrite:id=>{try{return !!snapshot(getEntryForReference(typeof id==='object'?id.id:id)).writable;}catch{return false;}},
    url:id=>readOriginal(id,'url'),file:id=>readOriginal(id,'file'),
    saveSettings,
    writeTextSidecar:(id,payload,settings)=>{const entry=getEntryForReference(id);return runForEntry(entry,()=>entry.folder.writeTextSidecar(id,payload,settings),'正在保存提示词');},
    addFiles:(files,metadata=[])=>{const entry=activeEntry();return runForEntry(entry,()=>entry.folder.addFiles(files,metadata),'正在添加图片');},buildMD};
}


// Compatibility mapping only: preserves the full catalog separately and never builds clothing presets.
function legacyStudioField(group, sub, field) {
  if (group === '人物') {
    if (sub === '基础') {
      if (field === '体型') return 'body';
      if (field === '肤色') return 'skin';
      return ['性别', '年龄', '外貌', '气质'].includes(field) ? 'person' : null;
    }
    if (sub === '发型') {
      if (field === '发色') return 'hairColor';
      if (field === '发饰') return 'hairAccessory';
      return ['发长', '超短发造型', '短发造型', '中长发造型', '长发造型', '及腰长发造型', '发质', '刘海', '发丝状态'].includes(field) ? 'hairStyle' : null;
    }
    if (sub === '五官') {
      if (field === '瞳色') return 'eyeColor';
      return ['脸型', '眼型', '眉型', '鼻型', '唇型', '面部细节', '妆容'].includes(field) ? 'face' : null;
    }
    if (sub === '表情') return 'expression';
    if (sub === '姿势') return field === '随身物' ? 'hairAccessory' : 'pose';
    if (sub === '配饰') return ['鞋类', '腿部'].includes(field) ? 'clothingDetails' : 'hairAccessory';
  }
  if (group === '服装') return ({形制:'clothingStyle', 主色:'clothingColor', 辅色:'clothingColor', 面料:'clothingMaterial', 细节:'clothingDetails', 衣料状态:'clothingDetails'})[field] || null;
  if (group === '服装通用') return field === '图案' ? 'clothingDetails' : ['上衣颜色', '下装颜色', '鞋子颜色', '配饰颜色'].includes(field) ? 'clothingColor' : null;
  if (group === '场景') return 'scene';
  if (group === '光影与摄影') return sub === '光线' ? 'lighting' : sub === '摄影风格' ? 'photoStyle' : null;
  if (group === '分辨率与构图') return sub === '画幅' ? 'ratio' : 'composition';
  return null;
}

function legacyCatalogToStudioPools(catalog, {preserveEnabled = false} = {}) {
  const keys = ['person','body','face','skin','hairStyle','hairColor','eyeColor','hairAccessory','expression','pose','clothingType','clothingStyle','clothingColor','clothingMaterial','clothingDetails','scene','lighting','photoStyle','ratio','composition'];
  const mapped = Object.fromEntries(keys.map(key => [key, new Map()]));
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const add = (key, value, enabled = false) => {
    if (!key || !Object.hasOwn(mapped, key) || typeof value !== 'string' || !value.trim()) return;
    value = value.trim();
    const previous = mapped[key].get(value);
    mapped[key].set(value, {value, enabled: preserveEnabled && (enabled === true || previous?.enabled === true)});
  };
  const groups = object(catalog?.['3d']) ? catalog['3d'] : {};
  for (const [group, subs] of Object.entries(groups)) {
    if (!object(subs)) continue;
    for (const [sub, fields] of Object.entries(subs)) {
      if (!object(fields)) continue;
      if (group === '服装') {
        const enabled = Object.values(fields).some(rows => Array.isArray(rows) && rows.some(row => object(row) && row.enabled === true));
        add('clothingType', sub, enabled);
      }
      for (const [field, rows] of Object.entries(fields)) {
        if (!Array.isArray(rows)) continue;
        const key = legacyStudioField(group, sub, field);
        for (const row of rows) add(key, typeof row === 'string' ? row : row?.value, object(row) && row.enabled === true);
      }
    }
  }
  return Object.fromEntries(keys.map(key => [key, [...mapped[key].values()]]));
}

  // Local folder images stay on disk. GM storage only keeps keyword/profile settings.
  const LOCAL_FOLDER_ACTIVE_KEY='shobu_v130_folder_active';
  let localFolder=null,localFolderActive=read(LOCAL_FOLDER_ACTIVE_KEY,false)===true;
  let localFolderRestored=false,localFolderOperation=false,localFolderMessage='',referenceImageObserver=null,referenceImageEpoch=0;
  const REFERENCE_PAGE_SIZE=36;
  const FOLDER_CSS=`
    .reference-folder-tools{border:1px solid #d9e5ee;background:#f7fafc;border-radius:9px;padding:10px 12px;margin:10px 0;font-size:12px}
    .reference-folder-tools .buttons{margin:5px 0}.reference-use-editor{width:min(860px,95vw)}.reference-use-editor .preview-scroll{padding:14px 18px}.reference-use-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:8px}.reference-use-row{display:flex!important;align-items:flex-start;gap:9px;margin:0!important;padding:10px;border:1px solid #dce6ee;border-radius:7px}.reference-use-row input[type="checkbox"]{width:16px!important;min-width:16px!important;height:16px!important;margin:3px 0 0!important;flex:none}.reference-use-row>span{min-width:0}.reference-use-row strong{font-size:12px}.reference-use-value{display:block;font-size:12px;color:#61778a;overflow-wrap:anywhere;margin-top:4px;white-space:pre-wrap}.reference-use-row.is-empty{opacity:.55}.reference-use-editor .preview-footer{flex-wrap:wrap}.reference-folder-tools strong{overflow-wrap:anywhere}.reference-folder-drop{border:1px dashed #abc5d9;border-radius:7px;padding:12px;margin:8px 0;color:#426b86;background:#edf5fa;text-align:center}.reference-message.reference-message-warning{background:#fff3dc;color:#745b28}.studio-reference-thumbnail .reference-image-fallback{min-height:0;height:100%;padding:3px;font-size:10px;line-height:1.4}.reference-folder-tools .hint{margin:5px 0}
    .reference-folder-status{color:#54738b;overflow-wrap:anywhere}.reference-pager{display:flex;gap:8px;align-items:center;justify-content:center;flex-wrap:wrap;margin:12px 0;font-size:12px}
    .reference-grid{grid-template-columns:repeat(auto-fill,minmax(205px,1fr));align-items:start}.reference-card,.reference-card-info{min-width:0;overflow:hidden}
    .reference-thumb{display:flex;align-items:center;justify-content:center;width:100%;height:180px;min-width:0;padding:0;overflow:hidden;background:#eef3f7}
    .reference-thumb img{display:block;width:100%;height:100%;max-width:100%;object-fit:contain;object-position:center}
    .reference-card strong{display:block;white-space:normal;word-break:normal;overflow-wrap:anywhere}.reference-card-info .small{overflow-wrap:anywhere}
    .reference-preview .preview-scroll>img{display:block;max-width:100%;max-height:70vh;object-fit:contain;margin:auto}
    .reference-card-info .buttons{gap:5px}.reference-card-info .buttons button{padding:5px 8px;font-size:12px}
    .reference-editor-image img{display:block;max-width:100%;max-height:300px;object-fit:contain}
    img[data-image-error]{min-height:60px;background:#f4eae6;color:#805542;font-size:12px}
    img[data-local-reference-id][hidden],.reference-image-fallback[hidden]{display:none!important}
    .reference-image-fallback{display:flex;align-items:center;justify-content:center;min-height:110px;padding:12px;color:#60778a;background:#eef3f7;font:12px/1.6 system-ui;text-align:center;white-space:normal;overflow-wrap:anywhere}
    .keyword-tools{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px}
    @media(max-width:550px){.reference-grid{grid-template-columns:1fr 1fr}.reference-thumb{height:150px}}
  `;

  function activeStudioConfig(raw,references){
    const config=ensureStudioProfiles(raw,references),ids=new Set(references.map(record=>record.id));
    for(const profile of config.referenceProfiles)if(!ids.has(profile.referenceId))profile.enabled=false;
    return config;
  }

  function referencePage(records,kind='studio'){
    view.referencePages ||= {};const total=records.length,pages=Math.max(1,Math.ceil(total/REFERENCE_PAGE_SIZE));
    const page=Math.max(1,Math.min(pages,Number(view.referencePages[kind])||1));view.referencePages[kind]=page;
    const offset=(page-1)*REFERENCE_PAGE_SIZE;
    return {items:records.slice(offset,offset+REFERENCE_PAGE_SIZE),total,page,pages,start:total?offset+1:0,end:Math.min(total,offset+REFERENCE_PAGE_SIZE)};
  }
  function renderReferencePager(page,kind='studio'){
    if(page.pages<=1)return '';
    return `<div class="reference-pager">${button('ref-page:'+kind+':1','首页','',page.page<=1?'disabled':'')}${button('ref-page:'+kind+':'+(page.page-1),'上一页','',page.page<=1?'disabled':'')}<span>${page.start}–${page.end} / ${page.total} 张 · 第 ${page.page}/${page.pages} 页</span>${button('ref-page:'+kind+':'+(page.page+1),'下一页','',page.page>=page.pages?'disabled':'')}${button('ref-page:'+kind+':'+page.pages,'末页','',page.page>=page.pages?'disabled':'')}</div>`;
  }
  function referenceImageMarkup(record,attrs=''){
    if(record.source==='folder'&&record.imageAvailable===false)return '<span class="reference-image-fallback" role="img" aria-label="原图待关联">原图待关联 · 提示词与组合已保留</span>';
    return record.source==='folder'?`<img data-local-reference-id="${esc(record.id)}" decoding="async" ${attrs}><span class="reference-image-fallback" hidden>图片暂不可预览，MD 信息仍可使用</span>`:`<img src="${esc(record.dataUrl||'')}" decoding="async" ${attrs}>`;
  }
  function hydrateReferenceImages(){
    referenceImageObserver?.disconnect();referenceImageObserver=null;const epoch=++referenceImageEpoch;
    if(!shadow||!localFolderActive)return;
    const images=$$('img[data-local-reference-id]',shadow);if(!images.length)return;
    const load=async image=>{
      if(image.dataset.localLoading)return;image.dataset.localLoading='1';
      try{
        const url=await getLocalFolder().url(image.dataset.localReferenceId);
        if(epoch!==referenceImageEpoch||image.isConnected===false)return;
        const fallback=image.nextElementSibling;
        image.onload=()=>{image.hidden=false;if(fallback?.classList.contains('reference-image-fallback'))fallback.hidden=true;};
        image.onerror=()=>{image.dataset.imageError='1';image.alt='浏览器无法预览此格式或文件已损坏；MD 信息仍可使用';image.hidden=true;if(fallback?.classList.contains('reference-image-fallback')){fallback.hidden=false;fallback.textContent=image.alt;}};image.src=url;
      }catch(error){if(epoch===referenceImageEpoch&&image.isConnected!==false){image.dataset.imageError='1';image.alt='原图暂不可读取，请重新选择文件夹';image.title=error.message||String(error);image.hidden=true;const fallback=image.nextElementSibling;if(fallback?.classList.contains('reference-image-fallback')){fallback.hidden=false;fallback.textContent=image.alt;}}}
    };
    if(typeof IntersectionObserver==='function'){
      const observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);void load(entry.target);}},{rootMargin:'150px'});
      referenceImageObserver=observer;for(const image of images)observer.observe(image);
    }else for(const image of images)void load(image);
  }
  function canChangeReferenceSource(){
    if(referenceBusy||view.studioReferenceBusy||imageTxtExport?.busy||localFolderOperation)throw new Error('图片、TXT 或设定正在保存，请稍候。');
    if((referenceDirty||hasDirtyStudioDraft())&&!confirm('有尚未保存的图片或关键词修改，切换来源会放弃这些草稿。继续？'))return false;
    referenceDraft=null;referenceDirty=false;resetStudioUi();referencePreview=null;return true;
  }
  function onLocalFolderClick(act,id){
    if(act==='ref-page'){const [kind,num]=id.split(':');if(!['studio','archive'].includes(kind))return true;view.referencePages ||= {};view.referencePages[kind]=Math.max(1,Number(num)||1);render();return true;}
    if(act.startsWith('folder-')){void runLocalFolderAction(act.slice(7));return true;}
    if(act==='keyword-import'){importData();return true;}
    if(act==='keyword-export'){exportKeywordLibrary();return true;}
    return false;
  }
  function downloadTextPayload(payload){
    const url=URL.createObjectURL(new Blob([payload.text],{type:payload.type||'application/json;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=payload.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
  }
  async function copyStoredReferencesToFolder(){
    const folder=getLocalFolder();if(folder.state.status!=='ready'||!folder.state.writable)throw new Error('请先授权可写的本地文件夹。');
    const records=getStoredReferences(true);if(!records.length){localFolderMessage='浏览器中没有需要复制的旧存档。';return;}
    const profiles=new Map(lib.studio.referenceProfiles.map(p=>[p.referenceId,p])),files=[],metadata=[];
    // The legacy archive has a byte budget. Submit it once so a large destination is scanned only once.
    for(const record of records){
      const info=referenceDataInfo(record.dataUrl),binary=atob(record.dataUrl.slice(record.dataUrl.indexOf(',')+1));
      const file=new File([Uint8Array.from(binary,c=>c.charCodeAt(0))],record.fileName||record.id+'.'+info.extension,{type:info.mime});
      files.push(file);metadata.push({title:record.title,notes:record.notes,prompt:record.prompt,fields:profiles.get(record.id)?.fields||studioEmptyFields()});
    }
    const result=await folder.addFiles(files,metadata),count=result.added?.length||0;
    if(result.failed?.length)throw new Error('已复制 '+count+' 张；另有 '+result.failed.length+' 张失败：'+result.failed.map(item=>item.name+'：'+item.error).join('；')+'。浏览器原存档仍保留。');
    localFolderMessage='已复制 '+count+' 张到本地文件夹，原浏览器存档仍保留。新图默认不勾选。';
  }

  async function downloadLocalReference(record){
    try{const url=await getLocalFolder().url(record.id),a=document.createElement('a');a.href=url;a.download=record.fileName||'reference.webp';document.body.appendChild(a);a.click();a.remove();}
    catch(error){alert('下载失败：'+(error.message||String(error)));}
  }
  function referenceMeta(record){
    return record.source==='folder'?`${record.relativePath||record.fileName} · ${referenceSize(record.bytes||0)}`:`${record.width} × ${record.height} · ${referenceSize(record.bytes)}`;
  }

  function renderReferencePreview(){
    const record=referencePreview;if(!record||!view.open)return '';
    return `<div class="preview-overlay"><section class="preview-modal reference-preview" role="dialog" aria-modal="true" aria-label="参考图片预览"><div class="preview-title"><div><strong>${esc(record.title)}</strong><div class="hint">${esc(referenceMeta(record))}</div></div>${button('ref-close-preview','关闭')}</div><div class="preview-scroll">${referenceImageMarkup(record,`alt="${esc(record.title)}"`)}</div><div class="preview-footer">${getReferences().some(r=>r.id===record.id)?button('ref-edit:'+record.id,'信息')+button('ref-copy:'+record.id,'复制提示词')+button('studio-reference-use:'+record.id,'随机用途')+button('studio-ref:'+record.id,'编辑组合')+button('ref-download:'+record.id,'下载')+button('ref-delete:'+record.id,'删除','warn'):button('ref-download:'+record.id,'下载')}${button('ref-close-preview','返回')}</div></section></div>`;
  }

  function isKeywordPackage(value){return value?.application==='shobu-keyword-library';}
  function mergeKeywordCatalog(current,incoming){
    const next=photoCatalog(current);if(!studioObject(incoming))throw new Error('关键词分类格式无效。');
    const photo=photoCatalog(incoming)['3d'];
    for(const [group,subs] of Object.entries(photo)){
      next['3d'][group] ||= {};
      for(const [sub,fields] of Object.entries(subs)){
        next['3d'][group][sub] ||= {};
        for(const [field,rows] of Object.entries(fields)){
          const map=new Map((next['3d'][group][sub][field]||[]).map(row=>[row.value,row]));
          for(const row of rows)if(!map.has(row.value))map.set(row.value,{value:row.value,enabled:false});
          if(map.size>3000)throw new Error('同一属性最多3000条关键词。');next['3d'][group][sub][field]=[...map.values()];
        }
      }
    }
    return next;
  }
  function importKeywordLibrary(value){
    if(!isKeywordPackage(value)||value.schemaVersion!==1)throw new Error('关键词库版本不支持。');
    if(!value.catalog&&!value.studioPools)throw new Error('文件中没有关键词。');
    const next=clone(lib),before=Object.values(next.studio.pools).flat().length;
    if(value.catalog)next.catalog=mergeKeywordCatalog(next.catalog,value.catalog);
    const incoming=value.studioPools||legacyCatalogToStudioPools(value.catalog||{});studioMapKeys(incoming,'关键词库');
    for(const key of Object.keys(STUDIO_FIELDS)){
      const rows=incoming[key]||[];if(!Array.isArray(rows))throw new Error('关键词列表格式无效。');
      const map=new Map(next.studio.pools[key].map(row=>[row.value,row]));
      for(const row of rows){const text=typeof row==='string'?row:row?.value;studioText(text,STUDIO_MAX_TEXT,'关键词',true);if(!map.has(text.trim()))map.set(text.trim(),{value:text.trim(),enabled:false});}
      next.studio.pools[key]=[...map.values()];
    }
    next.studio=normalizeStudio(next.studio);if(!validLibrary(next))throw new Error('关键词库校验失败，原数据未修改。');
    store(LIB_KEY,next);lib=next;resetPreview();view.studioPoolDrafts={};view.studioPoolDirty={};render();
    return {added:Object.values(next.studio.pools).flat().length-before};
  }
  function exportKeywordLibrary(){downloadJSON({application:'shobu-keyword-library',schemaVersion:1,catalog:lib.catalog,studioPools:lib.studio.pools},'shobu_keyword_library.json');}
  function renderKeywordTools(){return `<div class="keyword-tools"><span class="hint">关键词库 · 新增词条默认不勾选，固定下拉可直接使用</span><div class="buttons" style="margin:0">${button('keyword-import','导入关键词 JSON')}${button('keyword-export','导出关键词 JSON')}</div></div>`;}
  function addReferenceFieldsToKeywords(id){
    const refs=getReferences(),record=refs.find(r=>r.id===id);if(!record)throw new Error('参考图片已不存在。');
    const config=activeStudioConfig(lib.studio,refs),profile=config.referenceProfiles.find(p=>p.referenceId===id);
    if(!profile||!Object.values(profile.fields).some(values=>values.length)){openStudioReference(id);view.studioReferenceMessage='先填写生成设定，保存后再点“归入分类”，可一次加入对应关键词分类。';render();return;}
    let count=0;for(const [key,values] of Object.entries(profile.fields)){const map=new Map(config.pools[key].map(row=>[row.value,row]));for(const value of values)if(!map.has(value)){map.set(value,{value,enabled:false});count++;}config.pools[key]=[...map.values()];}
    commitStudio(config,{redraw:false});referencePreview=null;referenceMessage='已按属性归入关键词库，新增 '+count+' 条，默认不勾选。';view.tab='references';referenceCatalogResult={mode:'3d',field:Object.keys(profile.fields).find(key=>profile.fields[key].length)||'clothingType',message:referenceMessage};render();
  }


  function clearContentData(){
    if(localFolderOperation||view.studioReferenceBusy||imageTxtExport?.busy)throw new Error('文件夹、TXT 或设定正在处理，请完成后再清空内容。');
    const previousSource=localFolderActive;
    clearContentDataBase();imageTxtExport=null;
    localFolderActive=false;try{store(LOCAL_FOLDER_ACTIVE_KEY,false);}catch{}
    try{store(REFERENCE_IMPORT_SIGNATURES_KEY,{});}catch{}view.referenceSourceFilters={};
    if(previousSource||localFolder){void getLocalFolder().forget().catch(error=>{localFolderMessage='内容已清空，但关联未完全解除：'+(error.message||String(error));render();});}
    resetPreview();render();
  }


  const SIMPLE_REFERENCE_TXT='9:16竖幅真人时装摄影，一位成年女性，柔和自然的五官，黑色长发，身穿蓝色丝绸礼服，自然站在花园中，午后柔光，真实皮肤和织物质感，三分之二身构图，无文字或水印。';
  const IMAGE_TXT_CSS=`.image-txt-modal{width:min(850px,94vw);z-index:2147483010}.image-txt-overlay{z-index:2147483010}.image-txt-modal .preview-scroll{padding:16px}.image-txt-modal label{margin:10px 0}.image-txt-modal pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.65 ui-monospace,monospace;max-height:320px;overflow:auto;background:#f5f8fb;padding:10px;border-radius:8px}.image-txt-status{padding:9px 12px;background:#edf5fc;border-radius:8px;overflow-wrap:anywhere}.reference-pair-status{font-size:11px;line-height:1.6;color:#56768e;overflow-wrap:anywhere}.reference-txt-help pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.6 ui-monospace,monospace;padding:8px;background:#edf3f8}.reference-txt-help summary{cursor:pointer}.image-txt-modal .preview-footer{flex-wrap:wrap}`;
  let imageTxtExport=null;



  function enrichHistoryEntry(entry){
    const result={...entry},index=entry.jobIndex,job=Number.isInteger(index)&&index>=0?run.queue?.[index]:null;
    if(run.batchId!==entry.batchId||!job||job.prompt!==entry.prompt||!studioObject(job.studioFields))return result;
    const fields={},sources={};
    for(const key of Object.keys(STUDIO_FIELDS)){
      if(typeof job.studioFields[key]==='string')fields[key]=job.studioFields[key];
      if(typeof job.studioSources?.[key]==='string')sources[key]=job.studioSources[key];
    }
    result.studioFields=fields;result.studioSources=sources;
    if(typeof job.studioReferenceId==='string')result.studioReferenceId=job.studioReferenceId;
    if(['whole','pool','manual'].includes(job.studioStrategy))result.studioStrategy=job.studioStrategy;
    if(Array.isArray(job.studioPoolReferenceIds))result.studioPoolReferenceIds=job.studioPoolReferenceIds.filter(id=>typeof id==='string');
    if(Number.isInteger(job.studioIndex))result.studioIndex=job.studioIndex;
    return result;
  }
  function addHistory(entry){
    const all=read(HISTORY_KEY,[]);history=Array.isArray(all)?all:[];
    const enriched=enrichHistoryEntry(entry),existing=history.find(item=>item.attemptId===entry.attemptId);
    if(!existing){history.unshift(enriched);history=history.slice(0,500);saveHistory();}
    else if(!existing.studioFields&&enriched.studioFields){Object.assign(existing,{studioFields:enriched.studioFields,studioSources:enriched.studioSources,studioReferenceId:enriched.studioReferenceId||'',studioIndex:enriched.studioIndex,studioStrategy:enriched.studioStrategy,studioPoolReferenceIds:enriched.studioPoolReferenceIds||[]});saveHistory();}
  }
  function imageTxtRecord(state=imageTxtExport){return state?.records?.[state.index||0]||null;}
  function openImageTxtExport(kind,id=''){
    if(imageTxtExport?.busy)throw new Error('TXT 正在保存，请稍候。');
    let records=[],targetId='';
    if(kind==='history'){const entry=history.find(item=>item.id===id);if(entry)records=[enrichHistoryEntry(entry)];}
    else if(kind==='preview')records=view.studioPreview?.length?view.studioPreview:[];
    else if(kind==='queue')records=run.queue||[];
    else if(kind==='reference'){
      const refs=getReferences(),record=refs.find(item=>item.id===id);if(!record)throw new Error('参考图片已不存在。');
      const profile=activeStudioConfig(lib.studio,refs).referenceProfiles.find(item=>item.referenceId===id);
      records=[{title:record.title,prompt:record.prompt||'',notes:record.notes||'',fields:profile?.fields||{},category:'参考图片',template:record.title}];
      if(record.source==='folder')targetId=id;
    }
    if(!records.length)throw new Error(kind==='preview'?'请先预览整批提示词，或在发送记录中选择一条。':'找不到对应的提示词记录。');
    imageTxtExport={kind,records:clone(records),index:0,targetId,imageName:'',imageHandle:null,busy:false,message:'',search:'',completed:false};
    if(kind==='reference'&&!targetId){const record=getReferences().find(item=>item.id===id);imageTxtExport.imageName=record?.fileName||'';}
    view.open=true;render();
  }
  function imageTxtTarget(state=imageTxtExport){
    if(!state)return null;
    if(state.targetId){if(!localFolderActive)return null;return getLocalFolder().getRecords().find(record=>record.id===state.targetId)||null;}
    return state.imageName?{fileName:state.imageName,source:'selected-file'}:null;
  }
  function imageTxtPayload(state=imageTxtExport){
    const target=imageTxtTarget(state),record=imageTxtRecord(state);if(!target||!record)throw new Error('先选择这条提示词对应的本地图片。');
    return buildReferenceMetadataTXT(record,{imageName:target.fileName,title:record.title||record.template?.slice(0,120),createdAt:new Date().toISOString(),fields:STUDIO_FIELDS,scriptVersion:VERSION,source:state.kind});
  }
  function renderImageTxtExport(){
    const state=imageTxtExport;if(!state||!view.open)return '';
    const record=imageTxtRecord(state),folder=getLocalFolder(),targets=localFolderActive?folder.getRecords():[];
    const q=state.search.trim().toLowerCase(),filtered=targets.filter(target=>target.id===state.targetId||[target.relativePath,target.title].join(' ').toLowerCase().includes(q));
    const target=imageTxtTarget(state);let payload=null,error='';try{if(target)payload=imageTxtPayload(state);}catch(e){error=e.message||String(e);}
    const direct=!!state.targetId&&folder.canWrite(state.targetId),disabled=state.busy?'disabled':'';
    const source={history:'已发送记录',preview:'当前预览（未确认生成）',queue:'当前队列（未确认每张已生成）',reference:'参考图原始提示词'}[state.kind]||state.kind;
    return `<div class="preview-overlay image-txt-overlay"><section class="preview-modal image-txt-modal" role="dialog" aria-modal="true" aria-label="给本地图片写入TXT"><div class="preview-title"><strong>给本地图片写入 TXT</strong>${button('txt-close','关闭','',disabled)}</div><div class="preview-scroll"><p class="hint">提示词来源：${esc(source)}。先选这条记录实际对应的图片，脚本不会猜测图片顺序。</p>
      ${state.records.length>1?`<label>对应提示词<select data-txt-record ${disabled}>${state.records.map((item,index)=>opt(String(index),'第 '+(index+1)+' 张 · '+(item.template||item.category||'提示词'),String(state.index))).join('')}</select></label>`:`<strong>${esc(record.title||record.template||record.category||'所选提示词')}</strong>`}
      ${targets.length?`<label>在当前文件夹中找图片<input data-txt-search value="${esc(state.search)}" placeholder="搜索文件名或名称" ${disabled}></label><label>对应图片<select data-txt-target ${disabled}><option value="">请选择对应图片</option>${filtered.map(target=>opt(target.id,target.relativePath||target.fileName,state.targetId)).join('')}</select></label>`:'<p class="hint">可先在“参考图片”中连接图片目录，之后直接选择文件写入。</p>'}
      <div class="buttons">${button('txt-pick-image','选择其他本地图片','',disabled)}${target?`<span class="hint">已选：${esc(target.relativePath||target.fileName)}</span>`:''}</div>
      ${payload?`<p>将生成：<strong>${esc(payload.name)}</strong></p><p class="hint">${direct?'点击下方按钮直接写入图片所在目录。':state.targetId?'当前文件夹只读；可下载 TXT 后放到图片旁。':'保存时会打开文件选择框，请确认保存到图片同一目录。'}</p><p class="hint">TXT 只保存上面这条原始提示词，不加入标题、JSON 或其他字段。JSON 中的拆分信息独立保留。</p>${payload.warnings.map(w=>`<p class="hint">${esc(w)}</p>`).join('')}<details><summary>查看即将写入的 TXT</summary><pre>${esc(payload.text)}</pre></details>`:''}
      ${error?`<p class="error">${esc(error)}</p>`:''}${state.message?`<p class="image-txt-status" role="status">${esc(state.message)}</p>`:''}</div><div class="preview-footer">${button('txt-download','仅下载 TXT','',state.busy||!payload?'disabled':'')}${button('txt-write',state.busy?'正在写入…':direct?'写入同名 TXT':'另存同名 TXT','primary',state.busy||!payload?'disabled':'')}${button('txt-close','返回','',disabled)}</div></section></div>`;
  }
  function pickImageForTxt(){
    const state=imageTxtExport;if(!state||state.busy)return;
    if(typeof window.showOpenFilePicker!=='function'){
      const input=document.createElement('input');input.type='file';input.accept=REFERENCE_IMAGE_ACCEPT;input.style.display='none';
      input.addEventListener('change',()=>{const file=input.files?.[0];input.remove();if(!file||state!==imageTxtExport)return;state.targetId='';state.imageName=file.name;state.imageHandle=null;state.message='图片已选择；此浏览器不能读取其所在目录，保存时请选同一文件夹。';state.completed=false;render();},{once:true});input.addEventListener('cancel',()=>input.remove(),{once:true});document.body.appendChild(input);input.click();return;
    }
    state.busy=true;
    // Native picker is invoked before awaiting so the click's user activation is preserved.
    let request;try{request=window.showOpenFilePicker({id:'shobu-generated-image',multiple:false,types:referenceImagePickerTypes()});}
    catch(error){state.busy=false;state.message=error.message||String(error);render();return;}
    render();void Promise.resolve(request).then(handles=>{if(state!==imageTxtExport)return;const handle=handles?.[0];if(!handle)return;state.targetId='';state.imageName=handle.name;state.imageHandle=handle;state.message='已选图片；保存 TXT 时请确认同目录。';state.completed=false;}).catch(error=>{if(state===imageTxtExport)state.message=error?.name==='AbortError'?'已取消图片选择。':error.message||String(error);}).finally(()=>{state.busy=false;render();});
  }
  async function writeImageTxt(){
    const state=imageTxtExport;if(!state||state.busy)return;
    let target,payload;try{target=imageTxtTarget(state);payload=imageTxtPayload(state);}catch(error){state.message=error.message||String(error);render();return;}
    if(localFolderOperation||referenceBusy||view.studioReferenceBusy){state.message='文件夹或生成设定正在保存，请完成后再试。';render();return;}
    state.busy=true;state.message='正在保存 TXT…';state.completed=false;
    try{
      if(state.targetId&&getLocalFolder().canWrite(state.targetId)){
        localFolderOperation=true;render();let result;
        try{result=await getLocalFolder().writeTextSidecar(state.targetId,payload);}
        catch(error){if(error.code!=='SIDECAR_EXISTS')throw error;if(!confirm('同名文件已存在：'+error.relativePath+'。用预览中的这份 TXT 覆盖它？')){state.message='已取消覆盖，原 TXT 保留。';return;}result=await getLocalFolder().writeTextSidecar(state.targetId,payload,{overwrite:true});}
        state.completed=true;state.message='已写入 '+result.relativePath+'。'+(result.warnings||[]).join(' ');
      }else{
        if(typeof window.showSaveFilePicker!=='function')throw new Error('此浏览器不支持直接保存到目录。请点击“仅下载 TXT”，再放到图片旁。');
        const opts={id:'shobu-generated-txt',suggestedName:payload.name,types:[{description:'TXT 原始提示词',accept:{'text/plain':['.txt']}}],excludeAcceptAllOption:true};if(state.imageHandle)opts.startIn=state.imageHandle;
        const request=window.showSaveFilePicker(opts);render();const handle=await request;
        const allowed=[target.fileName+'.txt',target.fileName.replace(/\.[^.]+$/,'')+'.txt'].map(name=>name.toLowerCase());
        if(!allowed.includes(handle.name.toLowerCase()))throw new Error('保存的文件名必须与图片同名：'+payload.name+'。尚未写入，请重新保存。');
        const stream=await handle.createWritable();
        try{await stream.write(payload.text);await stream.close();}catch(error){try{await stream.abort();}catch{}throw error;}
        state.completed=true;state.message='已保存 '+handle.name+'。若图片目录已连接，点击“刷新目录”即可读取；TXT 将作为原始提示词载入。';
      }
    }catch(error){state.message=error?.name==='AbortError'?'已取消保存，未写入 TXT。':'保存未完成：'+(error.message||String(error));}
    finally{state.busy=false;localFolderOperation=false;render();}
  }
  function onImageTxtClick(act,id){
    if(!act.startsWith('txt-'))return false;
    if(act==='txt-history'){openImageTxtExport('history',id);return true;}
    if(act==='txt-preview'){openImageTxtExport('preview');return true;}
    if(act==='txt-queue'){openImageTxtExport('queue');return true;}
    if(act==='txt-reference'){openImageTxtExport('reference',id);return true;}
    if(act==='txt-close'){if(!imageTxtExport?.busy){imageTxtExport=null;render();}return true;}
    if(act==='txt-pick-image'){pickImageForTxt();return true;}
    if(act==='txt-write'){void writeImageTxt();return true;}
    if(act==='txt-download'){const state=imageTxtExport;if(state&&!state.busy){const payload=imageTxtPayload(state);downloadTextPayload(payload);state.message='已发起 TXT 下载，请把文件放到对应图片旁。下载不代表已写入原图片目录。';render();}return true;}
    return false;
  }
  function onImageTxtInput(target){if(Object.hasOwn(target.dataset,'txtSearch')&&imageTxtExport&&!imageTxtExport.busy){imageTxtExport.search=target.value;render();return true;}return false;}
  function onImageTxtChange(target){
    const state=imageTxtExport;if(!state)return false;
    if(Object.hasOwn(target.dataset,'txtTarget')){if(state.busy)return true;state.targetId=target.value;state.imageName='';state.imageHandle=null;state.message='';state.completed=false;render();return true;}
    if(Object.hasOwn(target.dataset,'txtRecord')){if(state.busy)return true;const index=Number(target.value);if(Number.isInteger(index)&&index>=0&&index<state.records.length){state.index=index;state.targetId='';state.imageName='';state.imageHandle=null;state.message='已切换提示词，请重新选择对应图片。';state.completed=false;render();}return true;}
    return false;
  }

  // Original prompt text is an independent asset. Combinations store editable parts.
  const COMBINATION_UI_CSS=`
    .combination-selectors{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:10px 0 15px}
    .combination-selectors label{display:grid;gap:5px;font-size:12px}.combination-selectors select{width:100%;min-width:0}
    .combination-tabs{display:flex;gap:7px;margin-bottom:14px}.combination-tabs .active{background:#2876b8;color:white;border-color:#2876b8}
    .combination-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
    .combination-card{border:1px solid #d5e3ed;border-radius:10px;padding:13px;background:white;min-width:0}
    .combination-card h4{margin:0 0 7px;overflow-wrap:anywhere}.combination-card p{font-size:12px;line-height:1.7;color:#5c788c;max-height:100px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
    .combination-card .buttons{flex-wrap:wrap}.combination-card.selected{border-color:#528ebd;background:#f2f8fd}
    .combination-editor{width:min(820px,95vw)}.combination-editor .preview-scroll{padding:16px}.combination-editor .preview-footer{flex-wrap:wrap}
    .combination-fieldset{padding:0;border:0;margin:0;min-width:0}.combination-name{padding:0 12px 10px;display:grid;grid-template-columns:96px minmax(0,1fr);align-items:center;gap:8px;font-size:12px}
    .combination-original textarea{min-height:120px;width:100%;font:12px/1.8 inherit;resize:vertical;white-space:pre-wrap}
    .combination-fieldset[disabled]{opacity:.65}.combination-editor label{display:grid;gap:5px;margin:10px 0;font-size:12px}
    .combination-editor .studio-reference-fields label{margin:0}.combination-status{color:#426e56;font-size:12px;line-height:1.7}
    .combination-text-label{display:grid;gap:7px;margin:14px 0;font-size:13px}.combination-text{display:block;width:100%;min-height:320px;max-height:60vh;resize:vertical;font:13px/1.9 ui-monospace,monospace;white-space:pre-wrap;padding:12px}.combination-editor textarea.combination-text{min-height:340px}
    @media(max-width:650px){.combination-selectors{grid-template-columns:repeat(2,minmax(0,1fr))}.combination-name{grid-template-columns:1fr}}
  `;
  const HIDDEN_LOCAL_REFERENCE_KEY='shobu_v140_hidden_local_references';
  let combinationDraft=null;
  function hiddenLocalReferenceIds(){
    const value=read(HIDDEN_LOCAL_REFERENCE_KEY,[]);
    return new Set(Array.isArray(value)?value.filter(id=>typeof id==='string'&&/^ref-local-[a-z0-9-]+$/.test(id)):[]);
  }
  function visibleLocalReferences(records){const hidden=hiddenLocalReferenceIds();return records.filter(record=>!hidden.has(record.id));}
  function renderStudioCombinationSelectors(config){
    const selected=Object.values(config.combinationSelections).filter(Boolean).length;
    return `<div class="row" style="margin-top:15px"><strong>选用组合${selected?' · '+selected+' 部分':''}</strong>${button('combo-library','管理组合','link-button')}</div><div class="combination-selectors">${Object.entries(STUDIO_COMBINATION_GROUPS).map(([key,group])=>`<label>${esc(group.label)}<select data-combination-select="${esc(key)}" aria-label="${esc(group.label)}组合">${opt('','沿用参考图 / 关键词随机',config.combinationSelections[key])}${config.combinations.filter(combo=>combinationHasGroup(combo,key)).map(combo=>opt(combo.id,combo.name,config.combinationSelections[key])).join('')}</select></label>`).join('')}</div><p class="hint">同一组合可包含多部分；每个下拉只取其中对应的内容。例如人物沿用“礼服参考”，服装换成另一组合，背景再单独选择。下方手动设定优先。</p>`;
  }
  function combinationGroupsOf(combo){return Object.keys(STUDIO_COMBINATION_GROUPS).filter(group=>combinationHasGroup(combo,group));}
  function renderStudioLibrary(){
    const active=view.studioLibraryTab==='combinations'?'combinations':'keywords';
    const tabs=`<div class="combination-tabs">${button('combo-library-tab:keywords','关键词库',active==='keywords'?'active':'')}${button('combo-library-tab:combinations','组合',active==='combinations'?'active':'')}</div>`;
    if(active==='keywords')return tabs+renderStudioKeywordLibrary();
    const config=normalizeStudio(lib.studio),group=Object.hasOwn(STUDIO_COMBINATION_GROUPS,view.combinationGroup||'')?view.combinationGroup:'';
    const combinations=config.combinations.filter(combo=>!group||combinationHasGroup(combo,group));
    return tabs+`<div class="panel"><div class="row"><div><h3 style="margin:0">组合</h3><p class="hint">用“名称=…、属性=…”保存可复用的信息。可包含多部分，也可只填人物或服装；空项不属于这份组合。</p></div><div class="buttons">${button('combo-new','＋ 新建组合','primary')}${button('combo-import','导入组合')}${button('combo-export','导出组合')}${button('studio-build','返回生成')}</div></div><div class="studio-pool-fields">${button('combo-group:','全部',!group?'active':'')}${Object.entries(STUDIO_COMBINATION_GROUPS).map(([id,item])=>button('combo-group:'+id,item.label,group===id?'active':'')).join('')}</div><div class="combination-list">${combinations.map(combo=>{
      const groups=combinationGroupsOf(combo),selected=groups.length&&groups.every(key=>config.combinationSelections[key]===combo.id);
      return `<article class="combination-card ${selected?'selected':''}"><h4>${esc(combo.name)}</h4><span class="small">${groups.map(key=>esc(STUDIO_COMBINATION_GROUPS[key].label)).join(' · ')}</span><p>${esc(formatStudioCombinationText(combo,{includeEmpty:false}))}</p><div class="buttons">${button('combo-use:'+combo.id,selected?'已选用':'使用已填部分','primary')}${button('combo-edit:'+combo.id,'编辑')}${button('combo-copy:'+combo.id,'复制组合')}${button('combo-delete:'+combo.id,'删除','warn')}</div></article>`;
    }).join('')}</div>${combinations.length?'':'<div class="studio-empty">还没有组合。可从参考图片点击“整理成组合”，也可以直接新建。</div>'}</div>`;
  }
  function savedReferenceCombination(id,config=lib.studio){
    return config.combinations.find(combo=>combo.sourceReferenceId===id&&combo.group==='mixed')||null;
  }
  function referenceCombinationText(id,record,fields){
    view.referenceCombinationTexts ||= {};
    if(!Object.hasOwn(view.referenceCombinationTexts,id))view.referenceCombinationTexts[id]=formatStudioCombinationText({name:savedReferenceCombination(id)?.name||record.title,fields});
    return view.referenceCombinationTexts[id];
  }
  function updateReferenceCombinationFromFields(id,fields){
    const record=getReferences().find(item=>item.id===id);if(!record)return;
    let name=savedReferenceCombination(id)?.name||record.title;
    try{name=parseStudioCombinationText(view.referenceCombinationTexts?.[id]||'').name||name;}catch{}
    view.referenceCombinationTexts ||= {};view.referenceCombinationTexts[id]=formatStudioCombinationText({name,fields});
  }
  function openStudioReference(id){
    const records=getReferences(),record=records.find(item=>item.id===id);if(!record)throw new Error('参考图片已不存在，请重新添加。');
    const config=activeStudioConfig(lib.studio,records),profile=config.referenceProfiles.find(item=>item.referenceId===id);
    view.studioReferenceDrafts ||= {};view.referenceCombinationTexts ||= {};
    if(!view.studioReferenceDirty?.[id]){
      const saved=savedReferenceCombination(id,config),fields={...studioEmptyFields(),...clone(saved?.fields||profile.fields)};
      view.studioReferenceDrafts[id]=fields;
      view.referenceCombinationTexts[id]=formatStudioCombinationText({name:saved?.name||record.title,fields});
    }
    view.studioReferenceId=id;view.studioReferenceMessage='';view.studioReferenceJson=view.studioReferenceJsonDrafts?.[id]||'';view.studioShowReferenceJson=!!view.studioReferenceJson;
    view.open=true;view.previewOpen=false;referencePreview=null;render();
  }
  function renderStudioReferenceEditor(){
    const id=view.studioReferenceId,draft=studioReferenceDraft();if(!id||!draft||!view.open)return '';
    const record=getReferences().find(item=>item.id===id);if(!record)return '';
    const text=referenceCombinationText(id,record,draft),disabled=view.studioReferenceBusy?'disabled':'';
    return `<div class="preview-overlay"><section class="preview-modal studio-reference-editor" role="dialog" aria-modal="true" aria-label="整理成组合"><div class="preview-title"><div><strong>整理成组合 · ${esc(record.title)}</strong><div class="hint">保存一份组合，之后可整份选用，也可只取人物、服装或背景。</div></div>${button('studio-close-reference','关闭','',disabled)}</div><div class="preview-scroll"><fieldset class="combination-fieldset" ${disabled}><div class="studio-reference-header">${referenceImageMarkup(record,`alt="${esc(record.title)}" loading="lazy"`)}<div><p class="hint" style="margin-top:0">把原始提示词整理成下面的格式。每行一个属性，多个候选用 | 隔开，空项可以留空或删掉。</p><div class="buttons">${button('ref-copy:'+id,'复制原始提示词')}${button('studio-analysis-instruction','复制整理指令')}</div><p class="hint">脚本不会自动识图。需要辅助整理时，可把原文和整理指令交给模型，再粘贴结果。</p></div></div>${record.prompt?`<details class="combination-original" data-studio-detail="reference:original" ${studioDetailsOpen('reference:original',true)?'open':''}><summary>原始提示词</summary><textarea readonly aria-label="完整原始提示词">${esc(record.prompt)}</textarea></details>`:'<p class="hint">尚无原始提示词，可返回“信息”填写；也可以直接在下方填写组合。</p>'}<label class="combination-text-label">组合<textarea class="combination-text" data-reference-combination-text rows="16" maxlength="2400000" spellcheck="false" aria-label="组合内容">${esc(text)}</textarea></label><p class="hint">例如：发型=短发|低盘发。只想保存人物时，把服装、姿势、背景等其他行留空。整理组合会保留完整原始提示词。</p><details data-studio-detail="combination:legacy" ${studioDetailsOpen('combination:legacy')?'open':''}><summary class="hint">导入旧版 JSON</summary><div class="buttons">${button('studio-toggle-json','粘贴 JSON')}${button('studio-import-ref-file','选择 JSON 文件')}</div>${view.studioShowReferenceJson?`<div class="studio-json-box"><textarea data-studio-reference-json rows="5" aria-label="旧版设定 JSON">${esc(view.studioReferenceJson||'')}</textarea>${button('studio-parse-json','转换为组合','primary')}</div>`:''}</details></fieldset>${view.studioReferenceMessage?`<p class="combination-status" role="status">${esc(view.studioReferenceMessage)}</p>`:''}</div><div class="preview-footer"><span class="studio-save-status" data-studio-reference-status>${view.studioReferenceDirty?.[id]?'有未保存的修改':'新组合不会自动选用'}</span>${button('studio-save-reference',view.studioReferenceBusy?'正在保存…':'保存组合','primary',disabled)}${button('studio-close-reference','返回','',disabled)}</div></section></div>`;
  }
  function prepareReferenceCombinations(config,id,record,fields,name){
    const prior=savedReferenceCombination(id,config);
    const combo=normalizeStudioCombination({id:prior?.id||uid('combo'),name,group:'mixed',fields,sourceReferenceId:id,updatedAt:new Date().toISOString()});
    return {config:upsertStudioCombination(config,combo),count:1,combo};
  }
  async function saveReferenceCombinations(){
    const id=view.studioReferenceId;if(!id||view.studioReferenceBusy||localFolderOperation)return;
    let filesSaved=false;
    try{
      const pending=view.studioReferenceJsonDrafts?.[id];if(pending?.trim())applyStudioReferenceJson(pending);
      const record=getReferences().find(item=>item.id===id);if(!record)throw new Error('参考图已不存在。');
      const parsed=parseStudioCombinationText(referenceCombinationText(id,record,studioReferenceDraft())),fields=validateStudioReferenceFields(parsed.fields),name=parsed.name;
      prepareReferenceCombinations(studioUiConfig(),id,record,fields,name);
      view.studioReferenceBusy=true;view.studioReferenceMessage='正在保存组合…';render();
      let downloaded=[];
      if(record.source==='folder'){
        const result=await getLocalFolder().saveSettings(id,{title:record.title,notes:record.notes,fields,combinationText:formatStudioCombinationText({name,fields}),sourceUrl:record.sourceUrl||''});
        downloaded=result?.downloads||(result?.download?[result.download]:[]);for(const payload of downloaded)downloadTextPayload(payload);filesSaved=!downloaded.length;
      }
      const prepared=prepareReferenceCombinations(studioUiConfig(),id,record,fields,name),profile=prepared.config.referenceProfiles.find(item=>item.referenceId===id);
      if(record.source!=='folder'||!downloaded.length)profile.fields=clone(fields);
      commitStudio(prepared.config,{redraw:false});
      view.studioReferenceDrafts[id]=clone(fields);view.referenceCombinationTexts[id]=formatStudioCombinationText({name,fields});
      delete view.studioReferenceDirty?.[id];delete view.studioReferenceJsonDrafts?.[id];view.studioShowReferenceJson=false;
      view.studioReferenceMessage='已保留组合「'+name+'」。生成时可整份使用，也可只选其中一部分。'+(downloaded.length?'组合 MD 已下载；请放回图片旁后更新来源。':'');resetPreview();
    }catch(error){view.studioReferenceMessage=(filesSaved?'图片旁的拆分信息已保存；组合库保存失败，草稿仍保留：':'保存失败，草稿仍保留：')+(error.message||String(error));alert(view.studioReferenceMessage);}
    finally{view.studioReferenceBusy=false;render();}
  }
  function saveStudioReference(){void saveReferenceCombinations();}
  function openCombinationEditor(id=''){
    if(combinationDraft?.dirty&&!confirm('组合有未保存的修改，放弃后继续？'))return;
    const config=normalizeStudio(lib.studio),old=id?config.combinations.find(combo=>combo.id===id):null;if(id&&!old)throw new Error('组合已不存在。');
    combinationDraft={...(old?clone(old):{id:uid('combo'),name:'新组合',group:'mixed',fields:{},sourceReferenceId:'',updatedAt:''}),text:formatStudioCombinationText(old||{name:'新组合',fields:{}}),dirty:false,isNew:!old};
    view.open=true;render();
  }
  function renderCombinationEditor(){
    const draft=combinationDraft;if(!draft||!view.open)return '';
    return `<div class="preview-overlay"><section class="preview-modal combination-editor" role="dialog" aria-modal="true" aria-label="编辑组合"><div class="preview-title"><strong>${draft.isNew?'新建':'编辑'}组合</strong>${button('combo-close','关闭')}</div><div class="preview-scroll"><p class="hint">第一行写名称；每行“属性=内容”，候选用 | 分隔，空项不参与。可以只保存人物，也可以同时包含服装、背景等。</p><label>组合<textarea class="combination-text" data-combination-text rows="18" maxlength="2400000" spellcheck="false">${esc(draft.text)}</textarea></label></div><div class="preview-footer"><span class="studio-save-status">${draft.dirty?'有未保存的修改':''}</span>${button('combo-save','保存组合','primary')}${button('combo-close','取消')}</div></section></div>`;
  }
  function importCombinations(){
    const input=document.createElement('input');input.type='file';input.accept='.json,.txt,application/json,text/plain';
    input.addEventListener('change',async()=>{try{
      const file=input.files?.[0];if(!file)return;if(file.size>8*1024*1024)throw new Error('组合文件过大。');
      const text=await file.text();let rows;
      if(/\.txt$/i.test(file.name||'')||!/^\s*\{/.test(text)){const parsed=parseStudioCombinationText(text);rows=[{...parsed,id:uid('combo'),group:'mixed',sourceReferenceId:'',updatedAt:new Date().toISOString()}];}
      else{const value=JSON.parse(text);if(value?.application!=='shobu-combinations'||value.schemaVersion!==1||!Array.isArray(value.combinations))throw new Error('请选择导出的组合 JSON，或名称=开头的组合文本。');rows=value.combinations;}
      let config=normalizeStudio(lib.studio);for(const raw of rows){const combo=normalizeStudioCombination(raw);if(config.combinations.some(item=>item.id===combo.id))combo.id=uid('combo');config=upsertStudioCombination(config,combo);}
      commitStudio(config,{redraw:false});view.studioLibraryTab='combinations';render();
    }catch(error){alert('导入组合失败：'+(error.message||String(error)));}finally{input.remove();}},{once:true});
    input.addEventListener('cancel',()=>input.remove(),{once:true});document.body.appendChild(input);input.click();
  }
  function onCombinationClick(act,id){
    if(act==='ref-restore-hidden'){
      const records=getLocalFolder().getRecords(),ids=new Set(records.map(record=>record.id)),hidden=hiddenLocalReferenceIds();
      for(const key of ids)hidden.delete(key);store(HIDDEN_LOCAL_REFERENCE_KEY,[...hidden]);referenceMessage='已恢复此文件夹中移除的图片，新恢复图片仍需手动勾选。';resetPreview();render();return true;
    }
    if(!act.startsWith('combo-'))return false;
    if(act==='combo-library'||act==='combo-library-tab'){view.tab='library';view.studioLibraryTab=act==='combo-library'?'combinations':id;render();return true;}
    if(act==='combo-group'){view.combinationGroup=id;render();return true;}
    if(act==='combo-new'||act==='combo-edit'){openCombinationEditor(act==='combo-edit'?id:'');return true;}
    if(act==='combo-close'){if(!combinationDraft?.dirty||confirm('放弃组合未保存的修改？')){combinationDraft=null;render();}return true;}
    if(act==='combo-save'){
      if(!combinationDraft)return true;const parsed=parseStudioCombinationText(combinationDraft.text);
      const config=upsertStudioCombination(lib.studio,{...combinationDraft,...parsed,group:'mixed',updatedAt:new Date().toISOString()});
      commitStudio(config,{redraw:false});if(combinationDraft.sourceReferenceId&&!view.studioReferenceDirty?.[combinationDraft.sourceReferenceId])delete view.referenceCombinationTexts?.[combinationDraft.sourceReferenceId];
      combinationDraft=null;view.studioLibraryTab='combinations';render();return true;
    }
    if(act==='combo-use'){
      const combo=lib.studio.combinations.find(item=>item.id===id);if(!combo)throw new Error('组合已不存在。');
      let config=studioUiConfig();for(const group of combinationGroupsOf(combo))config=applyStudioCombination(config,group,id);
      config.mode=config.referenceProfiles.some(profile=>profile.enabled)?'mixed':'manual';commitStudio(config,{redraw:false});view.tab='build';render();return true;
    }
    if(act==='combo-copy'){const combo=lib.studio.combinations.find(item=>item.id===id);if(!combo)throw new Error('组合已不存在。');copy(formatStudioCombinationText(combo,{includeEmpty:false}));return true;}
    if(act==='combo-delete'){
      const combo=lib.studio.combinations.find(item=>item.id===id);if(combo&&confirm('删除组合「'+combo.name+'」？参考图片和原始提示词仍保留。'))commitStudio(removeStudioCombination(lib.studio,id));return true;
    }
    if(act==='combo-import'){importCombinations();return true;}
    if(act==='combo-export'){downloadJSON({application:'shobu-combinations',schemaVersion:1,combinations:lib.studio.combinations},'shobu_combinations.json');return true;}
    return false;
  }
  function onCombinationInput(target){
    const d=target.dataset;
    if(Object.hasOwn(d,'referenceCombinationText')&&view.studioReferenceId&&!view.studioReferenceBusy){view.referenceCombinationTexts ||= {};view.referenceCombinationTexts[view.studioReferenceId]=target.value;markStudioReferenceDirty();return true;}
    if(Object.hasOwn(d,'combinationText')&&combinationDraft){combinationDraft.text=target.value;combinationDraft.dirty=true;return true;}
    return false;
  }
  function onCombinationChange(target){
    if(target.dataset.combinationSelect){commitStudio(applyStudioCombination(lib.studio,target.dataset.combinationSelect,target.value));return true;}
    return false;
  }
  function studioAnalysisInstruction(){
    const record=getReferences().find(item=>item.id===view.studioReferenceId);if(!record)throw new Error('参考图已不存在。');
    return '请把下面的原始图像提示词整理成可替换、可复用的组合。保留原文的有效细节，不识别真实人物身份，不凭空添加内容。人物、发型、服装、姿势、背景、光影要拆开；发色、服装颜色单列。每行一个属性，多个可随机候选用 | 分隔；原文只有一种就写一种，没有的留空。只输出以下“名称=…、属性=…”文本，不要JSON，不要解释。名称可以简洁地概括内容。\n\n输出格式：\n'+formatStudioCombinationText({name:record.title,fields:{}})+'\n\n待整理原始提示词：\n'+(record.prompt||'（没有文字提示词时，请根据我另附的图片整理，无法确认的属性留空。）');
  }

  function copyReferencePrompt(id){
    const record=getReferences().find(item=>item.id===id)||referenceDraft?.id===id&&referenceDraft;if(!record)throw new Error('参考图片已不存在。');
    if(!record.prompt?.trim())throw new Error('这张图片尚无原始提示词，请点击“信息”填写，或在图片旁放入同名 TXT。');
    copy(record.prompt);
  }
  const browserArchiveSelection=new Set();
  let browserArchiveBulkOpen=false;
  function browserArchiveBulkBusy(){return referenceBusy||view.studioReferenceBusy||localFolderOperation;}
  function renderBrowserArchiveBulk(){
    const records=getStoredReferences().filter(record=>record.source!=='folder');
    if(!records.length){browserArchiveBulkOpen=false;browserArchiveSelection.clear();return '';}
    if(!browserArchiveBulkOpen)return `<div class="buttons">${button('ref-browser-bulk','批量删除浏览器存档')}</div>`;
    const ids=new Set(records.map(record=>record.id));
    for(const id of browserArchiveSelection)if(!ids.has(id))browserArchiveSelection.delete(id);
    const count=browserArchiveSelection.size,disabled=browserArchiveBulkBusy()?'disabled':'';
    const rows=records.map(record=>`<label style="display:flex;align-items:center;gap:8px;padding:4px 0"><input type="checkbox" data-browser-archive-select="${esc(record.id)}" ${browserArchiveSelection.has(record.id)?'checked':''} ${disabled}><span>${esc(record.title)} <small>${esc(record.fileName||referenceMeta(record))}</small></span></label>`).join('');
    return `<section class="reference-folder-tools" aria-label="批量删除浏览器存档"><strong>批量删除浏览器存档</strong><p class="hint">只列出保存在油猴里的副本。关联文件夹里的原图和 MD，以及已保存的独立组合，都不会删除。</p><div class="buttons">${button('ref-browser-all','全选','',disabled)}${button('ref-browser-none','取消全选','',disabled)}${button('ref-browser-remove','删除所选（'+count+'）','warn',count&&!disabled?'':'disabled')}${button('ref-browser-bulk','退出批量删除')}</div><div style="max-height:240px;overflow:auto">${rows}</div></section>`;
  }
  function syncBrowserArchiveBulkControls(){
    for(const input of shadow.querySelectorAll('[data-browser-archive-select]'))input.checked=browserArchiveSelection.has(input.dataset.browserArchiveSelect);
    const remove=shadow.querySelector('[data-act="ref-browser-remove"]');
    if(remove){remove.textContent='删除所选（'+browserArchiveSelection.size+'）';remove.disabled=!browserArchiveSelection.size||browserArchiveBulkBusy();}
  }
  function deleteSelectedBrowserArchives(){
    if(!browserArchiveBulkOpen||browserArchiveBulkBusy())return 0;
    const read=()=>getStoredReferences(true).filter(record=>record.source!=='folder');
    const selected=read().filter(record=>browserArchiveSelection.has(record.id));
    if(!selected.length||!confirm('确认删除 '+selected.length+' 张浏览器存档？仅删除油猴里的图片副本及其存档信息；本地原图、MD 和已保存的独立组合不受影响。'))return 0;
    const snapshot=new Map(selected.map(record=>[record.id,record.updatedAt])),removed=new Set(snapshot.keys()),latest=getStoredReferences(true);
    // Abort if the selected records were changed by another tab during confirmation.
    const latestSelected=latest.filter(record=>removed.has(record.id));
    if(latestSelected.length!==selected.length||latestSelected.some(record=>record.source==='folder'||snapshot.get(record.id)!==record.updatedAt))throw new Error('存档在确认期间已变化，未删除。请重新选择。');
    commitReferenceAndStudio(latest.filter(record=>!removed.has(record.id)));
    for(const id of removed){dropStudioReferenceUi(id);if(view.referenceCombinationTexts)delete view.referenceCombinationTexts[id];}
    if(removed.has(referenceDraft?.id)){referenceDraft=null;referenceDirty=false;}
    if(removed.has(referencePreview?.id))referencePreview=null;
    browserArchiveSelection.clear();browserArchiveBulkOpen=false;
    referenceMessage='已删除 '+removed.size+' 张浏览器存档，本地图片和 MD 不受影响。';render();return removed.size;
  }
  function onBrowserArchiveBulkClick(act){
    if(act==='ref-browser-bulk'){browserArchiveBulkOpen=!browserArchiveBulkOpen;browserArchiveSelection.clear();render();return true;}
    if(!['ref-browser-all','ref-browser-none','ref-browser-remove'].includes(act))return false;
    if(!browserArchiveBulkOpen||browserArchiveBulkBusy())return true;
    if(act==='ref-browser-remove'){deleteSelectedBrowserArchives();return true;}
    browserArchiveSelection.clear();
    if(act==='ref-browser-all')for(const record of getStoredReferences(true))if(record.source!=='folder')browserArchiveSelection.add(record.id);
    syncBrowserArchiveBulkControls();return true;
  }
  function onBrowserArchiveBulkChange(target){
    const id=target.dataset.browserArchiveSelect;if(!id)return false;
    if(browserArchiveBulkOpen&&!browserArchiveBulkBusy()){if(target.checked)browserArchiveSelection.add(id);else browserArchiveSelection.delete(id);}
    syncBrowserArchiveBulkControls();return true;
  }
  function deleteReference(id){
    if(referenceBusy||view.studioReferenceBusy||localFolderOperation)return;
    const all=getReferences(true),record=all.find(item=>item.id===id);if(!record)return;
    if(!confirm(record.source==='folder'?'从图库移除「'+record.title+'」？电脑中的图片、TXT 和 JSON 会保留，可在图库中恢复。':'删除参考图片「'+record.title+'」及其存档信息？已保存的组合仍保留。'))return;
    if(record.source==='folder'){
      const hidden=hiddenLocalReferenceIds(),prior=[...hidden],config=normalizeStudio(lib.studio),profile=config.referenceProfiles.find(item=>item.referenceId===id);if(profile)profile.enabled=false;
      hidden.add(id);store(HIDDEN_LOCAL_REFERENCE_KEY,[...hidden]);
      try{commitStudio(config,{redraw:false});}catch(error){store(HIDDEN_LOCAL_REFERENCE_KEY,prior);throw error;}
    }else commitReferenceAndStudio(getStoredReferences(true).filter(item=>item.id!==id));
    dropStudioReferenceUi(id);if(view.referenceCombinationTexts)delete view.referenceCombinationTexts[id];
    if(referenceDraft?.id===id){referenceDraft=null;referenceDirty=false;}if(referencePreview?.id===id)referencePreview=null;
    referenceMessage=record.source==='folder'?'已从图库移除，电脑中的原文件保留。':'已删除图片存档。';resetPreview();render();
  }
  function buildReferenceMetadataTXT(record,options={}){
    const imageName=options.imageName;
    if(typeof imageName!=='string'||!imageName||imageName.length>255||/[\\/\x00-\x1f]/.test(imageName)||!isReferenceImageName(imageName))throw new Error('请先选择有效的图片文件名：'+REFERENCE_IMAGE_FORMAT_LABEL+'。');
    if(typeof record?.prompt!=='string'||record.prompt.length>64000)throw new Error('原始提示词必须是不超过64000字的文字。');
    if(!record.prompt.trim())throw new Error('没有可导出的原始提示词，请先填写图片信息或选择生成记录。');
    return {name:imageName+'.txt',text:record.prompt,type:'text/plain;charset=utf-8',warnings:[],hasStructuredFields:false};
  }


  const REFERENCE_IMPORT_SIGNATURES_KEY='shobu_v150_reference_import_signatures';
  const REFERENCE_MD_TEMPLATE="提示词：\n\n组合：\n名称=\n人物设定=\n体型与身材=\n五官与妆容=\n肤色=\n发型=\n发色=\n瞳色=\n发饰与配饰=\n表情=\n姿势=\n服装类别=\n款式与形制=\n服装配色=\n面料=\n服装细节=\n场景=\n光线=\n摄影风格=\n画幅比例=\n构图与镜头=\n\n备注：|分割随机取一个；留空表示不设置。\n\n来源（链接）：\n";
  const REFERENCE_MD_CSS=`.reference-source-filter{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0}.reference-source-filter label{font-size:12px;margin:0}.reference-source-filter select{max-width:420px;min-width:170px}.reference-origin{font-size:11px;line-height:1.6;color:#617e92;overflow-wrap:anywhere}.reference-collections{margin:8px 0}.reference-collection-row{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:7px 0;border-top:1px solid #e0e9f0}.reference-collection-row strong{flex:1;min-width:120px}.reference-collection-row button{font-size:11px;padding:4px 7px}.reference-fields textarea.reference-combination-info{min-height:150px;max-height:380px;font:12px/1.8 ui-monospace,monospace}.reference-field-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:9px}.reference-field-heading label{margin:0!important}.reference-info-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:12px}`;
  function getLocalFolder(){
    if(!localFolder)localFolder=createReferenceCollection({createFolder:createLocalReferenceFolder,fields:STUDIO_FIELDS,parseCombinationText:parseReferenceCombinationText,formatCombinationText:formatStudioCombinationText,onChange:localFolderChanged});
    return localFolder;
  }
  function referenceSignature(value){let hash=2166136261;for(const character of value)hash=Math.imul(hash^character.charCodeAt(0),16777619);return (hash>>>0).toString(36)+':'+value.length;}
  function referenceCombinationInfo(record){
    if(record===referenceDraft&&typeof record.combinationText==='string')return record.combinationText;
    if(typeof record.combinationText==='string'&&record.combinationText.trim())return record.combinationText;
    if(Object.hasOwn(record,'fields'))return Object.values(record.fields||{}).some(values=>values?.length)?formatStudioCombinationText({name:record.title,fields:record.fields},{includeEmpty:false}):'';
    const saved=savedReferenceCombination(record.id),profile=lib.studio.referenceProfiles.find(item=>item.referenceId===record.id),fields=saved?.fields||profile?.fields||{};
    return Object.values(fields).some(values=>values?.length)?formatStudioCombinationText({name:saved?.name||record.title,fields},{includeEmpty:false}):'';
  }
  function synchronizeReferenceCombinations(config,references,importedSignatures){
    let next=ensureStudioProfiles(config,references);const raw=importedSignatures??read(REFERENCE_IMPORT_SIGNATURES_KEY,{}),signatures=studioObject(raw)?{...raw}:{};
    const warnings=[];let changed=false;
    for(const record of references){
      if(record.source!=='folder'||!record.combinationText?.trim())continue;
      const signature=referenceSignature(record.combinationText),prior=savedReferenceCombination(record.id,next);
      if(signatures[record.id]===signature&&prior)continue;
      try{
        const parsed=parseReferenceCombinationText(record.combinationText);
        if(!Object.values(parsed.fields).some(values=>values.length))continue;
        next=upsertStudioCombination(next,{id:prior?.id||uid('combo'),name:parsed.name||record.title,group:'mixed',fields:parsed.fields,sourceReferenceId:record.id,updatedAt:new Date().toISOString()});
        signatures[record.id]=signature;changed=true;
      }catch(error){warnings.push(record.title+'：组合未加入可用列表，'+(error.message||String(error)));}
    }
    return {config:next,signatures,changed,warnings};
  }
  function referenceAliasTarget(aliases,id){
    let target=id;const seen=new Set();
    while(aliases&&Object.hasOwn(aliases,target)&&typeof aliases[target]==='string'&&!seen.has(target)){
      seen.add(target);target=aliases[target];
    }
    return seen.has(target)?id:target;
  }
  function referenceAliasMap(value,pattern){
    const out=Object.create(null);
    if(!value||typeof value!=='object'||Array.isArray(value))return out;
    for(const [from,to] of Object.entries(value))if(pattern.test(from)&&typeof to==='string'&&pattern.test(to)&&from!==to)out[from]=to;
    const original={...out};for(const key of Object.keys(out)){const target=referenceAliasTarget(original,key);if(target===key)delete out[key];else out[key]=target;}
    return out;
  }
  function applyReferenceAliases(raw,deduplication={}){
    const referenceAliases=referenceAliasMap(deduplication.referenceAliases,/^ref-local-[a-z0-9-]{1,90}$/);
    const collectionAliases=referenceAliasMap(deduplication.collectionAliases,/^folder-[a-z0-9-]{1,90}$/);
    const combinationAliases=Object.create(null);
    if(!Object.keys(referenceAliases).length)return {config:raw,referenceAliases,collectionAliases,combinationAliases};
    const config=normalizeStudio(raw),profiles=new Map();
    // Canonical data wins; selection is retained without doubling batch counts.
    const ordered=config.referenceProfiles.slice().sort((a,b)=>Number(Object.hasOwn(referenceAliases,a.referenceId))-Number(Object.hasOwn(referenceAliases,b.referenceId)));
    for(const profile of ordered){
      const id=referenceAliasTarget(referenceAliases,profile.referenceId),prior=profiles.get(id);
      if(!prior){profiles.set(id,{...profile,referenceId:id});continue;}
      prior.enabled ||= profile.enabled;prior.weight=Math.max(prior.weight,profile.weight);prior.count=Math.max(prior.count,profile.count);
      const activePoolFields=[...(prior.poolEnabled?prior.poolFields:[]),...(profile.poolEnabled?profile.poolFields:[])];
      if(prior.poolEnabled||profile.poolEnabled)prior.poolFields=[...new Set(activePoolFields)];
      prior.wholeEnabled ||= profile.wholeEnabled;prior.poolEnabled ||= profile.poolEnabled;
      prior.excludedFields=[...new Set([...(prior.excludedFields||[]),...(profile.excludedFields||[])])];
      for(const key of Object.keys(STUDIO_FIELDS))if(!prior.fields[key]?.length&&profile.fields[key]?.length)prior.fields[key]=profile.fields[key].slice();
    }
    config.referenceProfiles=[...profiles.values()];
    const targets=new Set(Object.values(referenceAliases)),seen=new Map(),kept=new Set();
    const combinations=config.combinations.slice().sort((a,b)=>Number(Object.hasOwn(referenceAliases,a.sourceReferenceId))-Number(Object.hasOwn(referenceAliases,b.sourceReferenceId)));
    for(const item of combinations){
      item.sourceReferenceId=referenceAliasTarget(referenceAliases,item.sourceReferenceId);
      if(!targets.has(item.sourceReferenceId)){kept.add(item.id);continue;}
      const key=JSON.stringify([item.sourceReferenceId,item.group,item.name,Object.keys(STUDIO_FIELDS).map(field=>item.fields[field]||[])]);
      if(seen.has(key))combinationAliases[item.id]=seen.get(key);
      else{seen.set(key,item.id);kept.add(item.id);}
    }
    config.combinations=config.combinations.filter(item=>kept.has(item.id));
    for(const group of Object.keys(config.combinationSelections))config.combinationSelections[group]=referenceAliasTarget(combinationAliases,config.combinationSelections[group]);
    return {config:normalizeStudio(config),referenceAliases,collectionAliases,combinationAliases};
  }
  function remapReferenceKeyedValues(values,aliases){
    const out=Object.create(null),entries=values&&typeof values==='object'&&!Array.isArray(values)?Object.entries(values):[];
    for(const [key,value] of entries)if(!Object.hasOwn(aliases,key))out[key]=value;
    for(const [key,value] of entries){const target=referenceAliasTarget(aliases,key);if(!Object.hasOwn(out,target))out[target]=value;}
    return out;
  }
  function remapReferenceView(migration){
    const refs=migration.referenceAliases,collections=migration.collectionAliases;
    for(const [kind,value] of Object.entries(view.referenceSourceFilters||{})){
      if(typeof value!=='string'||!value.startsWith('collection:'))continue;
      const split=value.indexOf('|'),root=split<0?value.slice(11):value.slice(11,split),suffix=split<0?'':value.slice(split);
      view.referenceSourceFilters[kind]='collection:'+referenceAliasTarget(collections,root)+suffix;
    }
    for(const key of ['referenceCombinationTexts','studioReferenceDrafts','studioReferenceDirty','studioReferenceJsonDrafts'])if(view[key])view[key]=remapReferenceKeyedValues(view[key],refs);
    if(view.studioReferenceId)view.studioReferenceId=referenceAliasTarget(refs,view.studioReferenceId);
    if(view.referenceUseId)view.referenceUseId=referenceAliasTarget(refs,view.referenceUseId);
    if(referenceDraft?.id)referenceDraft={...referenceDraft,id:referenceAliasTarget(refs,referenceDraft.id)};
    if(referencePreview?.id)referencePreview={...referencePreview,id:referenceAliasTarget(refs,referencePreview.id)};
    if(combinationDraft?.id){const id=referenceAliasTarget(migration.combinationAliases,combinationDraft.id);combinationDraft={...combinationDraft,id,sourceReferenceId:referenceAliasTarget(refs,combinationDraft.sourceReferenceId)};}
  }
  function localFolderChanged(state){
    localFolderActive=!!state.records?.length||!!state.collections?.length;
    if(state.status==='ready'){
      try{
        const migration=applyReferenceAliases(lib.studio,state.deduplication||{});
        const beforeHidden=[...hiddenLocalReferenceIds()],hidden=new Set(beforeHidden.map(id=>referenceAliasTarget(migration.referenceAliases,id)));
        const signatures=remapReferenceKeyedValues(read(REFERENCE_IMPORT_SIGNATURES_KEY,{}),migration.referenceAliases);
        const records=[...getStoredReferences(),...(state.records||[]).filter(record=>!hidden.has(record.id))];
        const result=synchronizeReferenceCombinations(migration.config,records,signatures);
        for(const profile of result.config.referenceProfiles)if(hidden.has(profile.referenceId))profile.enabled=false;
        const next={...lib,studio:result.config};store(LIB_KEY,next);lib=next;
        if(result.changed||Object.keys(migration.referenceAliases).length)store(REFERENCE_IMPORT_SIGNATURES_KEY,result.signatures);
        if(JSON.stringify(beforeHidden)!==JSON.stringify([...hidden]))store(HIDDEN_LOCAL_REFERENCE_KEY,[...hidden]);
        remapReferenceView(migration);
        if(result.warnings.length)localFolderMessage=result.warnings.join('；');
        store(LOCAL_FOLDER_ACTIVE_KEY,localFolderActive);resetPreview();
      }catch(error){localFolderMessage='图库已读取，设定未能保存：'+(error.message||String(error));}
    }
    render();
  }

  function getReferences(refresh=false){
    const browser=getStoredReferences(refresh),folder=getLocalFolder();
    const records=visibleLocalReferences(folder.getRecords());
    return [...browser,...records];
  }
  function setReferenceSource(){
    const folder=getLocalFolder();localFolderActive=!!folder.getRecords().length||!!folder.state.collections?.length;
    localFolderChanged({...folder.state,status:'ready',records:folder.getRecords()});view.referencePages={studio:1,archive:1};
  }
  async function restoreLocalReferenceFolder(){
    if(localFolderRestored)return;localFolderRestored=true;
    try{await getLocalFolder().restore();setReferenceSource();}
    catch(error){localFolderMessage='已保留浏览器存档；文件夹图库恢复失败，请重新选择：'+(error.message||String(error));render();}
  }
  function ensureReferenceSourceReady(){
    if(lib.studio.mode==='manual')return;
    if(localFolderOperation||referenceBusy||view.studioReferenceBusy||getLocalFolder().state.status==='loading')throw new Error('参考图库正在读取或保存，请稍后再预览。');
  }
  function referenceSourceKey(record){return record.source==='folder'?'collection:'+(record.collectionId||record.folderId||'local'):'browser';}
  function referenceFolderLabel(record){
    if(record.source!=='folder')return '浏览器存档';
    const collection=getLocalFolder().state.collections?.find(item=>item.id===(record.collectionId||record.folderId));
    const root=collection?.name||record.originFolder||'本地文件夹';
    const parent=String(record.relativePath||'').split('/').slice(0,-1).join('/');return root+(parent?'/'+parent:'');
  }
  function referenceSourceOptions(records){
    const roots=new Map(),paths=new Map();
    for(const record of records){
      const key=referenceSourceKey(record),collection=getLocalFolder().state.collections?.find(item=>item.id===(record.collectionId||record.folderId));
      const label=record.source==='folder'?(collection?.name||record.originFolder||'本地文件夹'):'浏览器存档';
      if(!roots.has(key))roots.set(key,{value:key,label,count:0});roots.get(key).count++;
      if(record.source==='folder'){const path=String(record.relativePath||'').split('/').slice(0,-1).join('/');if(path){const pathKey=key+'|'+path;if(!paths.has(pathKey))paths.set(pathKey,{value:pathKey,label:label+'/'+path,count:0});paths.get(pathKey).count++;}}
    }
    return [...roots.values()].flatMap(root=>[root,...[...paths.values()].filter(path=>path.value.startsWith(root.value+'|'))]);
  }
  function filterReferencesBySource(records,kind){
    const value=view.referenceSourceFilters?.[kind]||'';if(!value)return records;
    if(!referenceSourceOptions(records).some(option=>option.value===value)){view.referenceSourceFilters ||= {};view.referenceSourceFilters[kind]='';return records;}
    const split=value.indexOf('|'),root=split<0?value:value.slice(0,split),parent=split<0?null:value.slice(split+1);
    return records.filter(record=>referenceSourceKey(record)===root&&(parent===null||String(record.relativePath||'').split('/').slice(0,-1).join('/')===parent));
  }
  function renderReferenceSourceFilter(records,kind){
    const value=view.referenceSourceFilters?.[kind]||'',options=referenceSourceOptions(records);
    const selectedOnly=kind==='studio'?`<label class="studio-selected-only"><input type="checkbox" data-studio-ref-selected-only ${view.studioRefSelectedOnly? 'checked':''}>只查看已勾选</label>`:'';
    return `<div class="reference-source-filter ${kind==='studio'?'studio-source-filter':''}"><label for="shobu-source-${kind}">来源文件夹</label><select id="shobu-source-${kind}" data-reference-source-filter="${kind}">${opt('','全部来源（'+records.length+'）',value)}${options.map(row=>opt(row.value,row.label+'（'+row.count+'）',value)).join('')}</select>${selectedOnly}<span class="hint">仅筛选显示，已勾选的图片仍保留。</span></div>`;
  }
  function renderFolderControls(){
    const state=getLocalFolder().state,collections=state.collections||[],busy=localFolderOperation||state.status==='loading',disabled=busy?'disabled':'';
    const records=state.records||[],skipped=Number(state.scanSummary?.skippedWithoutMD)||0,unavailable=records.filter(record=>record.imageAvailable===false).length;
    const hidden=hiddenLocalReferenceIds(),hiddenCount=records.filter(record=>hidden.has(record.id)).length;
    const nativeAvailable=typeof window.showDirectoryPicker==='function';
    const pending=collections.some(item=>item.needsRelink||item.status==='permission');
    const status=busy?state.phase||'正在读取…':records.length?'共 '+records.length+' 张配套 MD 卡片'+(unavailable?' · '+unavailable+' 张待恢复原图':'')+(skipped?' · 已忽略 '+skipped+' 张无同名 MD 的图片':''):pending?'请选择原文件夹以恢复图库':collections.length?'扫描完成，未发现图片与同名 MD 配对':'选择文件夹，读取图片与同名 MD';
    const rows=collections.map(item=>{
      const relink=item.needsRelink,permission=item.status==='permission',temporary=item.source==='files';
      const label=item.legacyCache?'旧图库待关联':relink?'卡片已恢复 · 原图待关联':permission?'需要重新授权':temporary?(item.remembered?'已记住目录 · 本次普通读取':'文字已记住 · 原图需关联'):item.writable?'已关联 · 可直接保存 MD':'已关联 · 只读';
      const action=relink||permission?'collection-reconnect:':'collection-update:';
      const actionLabel=relink||temporary?'重新选择':permission?'重新连接':'刷新目录';
      const recover=(temporary||relink)&&!item.remembered&&nativeAvailable?button('collection-native:'+item.id,'关联原图','',disabled):'';
      const settings=`<details><summary>目录设置</summary><div class="buttons">${nativeAvailable?button('collection-native:'+item.id,'记住此目录','',disabled)+button('collection-writable:'+item.id,'允许直接保存 MD','',disabled):''}${!temporary||relink?button('collection-readonly:'+item.id,'普通方式重新选择','',disabled):''}${button('collection-remove:'+item.id,'移除此来源','warn',disabled)}</div></details>`;
      return `<div class="reference-collection-row"><strong>${esc(item.name)}</strong><span class="small">${item.count??0} 张 · ${esc(label)}</span>${button(action+item.id,actionLabel,'',disabled)}${recover}${settings}</div>`;
    }).join('');
    const nativeFailure=state.lastNativeError,failedCollection=collections.find(item=>item.id===nativeFailure?.collectionId);
    const retry=failedCollection?`<div class="buttons">${button('collection-readonly:'+failedCollection.id,'普通方式重新选择「'+failedCollection.name+'」','primary',disabled)}</div>`:'';
    return `<div class="reference-folder-tools" data-reference-folder-drop><div class="row"><strong>本地参考图库 · ${collections.length} 个文件夹</strong><span class="reference-folder-status" role="status">${esc(status)}</span></div><div class="buttons">${nativeAvailable?button('folder-native','关联本地文件夹','primary',disabled)+button('folder-choose','临时读取','',disabled):button('folder-choose','选择本地文件夹','primary',disabled)}${button('folder-template-md','下载 MD 模板','',disabled)}${hiddenCount?button('ref-restore-hidden','恢复已移除图片（'+hiddenCount+'）','link-button',disabled):''}</div><p class="hint">只显示同一文件夹内配有同名 MD 的图片，如 photo.webp + photo.md，也支持 photo.webp.md。原图直接从本地读取，不上传、不保存图片副本。</p><p class="hint">关联目录后，刷新会尝试恢复原图；权限失效时点“重新连接”。临时读取也保留卡片、提示词和组合，原图需重新关联。</p><div class="reference-folder-drop">也可以把电脑中的文件夹拖到这里关联 · 同一目录只保留一份</div>${localFolderMessage||state.lastError?`<p class="reference-message ${nativeFailure?'reference-message-warning':''}" role="status">${esc(localFolderMessage||state.lastError)}</p>`:''}${retry}${collections.length?`<div class="reference-collections">${rows}</div>`:''}${collections.some(item=>item.legacyCache)?'<p class="hint">旧版图片副本暂存待迁移；重新关联原目录成功后清理副本。电脑中的原图保留。</p>':''}<details><summary class="hint">更多：支持格式与诊断</summary>${nativeAvailable?'<p class="hint">关联与拖入只请求读取；需要直接保存 MD 时在该来源的“目录设置”中授权。刷新后是否直接读取原图取决于浏览器保留的权限。Windows Chrome 157 若选择后报中断，可缩小系统选择框、让浏览器窗口保持露出，再尝试；也可直接拖入文件夹。</p>':'<p class="hint">此浏览器未提供可记住目录的选择接口；临时读取会保存文字，刷新后需重新选择原图目录。</p>'}${nativeFailure?`<details><summary>目录接口原始信息</summary><p class="hint">${esc(nativeFailure.name+'：'+nativeFailure.message)}</p></details>`:''}<p class="hint">支持 ${esc(REFERENCE_IMAGE_FORMAT_LABEL)}。TIFF、HEIC / HEIF、JXL 等能读取配套 MD；缩略图是否可显示取决于浏览器。不能预览时仍保留卡片。</p><div class="buttons">${button('folder-diagnostics','复制文件夹诊断','',disabled)}</div></details>${state.warnings?.length?`<details><summary>${state.warnings.length} 条读取提示</summary><ul>${state.warnings.slice(0,30).map(value=>`<li>${esc(typeof value==='string'?value:value.message||String(value))}</li>`).join('')}</ul></details>`:''}</div>`;
  }
  async function runLocalFolderAction(action,collectionId=''){
    try{
      if(action==='template-md'){downloadTextPayload({name:'photo.md',text:REFERENCE_MD_TEMPLATE,type:'text/markdown;charset=utf-8'});return;}
      if(action==='diagnostics'){const state=getLocalFolder().state;copy(JSON.stringify({version:VERSION,status:state.status,collections:state.collections,scanSummary:state.scanSummary,lastError:state.lastError,lastNativeError:state.lastNativeError,deduplication:state.deduplication,warnings:state.warnings,message:localFolderMessage},null,2));return;}
      if(localFolderOperation)return;
      if(!canChangeReferenceSource())return;
      localFolderOperation=true;localFolderMessage='';const folder=getLocalFolder();let result;
      // Start a chosen picker in the original click; the ordinary picker includes MD files.
      if(action==='choose')result=await folder.choose({collectionId});
      else if(action==='readonly')result=await folder.chooseReadOnly({collectionId});
      else if(action==='native')result=await folder.chooseNative({collectionId});
      else if(action==='connect')result=await folder.chooseWritable({collectionId});
      else if(action==='refresh')result=await folder.refresh(collectionId);
      else if(action==='reconnect')result=await folder.reconnect(collectionId);
      else if(action==='forget'){await folder.forget(collectionId);setReferenceSource();localFolderMessage='已移除图库来源，电脑中的图片与 MD 保留。';return;}
      else if(action==='use'||action==='browser'){setReferenceSource();return;}
      else if(action==='copy-archive'){await copyStoredReferencesToFolder();return;}
      else return;
      if(result===null){localFolderMessage='已取消文件夹选择，现有图库保留。';return;}
      setReferenceSource();view.tab='references';view.referenceSourceFilters ||= {};view.referenceSourceFilters.archive='';
      const state=folder.state,records=folder.getRecords(),skipped=Number(state.scanSummary?.skippedWithoutMD)||0;
      const affected=state.collections?.find(item=>item.id===(referenceAliasTarget(state.deduplication?.collectionAliases,collectionId)||state.activeCollectionId));
      const dedup=state.deduplication||{},prefix=dedup.mergedCount?'已合并 '+dedup.mergedCount+' 个重复来源。':dedup.refreshed?'已更新原目录，没有新增重复来源。':'';
      localFolderMessage ||= prefix+(affected&&affected.count===0?'当前文件夹扫描完成，未发现图片与同名 MD 配对。请确认 MD 与图片位于同一个文件夹，并检查实际扩展名。其他已载入图库保留。':records.length?'已载入 '+records.length+' 张配套 MD 的图片'+(skipped?'，忽略 '+skipped+' 张无同名 MD 的图片':'')+'。图片直接读取本地原文件，不保存副本。':'未发现可载入的图片。请把同名 MD 放在图片旁，再选择对应目录。');
    }catch(error){
      const state=getLocalFolder().state,nativeFailure=state.lastNativeError;
      const name=error?.name||'Error',reason=error?.message||String(error);
      localFolderMessage=nativeFailure&&name==='AbortError'?'目录关联未完成：选择可能被取消，或被浏览器中断。现有图库保留。请把原文件夹拖到关联区域；Windows Chrome 157 可缩小系统选择框后重试。':
        nativeFailure&&name==='SecurityError'?'浏览器未允许本次目录访问。请重新点击“关联本地文件夹”，或将原文件夹拖到关联区域。现有图库保留。':'读取未完成：'+reason+'。现有图库保留。';
    }
    finally{localFolderOperation=false;render();}
  }

  function onReferenceFolderDragOver(event){
    if(!event.target?.closest?.('[data-reference-folder-drop]'))return;
    event.preventDefault();event.stopPropagation();if(event.dataTransfer)event.dataTransfer.dropEffect='link';
  }
  function onReferenceFolderDrop(event){
    if(!event.target?.closest?.('[data-reference-folder-drop]'))return;
    event.preventDefault();event.stopPropagation();event.stopImmediatePropagation?.();
    const items=Array.from(event.dataTransfer?.items||[]).filter(item=>item.kind==='file');
    // Capture directory handles in the original drop event before any await.
    const requests=items.map(item=>{
      try{return typeof item.getAsFileSystemHandle==='function'?Promise.resolve(item.getAsFileSystemHandle()):Promise.resolve(null);}
      catch(error){return Promise.reject(error);}
    });
    void importDroppedReferenceFolders(requests);
  }
  async function importDroppedReferenceFolders(requests){
    let started=false;
    try{
      const received=Promise.allSettled(requests);
      if(localFolderOperation||getLocalFolder().state.status==='loading'){await received;localFolderMessage='图库正在处理中，请稍后再拖入文件夹。';return;}
      if(!canChangeReferenceSource()){await received;return;}
      started=true;localFolderOperation=true;localFolderMessage='正在关联拖入的文件夹…';render();
      const results=await received,handles=results.filter(item=>item.status==='fulfilled'&&item.value?.kind==='directory').map(item=>item.value);
      if(!handles.length){const failure=results.find(item=>item.status==='rejected');throw new Error(failure?failure.reason?.message||String(failure.reason):'请从文件管理器拖入文件夹。此浏览器若不支持拖入目录，请使用“关联本地文件夹”。');}
      let linked=0;const errors=[];
      for(const handle of handles){try{await getLocalFolder().takeHandle(handle);linked++;}catch(error){errors.push((handle.name||'文件夹')+'：'+(error.message||String(error)));}}
      if(linked){setReferenceSource();view.tab='references';localFolderMessage='已关联 '+linked+' 个目录，共 '+getLocalFolder().getRecords().length+' 张卡片。相同目录会更新原来源；刷新后从已授权目录读取原图。';}
      if(errors.length)localFolderMessage=(linked?localFolderMessage+' ':'')+'部分目录未完成关联：'+errors.join('；');
    }catch(error){localFolderMessage=error?.message||String(error);}
    finally{if(started)localFolderOperation=false;render();}
  }

  function referencePairStatus(record){
    if(record.source!=='folder')return '';
    const hasCombo=Object.values(record.fields||{}).some(values=>values?.length),parts=[record.mdPath?'MD 已载入':record.prompt?.trim()?'原始提示词已载入':'尚无配套信息'];
    if(hasCombo)parts.push('组合已读取');if(record.imageAvailable===false)parts.push('原图待关联');if(record.sourceUrl)parts.push('有来源链接');
    return `<div class="reference-pair-status">${esc(parts.join(' · '))}</div>`;
  }
  function renderReferences(){
    let records;try{records=getReferences();}catch(error){return `<div class="panel"><h3>参考图片</h3><p class="error">${esc(error.message)}</p>${button('ref-export-raw','导出存档原数据')}</div>`;}
    const draft=referenceDraft,q=referenceSearch.trim().toLowerCase(),filtered=filterReferencesBySource(records,'archive').filter(record=>[record.title,record.prompt,record.notes,record.relativePath,record.fileName,record.sourceUrl].filter(Boolean).join(' ').toLowerCase().includes(q)),page=referencePage(filtered,'archive');
    return `<div class="panel reference-page"><div class="row reference-toolbar"><h3 style="margin:0">参考图片 <span class="small">共 ${records.length} 张</span></h3>${button('ref-add','＋ 添加图片','',referenceBusy||localFolderOperation?'disabled':'')}</div>${renderFolderControls()}${referenceMessage?`<p class="reference-message" role="status">${esc(referenceMessage)}</p>`:''}${draft?renderReferenceInfoEditor(draft):''}${renderReferenceSourceFilter(records,'archive')}${renderBrowserArchiveBulk()}${records.length?`<div class="reference-search"><input data-input="referenceSearch" placeholder="搜索名称、备注、文件名" value="${esc(referenceSearch)}" aria-label="搜索参考图片"></div><div class="reference-grid">${page.items.map(record=>`<article class="reference-card"><button type="button" class="reference-thumb" data-act="ref-view:${esc(record.id)}" aria-label="查看${esc(record.title)}">${referenceImageMarkup(record,`alt="${esc(record.title)}" loading="lazy"`)}</button><div class="reference-card-info"><strong>${esc(record.title)}</strong><div class="reference-origin">${esc(referenceFolderLabel(record))}</div><div class="small">${esc(referenceMeta(record))}</div>${referencePairStatus(record)}${record.warning?`<p class="error">${esc(record.warning)}</p>`:''}${record.notes?`<p class="reference-note">${esc(record.notes)}</p>`:''}<div class="buttons">${button('ref-edit:'+record.id,'信息')}${button('ref-copy:'+record.id,'复制提示词')}${button('studio-reference-use:'+record.id,'随机用途')}${button('studio-ref:'+record.id,'编辑组合')}${button('ref-download:'+record.id,'下载')}${button('ref-delete:'+record.id,'删除','warn')}</div></div></article>`).join('')}</div>${filtered.length?'':'<p class="hint">当前来源或搜索条件没有匹配的图片。</p>'}${renderReferencePager(page,'archive')}`:'<div class="reference-empty">选择本地文件夹，自动载入图片及同名 MD。</div>'}</div>`;
  }
  function renderReferenceInfoEditor(draft){
    const combo=typeof draft.combinationText==='string'?draft.combinationText:referenceCombinationInfo(draft),disabled=referenceBusy?'disabled':'';
    return `<form class="reference-editor" data-form="reference"><div class="reference-editor-image">${referenceImageMarkup(draft,`alt="${esc(draft.title)}"`)}<p class="hint">${esc(referenceFolderLabel(draft))}<br>${esc(referenceMeta(draft))}</p><div class="buttons">${button('ref-view:'+draft.id,'查看大图')}${draft.source==='folder'?'':button('ref-replace','更换图片','',disabled)}</div></div><div class="reference-fields"><label>名称<input name="referenceTitle" data-ref-field="title" maxlength="120" required value="${esc(draft.title)}" ${disabled}></label><div class="reference-field-heading"><label for="shobu-reference-prompt">提示词</label>${button('ref-copy-info-prompt:'+draft.id,'复制提示词','link-button')}</div><textarea id="shobu-reference-prompt" name="referencePrompt" data-ref-field="prompt" maxlength="64000" ${disabled}>${esc(draft.prompt||'')}</textarea><div class="reference-field-heading"><label for="shobu-reference-combination">组合设定</label>${button('ref-copy-combination:'+draft.id,'复制组合','link-button')}</div><textarea id="shobu-reference-combination" class="reference-combination-info" name="referenceCombination" data-ref-field="combinationText" maxlength="2400000" rows="8" placeholder="名称=参考名称&#10;人物设定=…&#10;服装类别=…" ${disabled}>${esc(combo)}</textarea><p class="hint">属性=内容，候选用 | 分隔，空项不描述。保存后组合可在生成页选用。</p><label>备注<textarea name="referenceNotes" data-ref-field="notes" maxlength="4000" ${disabled}>${esc(draft.notes||'')}</textarea></label><label>来源（链接）<input name="referenceSource" data-ref-field="sourceUrl" type="url" maxlength="2048" placeholder="https://…" value="${esc(draft.sourceUrl||'')}" ${disabled}></label><div class="reference-info-actions"><button type="submit" class="primary" ${disabled}>保存信息</button>${button('ref-export-md:'+draft.id,'下载对应 MD','',disabled)}${button('ref-cancel','取消','',disabled)}</div></div></form>`;
  }
  function editReference(id){
    if(!discardReferenceDraft())return;const record=getReferences(true).find(item=>item.id===id);if(!record)throw new Error('参考图片已不存在。');
    referenceDraft={...record,combinationText:referenceCombinationInfo(record)};referenceDirty=false;referenceMessage='';referencePreview=null;render();
  }
  function readReferenceInfoForm(form,draft){
    const value=name=>String(form.elements.namedItem(name)?.value||''),combo=value('referenceCombination');
    const fields=combo.trim()?parseReferenceCombinationText(combo).fields:studioEmptyFields();
    const title=studioText(value('referenceTitle'),120,'名称',true),prompt=value('referencePrompt'),notes=studioText(value('referenceNotes'),4000,'备注');
    if(prompt.length>64000)throw new Error('原始提示词超过64000字。');
    return {...draft,title,prompt,notes,combinationText:combo,fields,sourceUrl:referenceSource(value('referenceSource')),updatedAt:new Date().toISOString()};
  }
  function saveInfoCombination(record){
    if(!record.combinationText?.trim())return;
    const parsed=parseReferenceCombinationText(record.combinationText);if(!Object.values(parsed.fields).some(values=>values.length))return;
    const prior=savedReferenceCombination(record.id),config=upsertStudioCombination(lib.studio,{id:prior?.id||uid('combo'),name:parsed.name,group:'mixed',fields:parsed.fields,sourceReferenceId:record.id,updatedAt:new Date().toISOString()});
    commitStudio(config,{redraw:false});
  }
  function saveReference(form){
    if(referenceBusy||!referenceDraft)return;
    if(referenceDraft.source==='folder'){void saveLocalReferenceInfo(form);return;}
    const record=normalizeReference(readReferenceInfoForm(form,referenceDraft)),next=getStoredReferences(true).filter(item=>item.id!==record.id);next.unshift(record);
    commitReferenceAndStudio(next);saveInfoCombination(record);referenceDraft=null;referenceDirty=false;referencePreview=null;referenceMessage='图片信息与组合已保存。';render({focusReferenceAdd:true});
  }
  async function saveLocalReferenceInfo(form){
    if(referenceBusy||!referenceDraft||localFolderOperation)return;
    try{
      const record=readReferenceInfoForm(form,referenceDraft);referenceBusy=true;render();
      const result=await getLocalFolder().saveSettings(record.id,{title:record.title,prompt:record.prompt,combinationText:record.combinationText,fields:record.fields,notes:record.notes,sourceUrl:record.sourceUrl});
      const downloads=result?.downloads||(result?.download?[result.download]:[]);for(const payload of downloads)downloadTextPayload(payload);
      saveInfoCombination(record);
      if(downloads.length&&!result.appliedToLibrary){referenceMessage='已下载对应 MD，请放回图片旁后更新此来源；原文件尚未写入。草稿保留。';return;}
      referenceDraft=null;referenceDirty=false;referencePreview=null;referenceMessage=downloads.length?'图库信息已保存，并下载对应 MD；请放回原文件夹，电脑中的原 MD 尚未改写。':'图片信息与组合已保存到同名 MD。';resetPreview();
    }catch(error){referenceMessage='保存未完成，草稿保留：'+(error.message||String(error));alert(referenceMessage);}
    finally{referenceBusy=false;render({focusReferenceAdd:!referenceDraft});}
  }
  function onReferenceMDClick(act,id){
    if(act==='collection-update'){void runLocalFolderAction('refresh',id);return true;}
    if(act==='collection-reconnect'){void runLocalFolderAction('reconnect',id);return true;}
    if(act==='collection-replace'){void runLocalFolderAction('choose',id);return true;}
    if(act==='collection-readonly'){void runLocalFolderAction('readonly',id);return true;}
    if(act==='collection-native'){void runLocalFolderAction('native',id);return true;}
    if(act==='collection-writable'){void runLocalFolderAction('connect',id);return true;}
    if(act==='collection-remove'){
      const item=getLocalFolder().state.collections?.find(item=>item.id===id);if(item&&confirm('从图库移除来源「'+item.name+'」？电脑原文件和已保存组合保留。'))void runLocalFolderAction('forget',id);return true;
    }
    if(act==='ref-copy-combination'||act==='ref-copy-info-prompt'||act==='ref-export-md'){
      const record=referenceDraft?.id===id?referenceDraft:getReferences().find(item=>item.id===id);if(!record)throw new Error('参考图片已不存在。');
      if(act==='ref-export-md'){downloadTextPayload({name:record.mdPath?.split('/').pop()||(record.fileName||'reference.jpg')+'.md',text:getLocalFolder().buildMD({...record,combinationText:referenceCombinationInfo(record)}),type:'text/markdown;charset=utf-8'});return true;}
      const text=act==='ref-copy-info-prompt'?record.prompt:referenceCombinationInfo(record);if(!text?.trim())throw new Error(act==='ref-copy-info-prompt'?'尚无提示词，请先填写。':'尚无组合设定，请填写或放入同名 MD。');copy(text);return true;
    }
    return false;
  }
  function onReferenceMDChange(target){
    const kind=target.dataset.referenceSourceFilter;if(!kind)return false;
    view.referenceSourceFilters ||= {};view.referenceSourceFilters[kind]=target.value;view.referencePages ||= {};view.referencePages[kind]=1;render();return true;
  }

  const REFERENCE_INPUT_CSS=`/* Append after the existing userscript stylesheet. The UI lives in its shadow root. */
input[type="checkbox"],
input[type="radio"] {
  box-sizing: border-box;
  width: 16px !important;
  min-width: 16px !important;
  max-width: 16px !important;
  height: 16px !important;
  min-height: 16px !important;
  max-height: 16px !important;
  padding: 0 !important;
  flex: 0 0 16px !important;
  vertical-align: middle;
  accent-color: #2876b8;
}

/* Also tighten the source selectors when merging:
 * input,select,textarea -> input:not([type="checkbox"]):not([type="radio"]),select,textarea
 * .build-page select,.build-page input ->
 * .build-page select,.build-page input:not([type="checkbox"]):not([type="radio"])
 * Keep the font inheritance selector button,input,select,textarea unchanged.
 */
`;

  function isPhotoMixPackage(value){return value?.application==='shobu-photo-mix';}
  async function preparePhotoMixPackage(value){
    if(!isPhotoMixPackage(value)||value.schemaVersion!==1)throw new Error('照片随机库文件版本不支持。');
    const config=normalizePhotoMix(value.photoMix),quantity=value.quantity;
    if(!Number.isInteger(quantity)||quantity<1||quantity>MAX_JOBS)throw new Error('文件中的总数量应为1～100。');
    if(!Array.isArray(value.referenceImages))throw new Error('文件中的参考图片列表无效。');
    const ids=new Set();let total=0;
    const rawImages=value.referenceImages.map(raw=>{
      if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.id!=='string'||!/^ref-[a-z0-9-]{1,90}$/.test(raw.id)||ids.has(raw.id))throw new Error('文件中的参考图片编号无效或重复。');
      ids.add(raw.id);const info=referenceDataInfo(raw.dataUrl);total+=raw.dataUrl.length;
      if(total>REFERENCE_TOTAL_DATA)throw new Error('文件中参考图片的总容量超过12MB。');
      return {id:raw.id,title:photoMixText(raw.title,120,'参考图片名称',true),prompt:photoMixText(raw.prompt,12000,'参考图片提示词'),notes:photoMixText(raw.notes,4000,'参考图片备注'),sourceUrl:referenceSource(raw.sourceUrl),fileName:photoMixText(raw.fileName,255,'参考图片文件名',true),dataUrl:raw.dataUrl,info};
    });
    const references=[];
    for(const raw of rawImages){
      const binary=atob(raw.dataUrl.slice(raw.dataUrl.indexOf(',')+1)),bytes=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
      const file=new File([bytes],raw.fileName,{type:raw.info.mime});
      const encoded=await encodeReferenceFile(file),stamp=new Date().toISOString();
      references.push(normalizeReference({...raw,...encoded,createdAt:stamp,updatedAt:stamp}));
    }
    return {photoMix:config,quantity,referenceImages:normalizeReferences(references)};
  }
  function restorePhotoMixStorage(key,previous){
    if(previous===undefined&&typeof GM_deleteValue==='function')GM_deleteValue(key);else store(key,previous===undefined?[]:previous);
  }
  async function importPhotoMixPackage(value){return importLegacyPhotoMixPackage(value);}


  function importData(){
    if(run.running){alert('请先暂停任务后导入。');return;}
    const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.addEventListener('change',async()=>{
      let previousReferences,referenceReplaced=false;
      try{
        const f=input.files?.[0];if(!f)return;if(f.size>32*1024*1024)throw new Error('备份文件超过32MB。');const d=JSON.parse(await f.text()),l=d.library||d;
        if(isKeywordPackage(d)){if(hasDirtyStudioDraft()&&!confirm('关键词有未保存的草稿，导入会放弃这些词条草稿。继续？'))return;const result=importKeywordLibrary(d);alert('关键词已导入，新增词条默认不勾选。三次元新增 '+result.added+' 条；图片、手动设定和记录保留。');return;}
        if(isStudioPackage(d)){await importStudioPackage(d);return;}
        if(isPhotoMixPackage(d)){await importPhotoMixPackage(d);return;}
        const old=l?.application==='shobu-art-factory'&&l.schemaVersion===5&&Array.isArray(l.templates);
        if(!old&&!validLibrary(l))throw new Error('词库文件无效或结构不完整。');
        const incomingReferences=Object.hasOwn(d,'referenceImages')?normalizeReferences(d.referenceImages):null;
        if(incomingReferences!==null&&d.referenceSchemaVersion!==1)throw new Error('参考图片备份版本不支持。');
        await verifyImportedReferences(incomingReferences);
        if(!confirm((old?'导入旧版备份：原文件另存归档，恢复通用批次设置。':'导入会替换本机新版词库与记录，并清空当前队列。')+(incomingReferences===null?'参考图片存档保持不变。':'参考图片存档也将替换为备份中的 '+incomingReferences.length+' 张。')+'继续？'))return;
        if(run.running)throw new Error('任务正在运行，请先停止。');
        const next=old?normalizeLibrary(migrateLegacy(l)):normalizeLibrary(clone(l));next.studio=ensureStudioProfiles(next.studio,incomingReferences===null?getStoredReferences(true):incomingReferences);if(!validLibrary(next))throw new Error('词库迁移校验失败。');
        if(incomingReferences!==null){previousReferences=GM_getValue(REFERENCE_KEY,undefined);commitReferences(incomingReferences);referenceReplaced=true;}
        runner.clear();if(old)store(LEGACY_IMPORT_KEY,l);else preservePhotoUpgradeLibrary(l);lib=normalizeLibrary(next);
        if(Array.isArray(d.history)){history=d.history.filter(h=>h&&typeof h.prompt==='string'&&typeof h.id==='string').slice(0,500);saveHistory();}
        if(validInterval(d.intervalSettings)){intervalSettings={minSeconds:+d.intervalSettings.minSeconds,maxSeconds:+d.intervalSettings.maxSeconds};store(INTERVAL_KEY,intervalSettings);}
        resetPreview();resetStudioUi();saveLib(false);
        if(referenceReplaced){referenceDraft=null;referenceDirty=false;referencePreview=null;referenceMessage='已从备份恢复参考图片。';}
        render();
      }catch(e){
        if(referenceReplaced){
          try{if(previousReferences===undefined&&typeof GM_deleteValue==='function')GM_deleteValue(REFERENCE_KEY);else store(REFERENCE_KEY,previousReferences===undefined?[]:previousReferences);referenceImages=null;referencePreview=null;}
          catch{alert('导入未完成：参考图片已被替换，但自动恢复原存档失败。词库与记录可能已部分更新，请保留原备份。原因：'+(e.message||String(e)));return;}
        }
        alert('导入失败：'+(e.message||String(e))+(referenceReplaced?'；参考图片已恢复为导入前的存档，词库与记录可能已部分更新。':''));
      }finally{input.remove();}
    },{once:true});input.addEventListener('cancel',()=>input.remove(),{once:true});document.body.appendChild(input);input.click();
  }
  function onClick(ev){
    const b=ev.target.closest('[data-act]');if(!b)return;const cmd=b.dataset.act,split=cmd.indexOf(':'),act=split<0?cmd:cmd.slice(0,split),id=split<0?'':cmd.slice(split+1);
    try{
      if(onReferenceMDClick(act,id))return;
      if(onCombinationClick(act,id))return;
      if(onImageTxtClick(act,id))return;
      if(onLocalFolderClick(act,id))return;
      if(act==='startup-retry'){initialize();return;}
      if(act==='startup-clear'){clearStartupQueue();return;}
      if(!startupReady&&['run-main','make','start','pause','stop','clear','diagnostics','manual-done'].includes(act))throw new Error('自动任务尚未初始化，请先使用面板中的重试或清空异常任务。');
      if(act==='studio-activate'){const config=clone(lib.studio);config.active=true;commitStudio(config);return;}
      if(onStudioClick(act,id))return;
      if(act==='open'){view.open=true;render();}
      else if(act==='close'){view.open=false;view.previewOpen=false;referencePreview=null;render();}
      else if(act==='tab'){view.tab=id;view.previewOpen=false;referencePreview=null;if(id==='references')referenceImages=null;render();}
      else if(act==='preview')preview();
      else if(act==='close-preview'){view.previewOpen=false;render();}
      else if(act==='copy-preview')copy(studioEnabled()&&view.studioPreview?.length?view.studioPreview.map(job=>job.prompt).join('\n\n────────────────────────\n\n'):view.preview);
      else if(act==='run-main')runMain();
      else if(act==='make')makeBatch();
      else if(act==='start')start();
      else if(act==='pause'||act==='stop')pause();
      else if(act==='clear')clearQueue();
      else if(act==='diagnostics')copyDiagnostics();
      else if(act==='manual-done')manualDone();
      else if(act==='copy-job'){const j=run.queue[Number(id)];if(j)copy(j.prompt);}
      else if(act==='export')exportData();else if(act==='import')importData();
      else if(act==='export-upgrade'){const backup=read(PHOTO_UPGRADE_BACKUP_KEY,null);if(backup)downloadJSON(backup,'菖蒲_升级前完整备份.json');}
      else if(act==='clear-content')clearContentData();else if(act==='export-clean-backup')exportCleanBackup();
      else if(act==='export-legacy'){const x=read(LEGACY_IMPORT_KEY,null)||read(LEGACY_KEY,null);if(x)downloadJSON(x,'菖蒲_旧版词库.json');}
      else if(act==='expand'){view.expandedBatch=view.expandedBatch===id?'':id;render();}
      else if(act==='copy-history'){const h=history.find(x=>x.id===id);if(h)copy(h.prompt);}
      else if(act==='save-history'){const h=history.find(x=>x.id===id);if(h){h.favorite=!h.favorite;saveHistory();render();}}
      else if(act==='open-history'){const h=history.find(x=>x.id===id);if(h&&/^https:\/\/(chatgpt\.com|chat\.openai\.com)(\/|$)/.test(h.chatUrl||''))window.open(h.chatUrl,'_blank','noopener,noreferrer');}
      else if(act==='clear-history'){if(confirm('清空全部发送记录？')){history=[];saveHistory();render();}}
      else if(act==='ref-to-catalog'){ev.preventDefault();openReferenceCatalog(id);}
      else if(act==='ref-catalog-view')showReferenceCatalog();
      else if(act==='ref-linked'){ev.preventDefault();const record=getReferences().find(item=>item.id===id);if(record){referencePreview={...record};view.previewOpen=false;render();}}
      else if(onBrowserArchiveBulkClick(act))return;
      else if(act==='ref-add')chooseReferenceFile();
      else if(act==='ref-replace')chooseReferenceFile(true);
      else if(act==='ref-edit')editReference(id);
      else if(act==='ref-cancel'){if(discardReferenceDraft()){referenceMessage='';render();}}
      else if(act==='ref-delete')deleteReference(id);
      else if(act==='ref-download')downloadReference(id);
      else if(act==='ref-copy')copyReferencePrompt(id);
      else if(act==='ref-view'){const record=lookupReference(id);if(record){referencePreview={...record};view.previewOpen=false;render();}}
      else if(act==='ref-close-preview'){referencePreview=null;render();}
      else if(act==='ref-export-raw')downloadJSON({referenceSchemaVersion:1,referenceImages:GM_getValue(REFERENCE_KEY,[])},'菖蒲_参考图片原数据.json');
      else if(act==='reset-interval'){intervalSettings={...DEFAULT_INTERVAL};store(INTERVAL_KEY,intervalSettings);render();}
    }catch(e){alert(e.message||String(e));}
  }
  function onInput(ev){
    const t=ev.target,k=t.dataset.input;
    if(onImageTxtInput(t))return;
    try{if(onCombinationInput(t))return;if(onStudioInput(t))return;}catch(error){alert(error.message||String(error));render();return;}
    if(t.dataset.refField&&referenceDraft&&['title','prompt','combinationText','notes','sourceUrl'].includes(t.dataset.refField)){referenceDraft[t.dataset.refField]=t.value;referenceDirty=true;}
    if(k==='referenceSearch'){referenceSearch=t.value;view.referencePages ||= {};view.referencePages.archive=1;render();}
  }
  function onChange(ev){
    const t=ev.target,d=t.dataset;
    try{
      if(onBrowserArchiveBulkChange(t))return;
      if(onReferenceMDChange(t))return;
      if(onCombinationChange(t))return;
      if(onImageTxtChange(t))return;
      if(onStudioChange(t))return;
      if(d.change==='uiZoom'){const n=+t.value;if(ZOOM_LEVELS.includes(n)){uiZoom=n;store(UI_ZOOM_KEY,n);applyUiZoom();}return;}
      if(d.change==='quantity'){const n=+t.value;if(!Number.isInteger(n)||n<1||n>100)throw new Error('数量应为1–100的整数。');lib.selection.quantity=n;saveLib();}
      else if(d.change==='newChatAt10'){lib.selection.newChatAt10=t.checked;saveLib();}
    }catch(e){alert(e.message||String(e));render();}
  }
  function onSubmit(ev){
    const form=ev.target.closest('form[data-form]');if(!form)return;ev.preventDefault();try{
      if(onStudioSubmit(form))return;
      if(form.dataset.form==='reference'){saveReference(form);return;}
      if(form.dataset.form==='interval'){const next={minSeconds:Number(form.elements.namedItem('minSeconds').value),maxSeconds:Number(form.elements.namedItem('maxSeconds').value)};if(!validInterval(next))throw new Error('最短与最长间隔须为0～600秒的整数，且最短不得大于最长。');intervalSettings=next;store(INTERVAL_KEY,next);render();}
    }catch(e){alert(e.message||String(e));}
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initialize,{once:true});else initialize();
})();
