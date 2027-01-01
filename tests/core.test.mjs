import vm from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as core from '../core.js';
const {calculate,treeHeight,groundDistance,crownWidth,elevation,validateRecord,treeHeightFromDistance,betterPosition,cameraDirection,turnDelta,crownWidthFromTurns}=core;
import {buildWorkbook} from '../excel.js';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/catalog.json',import.meta.url)));
const template=JSON.parse(fs.readFileSync(new URL('../data/workbook-template.json',import.meta.url)));
// 課程計算表的範例值由〈參數設定〉預設密度 0.60 產生。密度對照表填入後樟樹為 0.487，
// 為保留「與原計算表逐值相符」這項檢查，本套測試一律把樟樹還原為預設密度；
// 對照表生效後的數值另見下方 species density from lookup table 測試。
for(const s of catalog.species) if(s.name==='樟樹') s.density=null;
const species=catalog.species.find(s=>s.name==='樟樹');
const measurement={value:12,method:'測試資料／手填角度',phoneHeight:1.5,baseAngle:-10,topAngle:45,distance:8.5,recordedAt:'2026-10-02T00:00:00Z'};
const record={id:'ZJ-9999-1',zone:'ZJ',species:'樟樹',recorder:'原型測試',studentId:'TEST9999'.replace('TEST','114'),sequence:1,date:'2026-10-02',health:'良',circumferences:[120,null,null],height:12,crownEW:8.5,crownNS:7.2,gps:{lat:24.9683,lon:121.2635,accuracy:5,timestamp:'2026-10-02T00:00:00Z'},photoCount:4,identification:'L2',inat:'',notes:'合成測試紀錄，非現場調查',savedAt:'2026-10-02T00:00:00Z',measurements:{height:measurement,ew:{...measurement,value:8.5},ns:{...measurement,value:7.2}}};
test('course example has identical rounded values',()=>{const r=calculate(record,species);assert.deepEqual([r.dbh,r.agb,r.biomass,r.carbon,r.co2,r.comparison],[38.2,566.2,702.1,330,1210,534.8]);assert.equal(Math.round(r.difference*1000)/10,-5.5);});
test('multi-stem uses equivalent basal area and remains one tree',()=>{const r=calculate({...record,circumferences:[80,60,40],height:14},catalog.species.find(s=>s.name==='蓮霧'));assert.equal(r.dbh,34.3);});
test('palm excluded; blank/negative circumferences and small DBH rejected',()=>{assert.equal(calculate(record,{...species,type:'棕櫚'}).excluded,true);for(const cs of [[null,null,null],[-120,null,null],[10,null,null]])assert.throws(()=>calculate({...record,circumferences:cs},species));});
test('known geometric setup recovers distance and height',()=>{const base=-Math.atan(1.5/10)*180/Math.PI,top=Math.atan((12-1.5)/10)*180/Math.PI;const r=treeHeight(1.5,base,top);assert.ok(Math.abs(r.height-12)<1e-10);assert.ok(Math.abs(r.distance-10)<1e-10);assert.ok(Math.abs(groundDistance(1.5,-Math.atan(1.5/8)*180/Math.PI)-8)<1e-10);});
test('reject unsuitable geometry and top angles',()=>{for(const a of [-1,0,10,-80])assert.throws(()=>groundDistance(1.5,a));assert.throws(()=>treeHeight(1.5,-10,70));assert.throws(()=>treeHeight(0,-10,30));});
test('rear camera elevation mapping',()=>{assert.ok(Math.abs(elevation(90,0))<1e-10);assert.ok(Math.abs(elevation(80,0)+10)<1e-10);assert.ok(Math.abs(elevation(120,0)-30)<1e-10);});
test('first circumference mandatory and infinite height invalid',()=>{assert.throws(()=>calculate({...record,circumferences:[null,60,null]},species));assert.throws(()=>calculate({...record,height:Infinity},species));});
test('duplicate IDs, species and crown rejected',()=>{assert.equal(validateRecord(record,catalog).carbon,330);assert.throws(()=>validateRecord(record,catalog,[record]));assert.throws(()=>validateRecord({...record,species:'不明'},catalog));assert.throws(()=>validateRecord({...record,crownNS:0},catalog));});
test('export original formulas, raw data, cached results and safe strings',()=>{
  const bytes=buildWorkbook([record,{...record,id:'ZJ-9999-2',sequence:2,notes:'=HYPERLINK("evil")'}],template,catalog);assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x04034b50);
  const text=new TextDecoder().decode(bytes);assert.ok(text.includes('參數設定!$B$4*($U6*$V6^2*$F6)^參數設定!$B$5'));assert.ok(text.includes('量測原始紀錄'));assert.ok(text.includes('<v>1210</v>'));assert.ok(text.includes('<t xml:space="preserve">=HYPERLINK'));
  fs.mkdirSync(new URL('../.test-output/',import.meta.url),{recursive:true});
  fs.writeFileSync(new URL('../.test-output/export-check.xlsx',import.meta.url),bytes);
  const completed={...record,result:calculate(record,species)};
  fs.writeFileSync(new URL('../.test-output/fixture.json',import.meta.url),JSON.stringify({version:1,records:[completed]},null,2));
});

