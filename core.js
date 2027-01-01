export const PARAMETERS = Object.freeze({a:0.0673,b:0.976,rootRatio:0.24,carbonFraction:0.47,density:0.6,comparison:0.0509});
export const round1 = n => Math.round((n + Number.EPSILON) * 10) / 10;
export const radians = n => n * Math.PI / 180;
export function elevation(beta,gamma) {
  return Math.asin(Math.max(-1,Math.min(1,-Math.cos(radians(beta))*Math.cos(radians(gamma))))) * 180 / Math.PI;
}
// Rear camera looks along device -z; W3C rotation is Z-X'-Y''. Yaw is clockwise from the alpha origin.
export function cameraDirection(alpha,beta,gamma) {
  const [a,b,g]=[alpha,beta,gamma].map(radians);
  const x=-(Math.cos(a)*Math.sin(g)+Math.sin(a)*Math.sin(b)*Math.cos(g)),y=-(Math.sin(a)*Math.sin(g)-Math.cos(a)*Math.sin(b)*Math.cos(g)),z=-Math.cos(b)*Math.cos(g);
  return {elevation:Math.asin(Math.max(-1,Math.min(1,z)))*180/Math.PI,yaw:(Math.atan2(x,y)*180/Math.PI+360)%360};
}
export const turnDelta = (from,to) => ((to-from+540)%360)-180;
// Station outside the crown: sight line to the trunk, both edges turned to on either side of it.
export function crownWidthFromTurns(distance,firstTurn,secondTurn) {
  if (!Number.isFinite(distance)||distance<=0||distance>100) throw Error('距樹幹的水平距離無效，請重新瞄準樹幹。');
  for (const t of [firstTurn,secondTurn]) if (!Number.isFinite(t)||Math.abs(t)<1||Math.abs(t)>70) throw Error('每一端的轉角須介於 1°–70°；轉角過大時請退後再量。');
  if (Math.sign(firstTurn)===Math.sign(secondTurn)) throw Error('兩端須分別在樹幹的左右兩側，請轉向另一邊再記錄。');
  const firstOffset=distance*Math.tan(radians(Math.abs(firstTurn))),secondOffset=distance*Math.tan(radians(Math.abs(secondTurn)));
  return {distance,firstOffset,secondOffset,width:firstOffset+secondOffset};
}
export function groundDistance(phoneHeight,angle) {
  if (!(phoneHeight>=0.5 && phoneHeight<=2.5)) throw Error('手機離地高度須介於 0.5–2.5 公尺。');
  if (!(angle<=-5 && angle>=-75)) throw Error('請調整站位：瞄準地面的俯角須介於 5°–75°。');
  return phoneHeight/Math.tan(radians(-angle));
}
export function treeHeight(phoneHeight,baseAngle,topAngle) {
  const distance=groundDistance(phoneHeight,baseAngle);
  if (!(topAngle>0 && topAngle<=60)) throw Error('樹頂仰角須大於 0° 且不超過 60°，請退後再量。');
  return {distance,height:distance*(Math.tan(radians(topAngle))-Math.tan(radians(baseAngle)))};
}
// Both endpoints are on the same ray from a fixed station outside the crown.
export function crownWidth(phoneHeight,firstAngle,secondAngle) {
  const firstDistance=groundDistance(phoneHeight,firstAngle),secondDistance=groundDistance(phoneHeight,secondAngle);
  const width=secondDistance-firstDistance;
  if(!Number.isFinite(width)||width<0.1)throw Error('第二點必須比第一點更遠，且兩點至少相距 0.1 公尺。請保持站位，先量近端、再量遠端；若站位不對，請重新量測。');
  return {firstDistance,secondDistance,width};
}
// Tape supplies the horizontal baseline; angle errors no longer determine it.
export function treeHeightFromDistance(distance,baseAngle,topAngle) {
  if (!Number.isFinite(distance)||distance<=0||distance>100) throw Error('請輸入捲尺量得的水平距離（大於 0、至多 100 m），不可用 GPS 距離。');
  if (!Number.isFinite(baseAngle)||baseAngle>=0||baseAngle< -75) throw Error('請瞄準低於鏡頭的樹基地面，俯角須小於 0° 且不低於 -75°。');
  if (!Number.isFinite(topAngle)||topAngle<=0||topAngle>60) throw Error('樹頂仰角須大於 0° 且不超過 60°；調整站位後重新量距離。');
  return {distance,height:distance*(Math.tan(radians(topAngle))-Math.tan(radians(baseAngle)))};
}
export function betterPosition(best,position,startedAt) {
  const c=position.coords;
  if(!c||!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude)||Math.abs(c.latitude)>90||Math.abs(c.longitude)>180||!Number.isFinite(c.accuracy)||c.accuracy<=0||!Number.isFinite(position.timestamp)||position.timestamp<startedAt) return best;
  if(best&&best.accuracy<=c.accuracy)return best;
  return {lat:c.latitude,lon:c.longitude,accuracy:c.accuracy,timestamp:new Date(position.timestamp).toISOString()};
}
export function calculate(record,species) {
  if (!Number.isFinite(Number(record.circumferences[0])) || !(Number(record.circumferences[0])>0)) throw Error('請填寫第一根樹幹周長。');
  const cs=record.circumferences.filter(v=>v!==null && v!=='' && v!==undefined).map(Number);
  if (!cs.length || cs.some(c=>!Number.isFinite(c)||c<=0)) throw Error('請填寫大於零的樹幹周長。');
  if (!Number.isFinite(Number(record.height)) || !(Number(record.height)>0)) throw Error('請完成樹高量測。');
  const dbh=round1(Math.sqrt(cs.reduce((sum,c)=>sum+(c/Math.PI)**2,0)));
  const excluded=['棕櫚','竹類'].includes(species.type);
  if (dbh<5 && !excluded) throw Error('等效胸徑未達 5 公分，不符合本課程碳盤查納入門檻。');
  const density=species.density ?? PARAMETERS.density;
  const densitySource=species.density==null?'預設密度':`文獻密度（${species.densityBasis||'種'}階層）`;
  if(excluded) return {dbh,density,excluded:true,densitySource};
  const agb=round1(PARAMETERS.a*(density*dbh**2*Number(record.height))**PARAMETERS.b);
  const biomass=round1(agb*(1+PARAMETERS.rootRatio));
  const carbon=round1(biomass*PARAMETERS.carbonFraction);
  const co2=round1(carbon*44/12);
  const comparison=round1(PARAMETERS.comparison*density*dbh**2*Number(record.height));
  return {dbh,density,agb,biomass,carbon,co2,comparison,difference:(comparison-agb)/agb,excluded:false,densitySource};
}
export function validateRecord(r,catalog,records=[]) {
  const species=catalog.species.find(s=>s.name===r.species);
  if(!species) throw Error('請從校園樹種清單選擇樹種。');
  if(!catalog.zones.some(z=>z.code===r.zone)) throw Error('請選擇責任區。');
  if(!r.recorder.trim() || !/^\d{4,}$/.test(r.studentId)) throw Error('請填寫姓名及至少四碼的數字學號。');
  if(!Number.isInteger(r.sequence)||r.sequence<1||r.sequence>99) throw Error('樹木序號須為 1–99。');
  if(records.some(x=>x.id===r.id)) throw Error('此樹木編號已存在，請更換序號。');
  if(!r.date) throw Error('請填寫調查日期。');
  if(r.gps!=null && (!Number.isFinite(r.gps.lat)||!Number.isFinite(r.gps.lon)||Math.abs(r.gps.lat)>90||Math.abs(r.gps.lon)>180)) throw Error('座標不正確：緯度須介於 −90～90，經度須介於 −180～180。');
  if(!(r.crownEW>0 && r.crownNS>0)) throw Error('請完成東西向及南北向冠幅。');
  return calculate(r,species);
}
// Campus roster check. null = nothing to compare (no species chosen, or the roster did not load).
// 'single' = the roster counts only one on the whole campus. 'zone' = on the campus roster but not marked in this zone; zones the school map does not cover (BQ) are never flagged.
export function rosterCheck(species,roster,zone) {
  if (!species||!roster?.species?.length) return null;
  const genus=s=>String(s??'').trim().split(/\s+/)[0];
  const found=roster.species.find(s=>s.name===species.name);
  if (!found) return {status:'unlisted',similar:roster.species.filter(s=>s.form==='喬木'&&genus(s.scientific)===genus(species.scientific)).map(s=>s.name),zones:[]};
  const mapped=roster.species.some(s=>s.zones.includes(zone));
  return {status:mapped&&!found.zones.includes(zone)?'zone':found.count===1?'single':'ok',single:found.count===1,similar:[],zones:found.zones};
}
// In-app browsers (LINE, Facebook, Instagram, WeChat) silently drop file downloads.
export function inAppBrowser(ua='') {
  if (/\bLine\//i.test(ua)) return 'LINE';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/MicroMessenger/i.test(ua)) return '微信';
  return null;
}
export function phonePlatform(ua='',touchPoints=0) {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints>1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}
// LINE opens the page in the phone's default browser when this query parameter is present.
export function externalBrowserUrl(href) {
  const url=new URL(href);url.searchParams.set('openExternalBrowser','1');return url.toString();
}
