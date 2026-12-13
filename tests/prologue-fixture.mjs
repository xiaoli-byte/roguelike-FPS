import { readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import * as T from 'three';

registerHooks({
  resolve(specifier,ctx,next) {
    if(ctx.parentURL?.endsWith('.ts') && /^\.{1,2}\//.test(specifier) && !/\.\w+$/.test(specifier))
      return next(specifier+'.ts',ctx);
    return next(specifier,ctx);
  },
  load(url,ctx,next) {
    if(!url.startsWith('file:')||!url.endsWith('.ts'))return next(url,ctx);
    // 怪物定义引用的资源库从 Vite 取得站点根路径。
    const code=readFileSync(new URL(url),'utf8').replaceAll('import.meta.env.BASE_URL','"/"');
    return {format:'module',shortCircuit:true,source:stripTypeScriptTypes(code,{mode:'transform'})};
  },
});
export const {buildPalace,planPalace,relicPlace,TITLES}=await import('../src/world/prologue/palace.ts');
export const {MEMORIES,reading}=await import('../src/world/prologue/story.ts');
export const {palaceMix}=await import('../src/world/prologue/listening.ts');
export const {PalaceView}=await import('../src/world/prologue/view.ts');
export const {trail}=await import('../src/world/prologue/traces.ts');
export const {caravan}=await import('../src/world/prologue/caravan.ts');

export const noop=()=>{};
export function fixture() {
  const items=new Set(),locks=new Set(),flashes=[];
  const player={position:new T.Vector3(),alive:true,teleport(pos){this.position.copy(pos);}};
  const ctx={player,scene:new T.Scene(),camera:new T.PerspectiveCamera(65,16/9,.05,250),
    stage:{exploration:{phase:'explore',objective:new T.Vector3(),encounters:[]}},game:{state:'playing'},
    world:{addBox(...box){locks.add(box);return box;},remove:box=>locks.delete(box)},
    interact:{add(item){items.add(item);return ()=>items.delete(item);}},
    fx:{burst:(...a)=>flashes.push(a),ring:noop},loot:{spawnChest:noop,dropWeapon:noop},weapons:{roll:noop},
    ui:{banner:noop,toast:noop},audio:{play:noop},input:{flushMouse:noop},run:{flags:{}},
    runPlan:{stageLabel:()=>'1-1'},
  };
  return {ctx,items,locks,flashes};
}

export const {CollisionWorld}=await import('../src/world/Collision.ts');