test('measured horizontal baseline gives known height and rejects invalid inputs',()=>{
  const base=-Math.atan(1.5/10)*180/Math.PI,top=Math.atan(10.5/10)*180/Math.PI;
  assert.ok(Math.abs(treeHeightFromDistance(10,base,top).height-12)<1e-10);
  for(const d of [0,-1,Infinity,NaN,101])assert.throws(()=>treeHeightFromDistance(d,base,top));
  for(const b of [0,3,-80,NaN])assert.throws(()=>treeHeightFromDistance(10,b,top));
  assert.throws(()=>treeHeightFromDistance(10,base,65));
  const shifted=base+0.5;
  assert.ok(Math.abs(treeHeightFromDistance(10,shifted,top).height-12)<Math.abs(treeHeight(1.5,shifted,top).height-12));
});
test('GPS selection excludes stale and invalid positions and retains best reported accuracy',()=>{
  const start=1000,pos=(accuracy,timestamp=2000)=>({timestamp,coords:{latitude:24,longitude:121,accuracy}});
  assert.equal(betterPosition(null,pos(5,999),start),null);
  for(const a of [0,-1,Infinity,NaN])assert.equal(betterPosition(null,pos(a),start),null);
  const first=betterPosition(null,pos(30),start),best=betterPosition(first,pos(8,3000),start);
  assert.equal(best.accuracy,8);assert.equal(betterPosition(best,pos(20,4000),start),best);
});
test('tape baseline method and distance persist in Excel raw measurement sheet',()=>{
  const tape={...record,measurements:{...record.measurements,height:{...measurement,method:'手機感測器／捲尺水平基線',phoneHeight:null,distance:10,distanceSource:'tape'}}};
  const xml=new TextDecoder().decode(buildWorkbook([tape],template,catalog));
  assert.ok(xml.includes('捲尺水平基線'));assert.ok(xml.includes('distanceSource'));assert.ok(xml.includes('<v>1210</v>'));
});

test('GPS session stops watcher, keeps best result and ignores callbacks after completion',()=>{
  const elements=new Map();
  const element=id=>{if(!elements.has(id))elements.set(id,{value:'',checked:false,hidden:false,disabled:false,textContent:'',events:{},addEventListener(type,fn){this.events[type]=fn;}});return elements.get(id);};
  let success,fail,cleared=null;const timers=new Map();let nextTimer=0;
  const context=vm.createContext({document:{getElementById:element,querySelectorAll:()=>[]},window:{addEventListener(){}},navigator:{geolocation:{watchPosition(ok,bad){success=ok;fail=bad;return 42;},clearWatch(id){cleared=id;}}},setTimeout(fn){timers.set(++nextTimer,fn);return nextTimer;},clearTimeout(id){timers.delete(id);},setInterval(){},...core,Date,console});
  const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace(/init\(\);\s*$/,'');
  vm.runInContext(source,context);
  element('at-tree').checked=true;element('get-gps').events.click();
  assert.equal(element('get-gps').disabled,true);
  const pos=accuracy=>({timestamp:Date.now()+1,coords:{latitude:24,longitude:121,accuracy}});
  success(pos(20));success(pos(7));success(pos(14));
  element('finish-gps').events.click();assert.equal(cleared,42);assert.equal(element('get-gps').disabled,false);
  assert.equal(vm.runInContext('gps.accuracy',context),7);assert.equal(vm.runInContext('gps.samples',context),3);
  success(pos(2));assert.equal(vm.runInContext('gps.accuracy',context),7);
  element('get-gps').events.click();fail({code:1});assert.equal(vm.runInContext('gps',context),null);assert.match(element('gps-output').textContent,/權限/);
  element('get-gps').events.click();success(pos(5));element('at-tree').checked=false;element('at-tree').events.change();assert.equal(vm.runInContext('gps',context),null);assert.match(element('gps-output').textContent,/取消/);
});

function wizardHarness(extra={}){
 const elements=new Map(),storage=new Map();
 const element=id=>{if(!elements.has(id))elements.set(id,{value:'',checked:false,hidden:false,disabled:false,textContent:'',innerHTML:'',open:false,scrollTop:0,events:{},querySelector(sel){return element(id+sel);},addEventListener(type,fn){this.events[type]=fn;},showModal(){this.open=true;},close(){this.open=false;},reset(){},select(){}});return elements.get(id);};
 const localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
 const context=vm.createContext({...core,document:{getElementById:element,querySelectorAll:()=>[]},window:{addEventListener(){},screen:{orientation:{angle:0}},innerWidth:390,innerHeight:844},navigator:{},localStorage,setInterval(){},setTimeout(){},clearTimeout(){},performance:{now:()=>1000},console,...extra});
 vm.runInContext(fs.readFileSync(new URL('../app.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'').replace(/init\(\);\s*$/,''),context);
 return {element,context,storage,run:code=>vm.runInContext(code,context),click:id=>element(id).events.click()};
}
const down=(h,d)=>-Math.atan(h/d)*180/Math.PI;
test('camera direction matches elevation mapping and turns clockwise',()=>{
 for(const [b,g] of [[90,0],[80,0],[120,0],[75,8]])assert.ok(Math.abs(cameraDirection(0,b,g).elevation-elevation(b,g))<1e-9);
 assert.ok(Math.abs(cameraDirection(0,90,0).yaw)<1e-9);
 assert.ok(Math.abs(cameraDirection(90,90,0).yaw-270)<1e-9);
 assert.ok(Math.abs(cameraDirection(-30,80,0).yaw-30)<1e-9);
 assert.equal(turnDelta(350,10),20);assert.equal(turnDelta(10,350),-20);
});
test('crown width from station turns and rejects same-side or extreme turns',()=>{
 const t=o=>Math.atan(o/10)*180/Math.PI;
 const r=crownWidthFromTurns(10,-t(3),t(5));assert.ok(Math.abs(r.width-8)<1e-10);assert.ok(Math.abs(r.firstOffset-3)<1e-10);
 assert.throws(()=>crownWidthFromTurns(10,10,20),/兩側/);
 assert.throws(()=>crownWidthFromTurns(10,-0.5,20));assert.throws(()=>crownWidthFromTurns(10,-20,75));assert.throws(()=>crownWidthFromTurns(0,-20,20));
});
test('height flow needs only lens height, remembers it, and has no calibration gate',()=>{
 const w=wizardHarness(),e=w.element;w.run("openMeasure('height')");
 assert.equal(e('phone-height').value,'');assert.equal(e('capture-angle').hidden,true);
 w.click('wizard-next');assert.match(e('measure-error').textContent,/鏡頭離地高度/);assert.equal(w.run('step'),1);
 e('angle-mode').value='manual';e('angle-mode').events.change();
 e('phone-height').value='1.5';w.click('wizard-next');assert.equal(w.run('step'),2);assert.equal(w.storage.get('yzu-tree-lens-height'),'1.5');
 assert.equal(e('capture-angle').hidden,false);assert.equal(e('manual-angle-field').hidden,false);
 e('manual-angle').value=String(down(1.5,10));w.click('capture-angle');assert.equal(w.run('step'),3);assert.match(e('capture-progress').textContent,/10\.0 m/);
 e('manual-angle').value=String(Math.atan(10.5/10)*180/Math.PI);w.click('capture-angle');assert.equal(w.run('step'),4);assert.equal(w.run('pending.value'),12);assert.equal(e('use-measure').hidden,false);
 w.click('wizard-back');assert.equal(w.run('step'),3);assert.equal(w.run('pending'),null);assert.equal(w.run('captures.length'),1);
 w.click('wizard-back');assert.equal(w.run('step'),2);assert.equal(w.run('captures.length'),0);
 e('manual-angle').value=String(down(1.5,10));w.click('capture-angle');e('manual-angle').value=String(Math.atan(10.5/10)*180/Math.PI);w.click('capture-angle');w.click('use-measure');
 assert.equal(w.run('measurements.height.value'),12);assert.equal(w.run('measurements.height.distanceSource'),'phone-height');
 w.run("openMeasure('height')");assert.equal(e('phone-height').value,'1.5');assert.equal(w.run('step'),1);assert.equal(w.run('pending'),null);
});
test('tape option still gives known height',()=>{
 const w=wizardHarness(),e=w.element;w.run("openMeasure('height')");e('angle-mode').value='manual';e('height-method').value='tape';e('height-method').events.change();
 w.click('wizard-next');assert.match(e('measure-error').textContent,/水平距離/);
 e('baseline-distance').value='10';w.click('wizard-next');assert.equal(w.run('step'),2);
 e('manual-angle').value='-8.53076561';w.click('capture-angle');e('manual-angle').value='46.39718103';w.click('capture-angle');assert.equal(w.run('pending.value'),12);assert.equal(w.run('pending.distanceSource'),'tape');
});
test('sensor capture uses gravity angle without calibration and rejects shaking',()=>{
 const w=wizardHarness(),e=w.element;w.run("openMeasure('height')");e('phone-height').value='1.5';
 w.run("step=2;stream={active:true}");const a=down(1.5,10);
 w.run(`sensor={raw:${a},angle:${a},yaw:0,gamma:0,frame:'relative',time:1000};samples=[0,200,400,600].map(t=>({angle:${a}+(t===400?3:0),raw:${a},yaw:0,frame:'relative',time:400+t}))`);
 w.click('capture-angle');assert.match(e('measure-error').textContent,/晃動/);assert.equal(w.run('step'),2);
 w.run(`samples=[0,200,400,600].map(t=>({angle:${a},raw:${a},yaw:0,frame:'relative',time:400+t}))`);
 w.click('capture-angle');assert.equal(w.run('step'),3);assert.ok(Math.abs(w.run('captures[0].distance')-10)<1e-9);
 assert.match(w.run('liveText({angle:45,yaw:0})'),/樹高 ≈ 11\.5 m/);
});
for(const axis of ['ew','ns'])test(`${axis} crown: trunk then both edges by turning, persists raw data`,()=>{
 const w=wizardHarness(),e=w.element;w.run(`openMeasure('${axis}')`);
 assert.equal(e('crown-setup').hidden,false);assert.match(e('crown-setup').innerHTML,axis==='ew'?/正南或正北/:/正東或正西/);
 e('angle-mode').value='manual';e('angle-mode').events.change();e('phone-height').value='1.5';w.click('wizard-next');assert.equal(w.run('step'),2);
 e('manual-angle').value=String(down(1.5,10));w.click('capture-angle');assert.equal(w.run('step'),3);assert.match(e('manual-angle-label').textContent,/水平轉角/);
 const t=o=>Math.atan(o/10)*180/Math.PI;
 e('manual-angle').value=String(-t(3));w.click('capture-angle');assert.equal(w.run('step'),4);
 e('manual-angle').value=String(-t(2));w.click('capture-angle');assert.match(e('measure-error').textContent,/另一側/);assert.equal(w.run('step'),4);
 e('manual-angle').value=String(t(5));w.click('capture-angle');assert.equal(w.run('step'),5);assert.equal(w.run('pending.value'),8);
 w.click('wizard-back');assert.equal(w.run('step'),4);assert.equal(w.run('pending'),null);
 e('manual-angle').value=String(t(5));w.click('capture-angle');w.click('use-measure');
 const data=w.run(`measurements.${axis}`);assert.equal(data.value,8);assert.equal(data.geometry,'station-rotation-perpendicular');assert.ok(Math.abs(data.distance-10)<1e-9);
 const xml=new TextDecoder().decode(buildWorkbook([{...record,measurements:{...record.measurements,[axis]:data}}],template,catalog));assert.ok(xml.includes('secondTurn'));assert.ok(xml.includes('<v>1210</v>'));
 w.run(`openMeasure('${axis}')`);assert.equal(w.run('captures.length'),0);assert.equal(w.run('step'),1);
});
test('delete needs a second tap, can be undone, and cancels editing of that record',()=>{
 const w=wizardHarness(),e=w.element;
 const done={...record,result:calculate(record,species)};w.context.fixture=[done,{...done,id:'ZJ-9999-2',sequence:2}];w.run('records=fixture');
 const button={dataset:{},textContent:'刪除',classList:{add(){},remove(){}}};
 w.context.deleteButton=button;w.run("deleteRecord(records[0],deleteButton)");
 assert.equal(w.run('records.length'),2);assert.match(button.textContent,/再按一次/);
 w.run("editingId='ZJ-9999-1';deleteRecord(records[0],deleteButton)");
 assert.equal(w.run('records.map(r=>r.id).join()'),'ZJ-9999-2');assert.equal(w.run('editingId'),null);
 assert.match(w.storage.get('yzu-tree-survey-v1'),/ZJ-9999-2/);assert.doesNotMatch(w.storage.get('yzu-tree-survey-v1'),/ZJ-9999-1/);
 assert.equal(e('undo-delete').hidden,false);w.click('undo-delete');
 assert.equal(w.run('records.map(r=>r.id).sort().join()'),'ZJ-9999-1,ZJ-9999-2');assert.equal(e('undo-delete').hidden,true);
});
test('species density from lookup table',()=>{
  const r=calculate(record,{...species,density:0.487,densityBasis:'種'});
  assert.deepEqual([r.density,r.agb,r.biomass,r.carbon,r.co2,r.comparison],[0.487,461.9,572.8,269.2,987.1,434.1]);
  assert.equal(r.densitySource,'文獻密度（種階層）');
  assert.equal(calculate(record,{...species,density:0.427,densityBasis:'屬'}).densitySource,'文獻密度（屬階層）');
  assert.equal(calculate(record,species).densitySource,'預設密度');
});
test('catalog carries wood density for every carbon-counted species',()=>{
  const fresh=JSON.parse(fs.readFileSync(new URL('../data/catalog.json',import.meta.url)));
  const need=fresh.species.filter(s=>!['棕櫚','竹類'].includes(s.type));
  assert.equal(need.length,89);
  assert.ok(need.every(s=>typeof s.density==='number'&&s.density>0.2&&s.density<1.2));
  assert.ok(need.every(s=>['種','屬'].includes(s.densityBasis)&&s.densityRef==='GWDD'));
  assert.equal(fresh.species.find(s=>s.name==='樟樹').density,0.487);
  assert.ok(fresh.species.filter(s=>['棕櫚','竹類'].includes(s.type)).every(s=>s.density===null));
});
test('self-check reference angles hold the camera convention',()=>{
  // 自我檢查畫面以這三個姿態判斷手機軸向是否正常，數值變動等同該畫面失效。
  const near=(got,want)=>assert.ok(Math.abs(got-want)<1e-6,);
  near(elevation(0,0),-90);   // 平放桌面、螢幕朝上 -> 鏡頭朝下
  near(elevation(90,0),0);    // 直立握持 -> 鏡頭水平
  near(elevation(180,0),90);  // 倒放 -> 鏡頭朝上
  // 畫面採 ±8° 容許範圍：軸向顛倒的手機（平放讀到 +90）必須被判為不符
  assert.ok(Math.abs(elevation(180,0)-(-90))>8);
});
const LINE_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.16.0';
const SAFARI_UA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID_UA='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
test('detects in-app browsers and phone platforms',()=>{
 assert.equal(core.inAppBrowser(LINE_UA),'LINE');assert.equal(core.inAppBrowser(SAFARI_UA),null);assert.equal(core.inAppBrowser(ANDROID_UA),null);
 assert.equal(core.inAppBrowser('Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/480.0]'),'Facebook');assert.equal(core.inAppBrowser('Mozilla/5.0 Instagram 350.0'),'Instagram');
 assert.equal(core.phonePlatform(SAFARI_UA),'ios');assert.equal(core.phonePlatform(ANDROID_UA),'android');assert.equal(core.phonePlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',5),'ios');assert.equal(core.phonePlatform('Mozilla/5.0 (Windows NT 10.0)'),'desktop');
 assert.equal(core.externalBrowserUrl('https://johnnyweb-art.github.io/yzutree_survey/'),'https://johnnyweb-art.github.io/yzutree_survey/?openExternalBrowser=1');
 assert.equal(core.externalBrowserUrl('https://x.test/a?b=1#c'),'https://x.test/a?b=1&openExternalBrowser=1#c');
});
test('LINE browser shows the warning banner with an external-browser link',()=>{
 const w=wizardHarness({navigator:{userAgent:LINE_UA},location:{href:'https://johnnyweb-art.github.io/yzutree_survey/'}}),e=w.element;
 assert.equal(e('inapp-banner').hidden,false);assert.equal(e('inapp-name').textContent,'LINE');assert.match(e('inapp-open').href,/openExternalBrowser=1/);
 const s=wizardHarness({navigator:{userAgent:SAFARI_UA}});assert.equal(s.element('inapp-banner').hidden,false===true);
});
test('export opens a sheet with a tappable download link, share when supported, and platform hint',()=>{
 const done={...record,result:calculate(record,species)};let shared=null;
 const w=wizardHarness({navigator:{userAgent:SAFARI_UA,canShare:o=>o.files?.length===1,share:async o=>{shared=o;}},URL,Blob,File,buildWorkbook}),e=w.element;
 w.context.fixture=[done];w.run('records=fixture');
 w.context.tpl=template;w.context.cat=catalog;w.run('template=tpl;catalog=cat');
 e('export-excel').events.click();
 assert.equal(e('export-dialog').open,true);assert.match(e('export-download').href,/^blob:/);assert.match(e('export-download').download,/\.xlsx$/);
 assert.equal(e('export-share').hidden,false);assert.match(e('export-hint').textContent,/下載項目/);
 e('export-share').events.click();assert.equal(shared.files[0].name,e('export-download').download);
 const a=wizardHarness({navigator:{userAgent:LINE_UA},URL,Blob,File});a.context.fixture=[done];a.run('records=fixture');
 a.element('export-json').events.click();assert.equal(a.element('export-share').hidden,true);assert.match(a.element('export-hint').textContent,/LINE 內建瀏覽器/);
});
test('copy backup falls back to a visible text box, and paste restores records',async()=>{
 const done={...record,result:calculate(record,species)};
 const w=wizardHarness({navigator:{userAgent:LINE_UA,clipboard:{writeText:async()=>{throw Error('denied');}}}}),e=w.element;
 w.context.cat=catalog;w.run('catalog=cat');w.context.fixture=[done];w.run('records=fixture');
 await e('export-copy').events.click();assert.equal(e('export-copy-box').hidden,false);
 const text=e('export-copy-text').value;assert.match(text,/ZJ-9999-1/);
 const fresh=wizardHarness(),f=fresh.element;fresh.context.cat=catalog;fresh.run('catalog=cat');
 f('open-paste').events.click();assert.equal(f('paste-dialog').open,true);
 f('paste-text').value='not json';f('paste-restore').events.click();assert.match(f('paste-error').textContent,/不是有效/);assert.equal(fresh.run('records.length'),0);
 f('paste-text').value=text;f('paste-restore').events.click();assert.equal(fresh.run('records.length'),1);assert.equal(f('paste-dialog').open,false);
 f('open-paste').events.click();f('paste-text').value=text;f('paste-restore').events.click();assert.equal(fresh.run('records.length'),1);
});
test('baseball field zone BQ is selectable, validates, and passes the Excel ID check range',()=>{
 assert.ok(catalog.zones.some(z=>z.code==='BQ'&&z.name==='棒球場'));
 const bq={...record,id:'BQ-9999-1',zone:'BQ'};
 assert.equal(validateRecord(bq,catalog).dbh,calculate(record,species).dbh);
 const summary=template['統計摘要'];assert.equal(summary[35][0],'BQ');assert.match(summary[35][1],/\$A36/);
 const xml=new TextDecoder().decode(buildWorkbook([{...bq,result:calculate(record,species)}],template,catalog));
 assert.ok(xml.includes('統計摘要!$A$23:$A$36'));assert.ok(!xml.includes('$A$23:$A$35'));assert.ok(xml.includes('BQ-9999-1'));
});
test('resuming the app re-checks the zone list and keeps the current selection',async()=>{
 const old={...catalog,zones:catalog.zones.filter(z=>z.code!=='BQ')};let calls=0;
 const w=wizardHarness({fetch:async(url,opt)=>{calls++;assert.equal(opt?.cache,'no-cache');return {ok:true,json:async()=>catalog};}}),e=w.element;
 w.context.old=old;w.run('catalog=old;fillLists()');e('zone').value='LY';
 assert.ok(!e('zone').innerHTML.includes('BQ'));
 await w.run('refreshLists()');assert.equal(calls,0);
 w.run('listsCheckedAt=0');await w.run('refreshLists()');
 assert.equal(calls,1);assert.ok(e('zone').innerHTML.includes('BQ · 棒球場'));assert.equal(e('zone').value,'LY');assert.match(e('toast').textContent,/棒球場/);
 w.run('listsCheckedAt=0');await w.run('refreshLists()');assert.equal(calls,2);
});

test('a record saves and exports without coordinates',()=>{
  // 部分學生手機定位失效，不能因此擋住保存與匯出；座標標為待補，之後補上。
  const noGps={...record,gps:null};
  assert.equal(validateRecord(noGps,catalog).carbon,330);
  const manual={...record,gps:{lat:24.9683,lon:121.2635,accuracy:null,source:'手動輸入'}};
  assert.equal(validateRecord(manual,catalog).carbon,330);
  // 有填就必須合理，避免把打錯的座標當成有效資料
  assert.throws(()=>validateRecord({...record,gps:{lat:95,lon:121}},catalog));
  assert.throws(()=>validateRecord({...record,gps:{lat:24.9,lon:200}},catalog));
  assert.throws(()=>validateRecord({...record,gps:{lat:'x',lon:121}},catalog));
});
test('export marks missing coordinates and leaves the cells empty',()=>{
  // 用範本範例列沒有的座標，才能確定比對到的是這筆紀錄自己的格子。
  const uniq={lat:24.123456,lon:121.654321,accuracy:null,source:'手動輸入'};
  const blank=new TextDecoder().decode(buildWorkbook([{...record,gps:null}],template,catalog));
  assert.ok(blank.includes('定位待補'));
  assert.ok(!blank.includes('24.123456'));
  assert.ok(blank.includes('<v>1210</v>'));  // 沒有座標不影響碳計算
  const manual=new TextDecoder().decode(buildWorkbook([{...record,gps:uniq}],template,catalog));
  assert.ok(manual.includes('手填座標'));
  assert.ok(manual.includes('24.123456'));
  assert.ok(!manual.includes('定位待補'));
});
test('every version string and cache-busting query matches package.json',()=>{
  // 三處顯示要一致，否則學生看到的版本是錯的。
  // ?v= 也要一致：每個檔案在 GitHub Pages 有各自的 10 分鐘快取，漏改任何一個，
  // index.html 會更新但 core.js 仍是舊的——版本號看起來對，行為卻是舊的。
  const pkg=JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url)));
  const v=pkg.version;
  const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const appjs=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const exceljs=fs.readFileSync(new URL('../excel.js',import.meta.url),'utf8');
  assert.ok(html.includes(`<b>${v}</b>`),'header 版本不一致');
  assert.ok(html.includes(`<b id="app-version">v${v}</b>`),'footer 版本不一致');
  assert.ok(html.includes(`./styles.css?v=${v}`),'styles.css 的 ?v= 不一致');
  assert.ok(html.includes(`./app.js?v=${v}`),'app.js 的 ?v= 不一致');
  assert.ok(appjs.includes(`'./core.js?v=${v}'`),'app.js 匯入 core.js 的 ?v= 不一致');
  assert.ok(appjs.includes(`'./excel.js?v=${v}'`),'app.js 匯入 excel.js 的 ?v= 不一致');
  assert.ok(exceljs.includes(`'./core.js?v=${v}'`),'excel.js 匯入 core.js 的 ?v= 不一致');
  // 不應殘留沒帶版本的引用
  assert.ok(!/src="\.\/app\.js"/.test(html)&&!/href="\.\/styles\.css"/.test(html),'仍有未帶版本的資源引用');
});
test('roster check: menu species outside the campus list are flagged, roster trees are not',()=>{
  const read=f=>JSON.parse(fs.readFileSync(new URL(`../data/${f}`,import.meta.url),'utf8')),list=read('catalog.json').species,roster=read('campus-species.json');
  assert.equal(roster.species.length,136);
  const out=list.filter(s=>core.rosterCheck(s,roster,'G1').status==='unlisted').map(s=>s.name);
  assert.deepEqual(out.sort(),['大葉欖仁','苦楝','榔榆','印度紫檀','第倫桃','蓮霧','羊蹄甲','洋紫荊','流蘇','金龜樹','水黃皮','小葉南洋杉','竹柏','羅漢松','黑松','華盛頓椰子','檳榔','臺灣海棗','唐竹','綠竹'].sort());
  for(const t of roster.species.filter(s=>s.form==='喬木'))assert.ok(list.some(s=>s.name===t.name),`${t.name} missing from menu`);
  assert.deepEqual(core.rosterCheck(list.find(s=>s.name==='小葉南洋杉'),roster).similar,['柱狀南洋杉','肯氏南洋杉']);
  const z=(n,c)=>core.rosterCheck(list.find(s=>s.name===n),roster,c).status;assert.equal(z('柱狀南洋杉','G1'),'ok');assert.equal(z('大葉桉','G1'),'zone');assert.equal(z('大葉桉','ZJ'),'ok');assert.equal(z('大葉桉','BQ'),'ok');assert.equal(z('苦楝','BQ'),'unlisted');assert.equal(z('無患子','G1'),'zone');assert.equal(z('肯氏南洋杉','G1'),'single');assert.equal(z('肯氏南洋杉','G7'),'zone');assert.equal(z('肯氏南洋杉','BQ'),'single');assert.equal(z('樟樹','BQ'),'ok');
  assert.equal(core.rosterCheck(list[0],null),null);assert.equal(core.rosterCheck(undefined,roster),null);
});
